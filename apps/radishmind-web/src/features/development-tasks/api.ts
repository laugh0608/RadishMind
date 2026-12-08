import { readLocalIdentityCSRFCookie } from "../local-identity/localIdentityConsumer.ts";
import {
  acceptsDevelopmentResponse, type ArtifactRecord, type ArtifactScope, type Bundle, type Contract,
  type Limits, type Preparation, type TaskDetail,
} from "./contract.ts";

const metadataBytes = 64 * 1024;
const eventBytes = 256 * 1024;
const deliveryBytes = 2 * 1024 * 1024;

export class DevelopmentRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function developmentError(error: unknown): DevelopmentRequestError {
  return error instanceof DevelopmentRequestError ? error : new DevelopmentRequestError(0, "connection");
}

function assertBinding(condition: unknown): asserts condition {
  if (!condition) throw new DevelopmentRequestError(0, "contract");
}

export function developmentRequestId() {
  return "web_" + crypto.randomUUID().replaceAll("-", "");
}

async function readBoundedJSON(response: Response, maxBytes: number): Promise<unknown> {
  assertBinding(response.headers.get("content-type")?.split(";")[0].trim() === "application/json");
  const reader = response.body?.getReader();
  assertBinding(reader);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let json = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(json + decoder.decode());
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        assertBinding(false);
      }
      json += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

function taskPath(taskId: string) { return "development-tasks/" + encodeURIComponent(taskId); }
function attemptPath(taskId: string, attemptId: string) { return taskPath(taskId) + "/attempts/" + encodeURIComponent(attemptId); }

function checkBundle(bundle: Bundle, scope: ArtifactScope, taskId?: string, attemptId?: string) {
  const origin = bundle.origin;
  const latest = bundle.tests.at(-1);
  assertBinding(bundle.scope.application_id === scope.application_id && bundle.plan.application_id === scope.application_id
    && bundle.scope.tenant_ref === scope.tenant_ref && bundle.scope.workspace_id === scope.workspace_id
    && bundle.scope.account_id === scope.account_id && origin.account_id === scope.account_id
    && origin.application_id === scope.application_id && origin.workspace_id === scope.workspace_id
    && origin.run_id === origin.task_id && (!taskId || origin.task_id === taskId) && (!attemptId || origin.attempt_id === attemptId)
    && bundle.verification_state === (latest?.status ?? "missing")
    && (latest?.status !== "command_passed" || (latest.candidate_digest === bundle.candidate_digest
      && latest.exit_known && latest.exit_code === 0 && !latest.oom_killed && !latest.output_truncated)));
}

function checkRecord(record: ArtifactRecord, scope: ArtifactScope, id: string) {
  assertBinding(record.artifact_id === id);
  checkBundle(record.bundle, scope);
}

function checkSavedRecord(record: ArtifactRecord, taskId: string, attemptId: string, payload: SavePayload) {
  assertBinding(record.request_id === payload.request_id && record.bundle.digest === payload.expected_digest
    && record.bundle.origin.task_id === taskId && record.bundle.origin.attempt_id === attemptId);
  return record;
}

export function createDevelopmentAPI(scope: ArtifactScope, signal: AbortSignal, fetcher: typeof fetch = fetch) {
  const root = "/v1/user-workspace/applications/" + encodeURIComponent(scope.application_id) + "/";
  async function request<K extends keyof Contract>(
    path: string, definition: K, options: { query?: Record<string, string>; body?: object; maxBytes?: number } = {},
  ): Promise<Contract[K]> {
    signal.throwIfAborted();
    const headers = new Headers({
      Accept: "application/json",
      "X-RadishMind-Active-Tenant": scope.tenant_ref,
      "X-RadishMind-Active-Workspace": scope.workspace_id,
    });
    if (options.body) {
      headers.set("Content-Type", "application/json");
      try {
        headers.set("X-RadishMind-CSRF-Token", readLocalIdentityCSRFCookie());
      } catch {
        throw new DevelopmentRequestError(403, "session");
      }
    }
    const query = new URLSearchParams({ ...options.query, workspace_id: scope.workspace_id });
    const response = await fetcher(root + path + "?" + query, {
      credentials: "same-origin", cache: "no-store", signal, headers, redirect: "error",
      method: options.body ? "POST" : "GET", body: options.body ? JSON.stringify(options.body) : undefined,
    });
    signal.throwIfAborted();
    if (!response.ok) {
      let code = "http";
      if ([400, 409, 410, 429].includes(response.status)) {
        try {
          const doc = await readBoundedJSON(response, 4096) as { error?: { code?: unknown } };
          if (typeof doc?.error?.code === "string" && /^development_(task|artifact)_[a-z_]+$/u.test(doc.error.code)) code = doc.error.code;
        } catch {
          // Status remains authoritative if an intermediary omits the envelope.
        }
      }
      throw new DevelopmentRequestError(response.status, code);
    }
    let result: unknown;
    try {
      result = await readBoundedJSON(response, options.maxBytes ?? metadataBytes);
      signal.throwIfAborted();
      assertBinding(acceptsDevelopmentResponse(definition, result));
      return result;
    } catch {
      signal.throwIfAborted();
      throw new DevelopmentRequestError(0, "contract");
    }
  }

  function checkPlan(detail: TaskDetail, taskId: string) {
    assertBinding(detail.task.task_id === taskId && detail.task.plan_revision === detail.plan.plan_revision
      && detail.plan.attempt_plan.application_id === scope.application_id);
    return detail;
  }

  function checkPreparation(prepared: Preparation, detail: TaskDetail) {
    assertBinding(prepared.task_id === detail.task.task_id && prepared.task_version === detail.task.record_version
      && prepared.plan_revision === detail.task.plan_revision && prepared.plan.plan_revision === prepared.plan_revision
      && prepared.plan.plan_digest === detail.plan.plan_digest && prepared.plan.attempt_plan.application_id === scope.application_id
      && prepared.expires_at_ms > prepared.prepared_at_ms);
    return prepared;
  }

  async function artifact(id: string) {
    const record = await request("development-artifacts/" + encodeURIComponent(id), "artifact_record", { maxBytes: deliveryBytes });
    checkRecord(record, scope, id);
    return record;
  }

  async function receipt(requestId: string, operation: "start" | "save_artifact", taskId: string, attemptId?: string) {
    const result = await request("development-requests/" + encodeURIComponent(requestId), "request_receipt");
    assertBinding(result.request_id === requestId && result.operation === operation && result.task_id === taskId
      && result.attempt_id && (!attemptId || result.attempt_id === attemptId));
    return result;
  }

  return {
    capabilities: () => request("development-capabilities", "capabilities"),
    tasks: (cursor = "") => request("development-tasks", "task_page", { query: cursor ? { cursor } : {} }),
    artifacts: (cursor = "") => request("development-artifacts", "artifact_page", { query: cursor ? { cursor } : {} }),
    async task(taskId: string) {
      return checkPlan(await request(taskPath(taskId), "task_detail"), taskId);
    },
    async create(requestId: string, source: string, model: string, limits: Limits) {
      const result = await request("development-tasks", "task_detail", {
        body: { request_id: requestId, source_profile_id: source, model_ref: model, limits },
      });
      return checkPlan(result, result.task.task_id);
    },
    async revise(detail: TaskDetail, model: string, limits: Limits) {
      const plan = await request(taskPath(detail.task.task_id) + "/plan-revisions", "plan_revision", {
        body: { request_id: developmentRequestId(), expected_version: detail.task.record_version, model_ref: model, limits },
      });
      assertBinding(plan.attempt_plan.application_id === scope.application_id && plan.plan_revision > detail.task.plan_revision);
      return plan;
    },
    async prepare(detail: TaskDetail) {
      const prepared = await request(taskPath(detail.task.task_id) + "/preparations", "preparation", {
        body: { request_id: developmentRequestId(), expected_version: detail.task.record_version, plan_digest: detail.plan.plan_digest },
      });
      return checkPreparation(prepared, detail);
    },
    async start(taskId: string, payload: StartPayload) {
      const result = await request(taskPath(taskId) + "/attempts", "attempt_reference", { body: payload });
      assertBinding(result.task_id === taskId);
      return result.attempt_id;
    },
    async attempt(taskId: string, attemptId: string) {
      const result = await request(attemptPath(taskId, attemptId), "attempt");
      assertBinding(result.attempt_id === attemptId);
      return result;
    },
    async events(taskId: string, attemptId: string, after: number) {
      const result = await request(attemptPath(taskId, attemptId) + "/events", "event_page", {
        query: { after_sequence: String(after), limit: "50" }, maxBytes: eventBytes,
      });
      assertBinding(result.next_sequence === after + result.events.length
        && (!result.has_more || (result.events.length > 0 && result.next_sequence < 200))
        && result.events.every((entry, i) => entry.attempt_id === attemptId && entry.sequence === after + i + 1
          && Number.isFinite(new Date(entry.occurred_at_ms).valueOf())));
      return result;
    },
    async cancel(taskId: string, attemptId: string, version: number) {
      const result = await request(attemptPath(taskId, attemptId) + "/cancel", "cancel_result", {
        body: { request_id: developmentRequestId(), expected_version: version },
      });
      assertBinding(result.attempt.attempt_id === attemptId && result.attempt.record_version >= version);
      return result;
    },
    async preview(taskId: string, attemptId: string) {
      const data = await request(attemptPath(taskId, attemptId) + "/artifact-preview", "artifact_preview", { maxBytes: deliveryBytes });
      checkBundle(data.bundle, scope, taskId, attemptId);
      assertBinding(data.digest === data.bundle.digest && data.verification_state === data.bundle.verification_state
        && Date.parse(data.bundle.expires_at) === data.expires_at_ms);
      return data;
    },
    async save(taskId: string, attemptId: string, payload: SavePayload) {
      const record = await request(attemptPath(taskId, attemptId) + "/artifacts", "artifact_record", { body: payload, maxBytes: deliveryBytes });
      checkBundle(record.bundle, scope);
      return checkSavedRecord(record, taskId, attemptId, payload);
    },
    async recoverSave(taskId: string, attemptId: string, payload: SavePayload) {
      const saved = await receipt(payload.request_id, "save_artifact", taskId, attemptId);
      assertBinding(saved.artifact_id);
      const record = await artifact(saved.artifact_id).catch(error => {
        // Only a 404 from the receipt lookup can permit explicit resubmission.
        if (developmentError(error).status === 404) throw new DevelopmentRequestError(403, "session");
        throw error;
      });
      return checkSavedRecord(record, taskId, attemptId, payload);
    },
    artifact,
    async exportArtifact(record: ArtifactRecord) {
      const requestId = developmentRequestId();
      const data = await request("development-artifacts/" + encodeURIComponent(record.artifact_id) + "/export", "artifact_export", {
        query: { request_id: requestId }, maxBytes: deliveryBytes,
      });
      checkRecord(data.record, scope, record.artifact_id);
      assertBinding(data.request_id === requestId && data.record.bundle.digest === record.bundle.digest
        && data.record.request_id === record.request_id && data.record.saved_at === record.saved_at);
      return data;
    },
    receipt,
  };
}

export type DevelopmentAPI = ReturnType<typeof createDevelopmentAPI>;
export type StartPayload = { request_id: string; expected_version: number; preparation_id: string; confirmation_digest: string };
export type SavePayload = { request_id: string; expected_digest: string };
