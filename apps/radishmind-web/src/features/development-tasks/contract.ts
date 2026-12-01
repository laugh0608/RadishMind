import delivery from "../../../../../contracts/development-task-delivery.schema.json" with { type: "json" };
import plan from "../../../../../contracts/development-attempt-plan.schema.json" with { type: "json" };
import delegation from "../../../../../contracts/development-attempt-delegation.schema.json" with { type: "json" };
import event from "../../../../../contracts/development-attempt-event.schema.json" with { type: "json" };
import artifact from "../../../../../contracts/development-artifact.schema.json" with { type: "json" };
import tool from "../../../../../contracts/development-tool-action.schema.json" with { type: "json" };
import probe from "../../../../../contracts/development-task-probe-plan.schema.json" with { type: "json" };

export type Limits = {
  max_model_calls: number; max_tool_calls: number; max_tokens: number; max_cost_microusd: number;
};
type Eligibility = { allowed: boolean; reason: string };
export type Capabilities = {
  source_profile_id: string; source_version: string; baseline_digest: string;
  model_refs: string[]; limits: Limits; max_command_timeout_ms: number; max_attempt_lifetime_ms: number;
  eligibility: Record<"create_task" | "read_tasks" | "read_artifacts", Eligibility>;
};
export type Task = { task_id: string; record_version: number; plan_revision: number; attempt_id: string; created_at_ms: number };
export type AttemptPlan = {
  application_id: string; model_ref: string; baseline_digest: string; initial_messages_digest: string;
  tools: { read_paths: string[]; write_paths: string[]; verification_profile: string };
  limits: Limits; lifetime_ms: number;
};
export type Plan = {
  plan_revision: number; plan_digest: string; source_profile_id: string; source_version: string;
  sdk_image_digest: string; go_image_digest: string; executor_digest: string; retention_policy_version: string;
  attempt_plan: AttemptPlan;
};
export type TaskDetail = {
  task: Task; plan: Plan; saved_artifact_ids: string[];
  eligibility: Record<"prepare" | "start" | "revise_plan" | "cancel" | "preview_artifact" | "save_artifact", Eligibility>;
};
export type Preparation = {
  preparation_id: string; task_id: string; task_version: number; plan_revision: number;
  confirmation_digest: string; eligibility_digest: string; expires_at_ms: number; prepared_at_ms: number; plan: Plan;
};
export type Phase = "active" | "cancel_requested" | "cancelled" | "completed" | "failed" | "outcome_unknown";
type Budget = {
  model_reservations: number; tool_reservations: number; spent_tokens: number; spent_cost_microusd: number;
  held_tokens: number; held_cost_microusd: number; in_flight: number; unresolved: number;
};
export type Attempt = {
  attempt_id: string; record_version: number; phase: Phase; termination_status: string; usage_status: string;
  budget: Budget; resource_check_status: string;
  resource_status: Record<"model_connection" | "sdk_worker" | "code_environment", string>;
  active_tool: { state: "idle" } | { state: "active"; name: string; sequence: number; candidate_digest: string; started_at_ms: number };
};
export type AttemptEvent = { attempt_id: string; sequence: number; occurred_at_ms: number; type: string; reason: string; request_id: string };
type File = { path: string; base: string; candidate: string; base_digest: string; candidate_digest: string };
type Test = {
  request_id: string; candidate_digest: string; argv: string[]; image_digest: string; runner_digest: string;
  started_at: string; finished_at: string; status: string; exit_known: boolean; exit_code: number;
  oom_killed: boolean; output_truncated: boolean; log: string; log_redacted: boolean;
};
export type ArtifactScope = { tenant_ref: string; workspace_id: string; account_id: string; application_id: string };
export type Bundle = {
  scope: ArtifactScope; origin: { task_id: string; run_id: string; attempt_id: string; application_id: string; account_id: string; workspace_id: string };
  attempt_state: Phase; plan: AttemptPlan; digest: string; candidate_digest: string; verification_state: string;
  expires_at: string; files: File[]; patch: string; tests: Test[];
};
export type Preview = { bundle: Bundle; digest: string; verification_state: string; expires_at_ms: number };
export type ArtifactRecord = { artifact_id: string; request_id: string; saved_at: string; bundle: Bundle };
export type ArtifactSummary = { artifact_id: string; task_id: string; attempt_id: string; digest: string; verification_state: string; saved_at_ms: number };
type Receipt = { request_id: string; operation: string; task_id: string; attempt_id?: string; artifact_id?: string };
export type Contract = {
  capabilities: Capabilities; task_page: { tasks: Task[]; next_cursor: string; has_more: boolean };
  task_detail: TaskDetail; plan_revision: Plan; preparation: Preparation;
  attempt_reference: { task_id: string; attempt_id: string }; attempt: Attempt;
  event_page: { events: AttemptEvent[]; next_sequence: number; has_more: boolean; record_version: number };
  cancel_result: { cancellation_requested: boolean; attempt: Attempt };
  artifact_preview: Preview; artifact_record: ArtifactRecord;
  artifact_page: { artifacts: ArtifactSummary[]; next_cursor: string; has_more: boolean };
  artifact_export: { record: ArtifactRecord; request_id: string; exported_at: string; digest: string };
  request_receipt: Receipt;
};

type Schema = boolean | {
  $ref?: string; type?: "object" | "array" | "string" | "integer" | "boolean";
  const?: unknown; enum?: unknown[]; pattern?: string; format?: "date-time";
  minimum?: number; maximum?: number; minLength?: number; maxLength?: number;
  properties?: Record<string, Schema>; required?: string[]; additionalProperties?: false;
  items?: Schema; prefixItems?: Schema[]; minItems?: number; maxItems?: number; uniqueItems?: boolean;
  allOf?: Schema[]; anyOf?: Schema[]; oneOf?: Schema[]; not?: Schema;
  if?: Schema; then?: Schema; else?: Schema;
};
const documents = new Map([delivery, plan, delegation, event, artifact, probe, tool].map(value => [value.$id, value]));
const expressions = new Map<string, RegExp>();

function equal(actual: unknown, expected: unknown): boolean {
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length && expected.every((item, i) => equal(actual[i], item));
  }
  return actual === expected;
}

function reference(ref: string, base: string): [Schema, string] {
  const url = new URL(ref, base);
  const pointer = url.hash.slice(1);
  url.hash = "";
  let value: unknown = documents.get(url.href);
  for (const key of pointer.split("/").slice(1)) {
    value = value && typeof value === "object" && Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
  }
  if (value === undefined) throw new Error("Unknown development contract reference");
  return [value as Schema, url.href];
}

// The delivery responses use only this subset of JSON Schema. Documents and
// references come from the repository build, never from the HTTP response.
function matches(schema: Schema, value: unknown, base: string): boolean {
  if (typeof schema === "boolean") return schema;
  const check = (child: Schema, item = value) => matches(child, item, base);
  if (schema.$ref) {
    const [target, document] = reference(schema.$ref, base);
    if (!matches(target, value, document)) return false;
  }
  if (Object.hasOwn(schema, "const") && !equal(value, schema.const)) return false;
  if (schema.enum && !schema.enum.some(item => equal(value, item))) return false;
  if (schema.not !== undefined && check(schema.not)) return false;
  if (schema.allOf && !schema.allOf.every(child => check(child))) return false;
  if (schema.anyOf && !schema.anyOf.some(child => check(child))) return false;
  if (schema.oneOf && schema.oneOf.filter(child => check(child)).length !== 1) return false;
  if (schema.if !== undefined && !check((check(schema.if) ? schema.then : schema.else) ?? true)) return false;

  const object = value !== null && typeof value === "object" && !Array.isArray(value);
  if (schema.type === "object" && !object || schema.type === "array" && !Array.isArray(value)
    || schema.type === "string" && typeof value !== "string" || schema.type === "boolean" && typeof value !== "boolean"
    || schema.type === "integer" && !Number.isSafeInteger(value)) return false;
  if (object) {
    const record = value as Record<string, unknown>;
    if (schema.required?.some(key => !Object.hasOwn(record, key))) return false;
    for (const [key, item] of Object.entries(record)) {
      const field = schema.properties && Object.hasOwn(schema.properties, key) ? schema.properties[key] : schema.additionalProperties;
      if (field !== undefined && !check(field, item)) return false;
    }
  }
  if (Array.isArray(value)) {
    if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity)) return false;
    if (schema.uniqueItems && new Set(value.map(item => JSON.stringify(item))).size !== value.length) return false;
    if (!value.every((item, i) => check(schema.prefixItems?.[i] ?? schema.items ?? true, item))) return false;
  }
  if (typeof value === "number" && (value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity))) return false;
  if (typeof value === "string") {
    if (schema.minLength !== undefined || schema.maxLength !== undefined) {
      const length = [...value].length;
      if (length < (schema.minLength ?? 0) || length > (schema.maxLength ?? Infinity)) return false;
    }
    if (schema.pattern) {
      let expression = expressions.get(schema.pattern);
      if (!expression) {
        expression = new RegExp(schema.pattern, "u");
        expressions.set(schema.pattern, expression);
      }
      if (!expression.test(value)) return false;
    }
    if (schema.format === "date-time" && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value) || !Number.isFinite(Date.parse(value)))) return false;
  }
  return true;
}

export function acceptsDevelopmentResponse<K extends keyof Contract>(definition: K, value: unknown): value is Contract[K] {
  return matches(delivery.$defs[definition] as Schema, value, delivery.$id);
}
