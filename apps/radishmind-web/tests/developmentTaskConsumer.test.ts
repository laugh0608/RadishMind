import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createDevelopmentAPI, DevelopmentRequestError } from "../src/features/development-tasks/api.ts";
import { acceptsDevelopmentResponse, type ArtifactScope } from "../src/features/development-tasks/contract.ts";
import { developmentHref, parseDevelopmentRoute } from "../src/features/development-tasks/route.ts";

const fixture = (name: string) => JSON.parse(readFileSync(new URL("../../../scripts/eval/fixtures/development-control/" + name, import.meta.url), "utf8"));
const bundle = fixture("artifact.json");
const event = fixture("cancel-trace.json")[0];
const scope: ArtifactScope = bundle.scope;
const savedRecord = {
  schema_version: "development_artifact_record.v1", artifact_id: "devart_" + "a".repeat(32),
  request_id: "save_review", saved_at: bundle.snapshot_at,
  bundle: { ...bundle, origin: { ...bundle.origin, run_id: bundle.origin.task_id } },
};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const failure = (code: string) => (error: unknown) => error instanceof DevelopmentRequestError && error.code === code;

test("canonical candidate package and event schemas reject unknown fields and enum values", () => {
  const preview = { bundle, digest: bundle.digest, verification_state: bundle.verification_state, expires_at_ms: Date.parse(bundle.expires_at) };
  const page = { events: [event], next_sequence: event.sequence, has_more: false, record_version: 1 };
  assert.ok(acceptsDevelopmentResponse("artifact_preview", preview));
  assert.ok(acceptsDevelopmentResponse("event_page", page));
  assert.equal(acceptsDevelopmentResponse("artifact_preview", { ...preview, bundle: { ...bundle, internal_path: "/private" } }), false);
  assert.equal(acceptsDevelopmentResponse("event_page", { ...page, events: [{ ...event, type: "unrecognized" }] }), false);
  assert.equal(acceptsDevelopmentResponse("event_page", { ...page, events: [{ ...event, budget: { ...event.budget, spent_tokens: null } }] }), false);
});

test("event pages require the requested attempt and contiguous cursors; reading uses only session headers", async () => {
  const controller = new AbortController();
  const reads: string[] = [];
  const api = createDevelopmentAPI(scope, controller.signal, async (target, options) => {
    reads.push(String(target));
    assert.equal(options?.method, "GET");
    assert.equal(options?.credentials, "same-origin");
    assert.equal(options?.cache, "no-store");
    const headers = new Headers(options.headers);
    assert.equal(headers.get("X-RadishMind-Active-Tenant"), scope.tenant_ref);
    assert.equal(headers.get("X-RadishMind-Active-Workspace"), scope.workspace_id);
    assert.equal(headers.get("X-RadishMind-CSRF-Token"), null);
    assert.equal(headers.get("Authorization"), null);
    return json({ events: [event], next_sequence: event.sequence, has_more: false, record_version: 1 });
  });
  assert.equal((await api.events("task_fixture", event.attempt_id, event.sequence - 1)).events.length, 1);
  await assert.rejects(api.events("task_fixture", "attempt_wrong", event.sequence - 1), failure("contract"));
  await assert.rejects(api.events("task_fixture", event.attempt_id, event.sequence), failure("contract"));
  assert.match(reads[0], /after_sequence=/u);
  controller.abort();
  await assert.rejects(api.events("task_fixture", event.attempt_id, 0));
  assert.equal(reads.length, 3);
});

test("receipt reads stay on the original scope and reject malformed or crossed references", async () => {
  const receipt = {
    request_id: "save_review", task_id: "task_fixture", attempt_id: "attempt_fixture", artifact_id: "devart_" + "a".repeat(32),
    request_digest: bundle.digest, operation: "save_artifact",
  };
  const api = createDevelopmentAPI(scope, new AbortController().signal, async () => json(receipt));
  const result = await api.receipt(receipt.request_id, "save_artifact", receipt.task_id, receipt.attempt_id);
  assert.equal(result.artifact_id, receipt.artifact_id);
  await assert.rejects(api.receipt(receipt.request_id, "save_artifact", receipt.task_id, "attempt_other"), failure("contract"));
  await assert.rejects(api.receipt(receipt.request_id, "start", receipt.task_id), failure("contract"));
  const missing = createDevelopmentAPI(scope, new AbortController().signal, async () => json({}, 404));
  await assert.rejects(missing.receipt(receipt.request_id, "save_artifact", receipt.task_id), (error: unknown) => error instanceof DevelopmentRequestError && error.status === 404);
});

test("save recovery checks the originating request even when two records have the same bundle", async () => {
  const { task_id, attempt_id } = bundle.origin;
  const payload = { request_id: savedRecord.request_id, expected_digest: bundle.digest };
  const receipt = {
    request_id: payload.request_id, task_id, attempt_id, artifact_id: savedRecord.artifact_id,
    request_digest: bundle.digest, operation: "save_artifact",
  };
  const root = `/v1/user-workspace/applications/${scope.application_id}/`;
  const read = (receiptResponse: Response, recordResponse?: Response) => createDevelopmentAPI(
    scope, new AbortController().signal, async (target, options) => {
      assert.equal(options?.method, "GET");
      const path = String(target).split("?")[0];
      if (path === root + "development-requests/" + payload.request_id) return receiptResponse;
      assert.equal(path, root + "development-artifacts/" + savedRecord.artifact_id);
      assert.ok(recordResponse, "A missing receipt must stop recovery before reading the artifact");
      return recordResponse;
    },
  ).recoverSave(task_id, attempt_id, payload);

  assert.deepEqual(await read(json(receipt), json(savedRecord)), savedRecord);
  await assert.rejects(read(json(receipt), json({ ...savedRecord, request_id: "other_save" })), failure("contract"));
  await assert.rejects(read(json({}, 404)), (error: unknown) => error instanceof DevelopmentRequestError && error.status === 404);
  await assert.rejects(read(json(receipt), json({}, 404)), (error: unknown) => error instanceof DevelopmentRequestError && error.status === 403);
});

test("export requires the original save request and timestamp for the displayed package", async () => {
  const exportRecord = (record: typeof savedRecord) => createDevelopmentAPI(
    scope, new AbortController().signal, async (target, options) => {
      const url = new URL(String(target), "http://localhost");
      assert.equal(options?.method, "GET");
      assert.equal(url.pathname, `/v1/user-workspace/applications/${scope.application_id}/development-artifacts/${savedRecord.artifact_id}/export`);
      const requestId = url.searchParams.get("request_id");
      assert.ok(requestId);
      assert.match(requestId, /^web_[a-f0-9]{32}$/u);
      return json({
        schema_version: "development_artifact_export.v1", record, request_id: requestId,
        exported_at: bundle.expires_at, digest: bundle.digest,
      });
    },
  ).exportArtifact(savedRecord);

  assert.deepEqual((await exportRecord(savedRecord)).record, savedRecord);
  await assert.rejects(exportRecord({ ...savedRecord, request_id: "other_save" }), failure("contract"));
  await assert.rejects(exportRecord({ ...savedRecord, saved_at: new Date(Date.parse(savedRecord.saved_at) + 1000).toISOString() }), failure("contract"));
});

test("bookmarks carry exact application-scoped identifiers and reject ambiguous targets", () => {
  const app = "app_aaaaaaaaaaaaaaaa";
  assert.deepEqual(parseDevelopmentRoute(developmentHref("workspace_demo", app, { taskId: "task_exact" })), {
    workspaceId: "workspace_demo", applicationId: app, taskId: "task_exact", artifactId: "",
  });
  for (const path of ["#development-tasks?task_id=task_exact", "#development-tasks?workspace_id=workspace_demo",
    developmentHref("workspace_demo", app) + "&application_id=" + app, developmentHref("workspace_demo", app) + "&candidate=private"]) {
    assert.equal(parseDevelopmentRoute(path), null);
  }
});
