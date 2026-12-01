import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Facts } from "./components.tsx";
import type { Capabilities, Limits, Preparation, TaskDetail } from "./contract.ts";
import { useDevelopmentMessages } from "./messages.ts";

export const verificationCommand = "go test -json -count=1 ./...";

export function DevelopmentPlan({
  detail, capabilities, preparation, busy, onEdit, onPrepare, onStart, onForget, writeState,
}: {
  detail: TaskDetail; capabilities: Capabilities; preparation?: Preparation; busy: boolean;
  onEdit: (model: string, limits: Limits) => void; onPrepare: () => void; onStart: (preparation: Preparation) => void;
  onForget: () => void; writeState: ReactNode;
}) {
  const { m, date, status } = useDevelopmentMessages();
  const [checked, setChecked] = useState(false);
  const [expired, setExpired] = useState(false);
  const plan = detail.plan;
  const profile = preparation?.plan ?? plan;
  const rules = profile.attempt_plan;
  useEffect(() => {
    setChecked(false);
    setExpired(false);
    if (!preparation) return;
    const timeout = window.setTimeout(() => { setChecked(false); setExpired(true); }, Math.max(0, preparation.expires_at_ms - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [preparation]);
  const valid = preparation && !expired && preparation.expires_at_ms > Date.now()
    && preparation.task_version === detail.task.record_version && preparation.plan.plan_digest === plan.plan_digest
    && detail.eligibility.start.allowed;
  const attempt = detail.task.attempt_id;

  return <div className="dev-task-columns">
    <div className="dev-task-content">
      <h2>{m.plan}</h2>
      <Facts rows={[[m.source, <code>{profile.source_profile_id} · {profile.source_version}</code>]]} />
      <p>{m.requirement}</p>
      <Facts rows={[
        ...rules.tools.read_paths.map((path): [string, string] => [path, rules.tools.write_paths.includes(path) ? m.writable : m.readable]),
        [m.command, <code>{verificationCommand}</code>], [m.model, <code>{rules.model_ref}</code>],
        [m.modelCalls, rules.limits.max_model_calls], [m.toolCalls, rules.limits.max_tool_calls],
        [m.tokens, rules.limits.max_tokens], [m.cost, rules.limits.max_cost_microusd],
        [m.attemptLimit, rules.lifetime_ms / 1000 + " " + m.seconds], [m.commandLimit, capabilities.max_command_timeout_ms / 1000 + " " + m.seconds],
      ]} />
      <details><summary>{m.planDetails}</summary><Facts rows={[
        [m.baseline, <code>{rules.baseline_digest}</code>], [m.planDigest, <code>{profile.plan_digest}</code>],
        [m.initialMessages, <code>{rules.initial_messages_digest}</code>], [m.sdk, <code>{profile.sdk_image_digest}</code>],
        [m.go, <code>{profile.go_image_digest}</code>], [m.executor, <code>{profile.executor_digest}</code>],
        ...(preparation ? [[m.eligibility, <code>{preparation.eligibility_digest}</code>]] as [string, ReactNode][] : []),
      ]} /></details>
    </div>
    <aside className="dev-task-rail" aria-label={m.confirmTitle}>
      <h2>{m.confirmTitle}</h2>
      <Facts rows={[[m.revision, profile.plan_revision],
        ...(preparation ? [[m.confirmExpires, date(preparation.expires_at_ms)]] as [string, string][] : [])]} />
      <p>{m.confirmHint}</p><h3>{m.retention}</h3><p>{m.retentionBody}</p>
      {writeState}
      {!attempt && preparation && <>
        {!valid && <p className="dev-task-notice" role="status">{expired || preparation.expires_at_ms <= Date.now()
          ? m.expiredConfirmation : status(detail.eligibility.start.reason)}</p>}
        <label className="dev-task-check"><input type="checkbox" checked={checked} disabled={!valid || busy}
          onChange={event => setChecked(event.target.checked)} />{m.confirmRead}</label>
        <button className="dev-task-primary" type="button" disabled={!checked || !valid || busy}
          onClick={() => { if (preparation.expires_at_ms > Date.now()) onStart(preparation); }}>{m.confirmStart}</button>
        <button type="button" disabled={busy} onClick={() => { setChecked(false); onForget(); }}>{m.returnPlan}</button>
      </>}
      {!attempt && !preparation && <>
        {detail.eligibility.revise_plan.allowed && <PlanEditor key={plan.plan_digest}
          capabilities={capabilities} limits={rules.limits} model={rules.model_ref} busy={busy} onSave={onEdit} />}
        {!detail.eligibility.prepare.allowed && <p role="status">{status(detail.eligibility.prepare.reason)}</p>}
        <button className="dev-task-primary" type="button" disabled={busy || !detail.eligibility.prepare.allowed} onClick={onPrepare}>{m.prepare}</button>
      </>}
    </aside>
  </div>;
}

function PlanEditor({ limits, model, capabilities, busy, onSave }: {
  limits: Limits; model: string; capabilities: Capabilities; busy: boolean; onSave: (model: string, limits: Limits) => void;
}) {
  const { m } = useDevelopmentMessages();
  const [expanded, setExpanded] = useState(false);
  const fields = [
    ["max_model_calls", m.modelCalls], ["max_tool_calls", m.toolCalls], ["max_tokens", m.tokens], ["max_cost_microusd", m.cost],
  ] as const;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = { ...limits };
    for (const [key] of fields) {
      const value = Number(form.get(key));
      if (!Number.isSafeInteger(value) || value < 1 || value > capabilities.limits[key]) return;
      values[key] = value;
    }
    const nextModel = form.get("model");
    if (typeof nextModel === "string" && capabilities.model_refs.includes(nextModel)) onSave(nextModel, values);
  }
  return <details open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{m.returnPlan}</summary>
    <form onSubmit={submit} className="dev-task-plan-form">
      <label>{m.model}<select name="model" defaultValue={model}>{capabilities.model_refs.map(ref => <option key={ref}>{ref}</option>)}</select></label>
      {fields.map(([key, label]) => <label key={key}>{label}<input name={key} type="number" min={1}
        step={1} max={capabilities.limits[key]} defaultValue={limits[key]} required /></label>)}
      <button type="submit" disabled={busy}>{m.savePlan}</button>
    </form>
  </details>;
}
