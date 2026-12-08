import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { developmentRequestId, DevelopmentRequestError, type DevelopmentAPI, type SavePayload, type StartPayload } from "./api.ts";
import { accessLost, Facts, Failure, type RejectAccess } from "./components.tsx";
import { DevelopmentDelivery } from "./DevelopmentDelivery.tsx";
import { DevelopmentPlan, verificationCommand } from "./DevelopmentPlan.tsx";
import type { ArtifactScope, Capabilities, Limits, Preparation, Preview, TaskDetail } from "./contract.ts";
import { useDevelopmentMessages } from "./messages.ts";
import { developmentHref } from "./route.ts";
import { useAttemptRecord, type AttemptRecord } from "./useAttemptRecord.ts";
import { useExplicitWrite } from "./useExplicitWrite.ts";

const tabs = ["delivery", "record", "scope"] as const;
type Tab = typeof tabs[number];

export function DevelopmentTaskDetail({ api, deny, taskId, scope }: {
  api: DevelopmentAPI; deny: RejectAccess; taskId: string; scope: ArtifactScope;
}) {
  const { m } = useDevelopmentMessages();
  const [initial, setInitial] = useState<{ detail: TaskDetail; capabilities: Capabilities }>();
  const [error, setError] = useState<unknown>();
  const [read, setRead] = useState(0);
  useEffect(() => {
    let current = true;
    void Promise.all([api.task(taskId), api.capabilities()]).then(([detail, capabilities]) => {
      if (current) setInitial({ detail, capabilities });
    }).catch(failure => {
      if (!current) return;
      if (accessLost(failure)) deny();
      else setError(failure);
    });
    return () => { current = false; };
  }, [api, taskId, read]);
  if (initial) return <TaskWorkspace api={api} deny={deny} scope={scope} initial={initial.detail} capabilities={initial.capabilities} />;
  return <>
    <a href={developmentHref(scope.workspace_id, scope.application_id)}>{m.back}</a>
    {error !== undefined ? <><Failure error={error} /><button type="button" onClick={() => {
      setError(undefined); setRead(value => value + 1);
    }}>{m.retry}</button></> : <p role="status">{m.load}</p>}
  </>;
}

function TaskWorkspace({ initial, api, deny, scope, capabilities }: {
  initial: TaskDetail; api: DevelopmentAPI; deny: RejectAccess; scope: ArtifactScope; capabilities: Capabilities;
}) {
  const { m, status } = useDevelopmentMessages();
  const [detail, setDetail] = useState(initial);
  const [tab, setTab] = useState<Tab>(initial.task.attempt_id ? "record" : "scope");
  const [preparation, setPreparation] = useState<Preparation>();
  const [error, setError] = useState<unknown>();
  const [working, setWorking] = useState(false);
  const [cancelAcknowledged, setCancelAcknowledged] = useState(false);
  const operation = useRef(false);
  const { task_id: taskId, attempt_id: attemptId } = detail.task;

  async function readLatestTask() {
    const latest = await api.task(taskId);
    setDetail(previous => latest.task.record_version >= previous.task.record_version
      && (!previous.task.attempt_id || latest.task.attempt_id === previous.task.attempt_id) ? latest : previous);
    setPreparation(previous => previous?.task_version === latest.task.record_version && previous.plan.plan_digest === latest.plan.plan_digest
      && !latest.task.attempt_id ? previous : undefined);
    return latest;
  }

  async function refreshTask() {
    try { return await readLatestTask(); }
    catch (failure) {
      if (accessLost(failure)) deny();
      else setError(failure);
    }
  }
  const { record, failure: pollError, refresh: refreshAttempt } = useAttemptRecord(api, taskId, attemptId, deny, readLatestTask);

  const start = useExplicitWrite(
    (payload: StartPayload) => api.start(taskId, payload),
    async (payload: StartPayload) => {
      const receipt = await api.receipt(payload.request_id, "start", taskId);
      return receipt.attempt_id!;
    },
    (id) => {
      setDetail(current => ({ ...current, task: { ...current.task, attempt_id: id } }));
      setPreparation(undefined);
      setTab("record");
      void refreshTask();
    },
    deny,
  );
  const save = useExplicitWrite(
    (payload: SavePayload) => api.save(taskId, attemptId, payload),
    async (payload: SavePayload) => {
      const receipt = await api.receipt(payload.request_id, "save_artifact", taskId, attemptId);
      const saved = await api.artifact(receipt.artifact_id!).catch(failure => {
        if (accessLost(failure)) throw new DevelopmentRequestError(403, "session");
        throw failure;
      });
      if (saved.bundle.digest !== payload.expected_digest || saved.bundle.origin.task_id !== taskId || saved.bundle.origin.attempt_id !== attemptId) {
        throw new DevelopmentRequestError(0, "contract");
      }
      return saved;
    },
    saved => { window.location.hash = developmentHref(scope.workspace_id, scope.application_id, { artifactId: saved.artifact_id }); },
    deny,
  );

  async function operate(action: () => Promise<void>) {
    if (operation.current) return false;
    operation.current = true;
    setWorking(true);
    setError(undefined);
    try { await action(); return true; }
    catch (failure) {
      if (accessLost(failure)) deny();
      else { setError(failure); void refreshTask(); refreshAttempt(); }
      return false;
    } finally { operation.current = false; setWorking(false); }
  }

  function prepare() {
    start.clearError();
    void operate(async () => {
      setPreparation(undefined);
      const confirmation = await api.prepare(detail);
      const current = await refreshTask();
      if (current && current.task.record_version === confirmation.task_version && current.plan.plan_digest === confirmation.plan.plan_digest) {
        setPreparation(confirmation);
      }
    });
  }
  function revise(model: string, limits: Limits) {
    void operate(async () => {
      await api.revise(detail, model, limits);
      setPreparation(undefined);
      await refreshTask();
    });
  }
  function startPrepared(confirmation: Preparation) {
    if (working || start.pending || !detail.eligibility.start.allowed || confirmation.expires_at_ms <= Date.now()
      || confirmation.task_version !== detail.task.record_version || confirmation.plan.plan_digest !== detail.plan.plan_digest) return;
    void start.submit({
      request_id: developmentRequestId(), expected_version: confirmation.task_version,
      preparation_id: confirmation.preparation_id, confirmation_digest: confirmation.confirmation_digest,
    });
  }
  async function cancel() {
    const attempt = record.attempt;
    if (!attempt || attempt.phase !== "active" || !detail.eligibility.cancel.allowed || cancelAcknowledged) return false;
    return operate(async () => {
      const cancellation = await api.cancel(taskId, attemptId, attempt.record_version);
      setCancelAcknowledged(cancellation.cancellation_requested);
      refreshAttempt();
    });
  }
  function savePreview(preview: Preview) {
    if (!save.pending && detail.eligibility.save_artifact.allowed && record.attempt?.resource_check_status === "confirmed"
      && preview.expires_at_ms > Date.now()) {
      void save.submit({ request_id: developmentRequestId(), expected_digest: preview.digest });
    }
  }
  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>, item: Tab) {
    const index = tabs.indexOf(item);
    const keys = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    const next = tabs[keys[event.key as keyof typeof keys]];
    setTab(next);
    document.getElementById("dev-task-tab-" + next)?.focus();
  }

  const running = record.attempt;
  const statusText = running ? status(running.phase) : attemptId ? m.load : m.notStarted;
  return <>
    <div className="dev-task-heading dev-task-object"><div>
      <a href={developmentHref(scope.workspace_id, scope.application_id)}>{m.back}</a>
      <h1>{m.taskTitle}</h1>
      <p><code>{taskId}</code>{attemptId ? <> · {m.attempt} <code>{attemptId}</code></> : null} · {m.revision} {detail.task.plan_revision}</p>
    </div><span className="dev-task-tag" data-tone={running?.resource_check_status === "confirmed" && running.phase === "completed" ? "good"
      : running?.phase === "outcome_unknown" ? "warning" : undefined}>{statusText}</span></div>
    <div role="tablist" className="dev-task-tabs" aria-label={m.title}>{tabs.map(item => <button type="button" role="tab" key={item}
      id={"dev-task-tab-" + item} aria-controls="dev-task-active-panel" aria-selected={tab === item} tabIndex={tab === item ? 0 : -1}
      onClick={() => setTab(item)} onKeyDown={event => handleTabKey(event, item)}>{m[item]}</button>)}</div>
    {error !== undefined && <Failure error={error} />}
    {working && <p role="status">{m.pending}</p>}
    <section id="dev-task-active-panel" role="tabpanel" aria-labelledby={"dev-task-tab-" + tab} tabIndex={0}>
      {tab === "scope" && <DevelopmentPlan detail={detail} capabilities={capabilities} preparation={preparation}
        busy={working || start.busy || Boolean(start.pending)} onEdit={revise} onPrepare={prepare}
        onStart={startPrepared} onForget={() => setPreparation(undefined)}
        writeState={<WriteState label={m.uncertainStart} state={start}
          allowRetry={detail.eligibility.start.allowed && !attemptId} />} />}
      {tab === "record" && <ExecutionRecord attemptId={attemptId} record={record} failure={pollError} detail={detail}
        cancelRequested={cancelAcknowledged} working={working} cancel={cancel}
        retry={() => { setError(undefined); void refreshTask(); refreshAttempt(); }} />}
      {tab === "delivery" && <DevelopmentDelivery api={api} detail={detail} attempt={running} deny={deny} scope={scope}
        busy={working || save.busy || Boolean(save.pending)} save={savePreview} writeError={save.error} clearWriteError={save.clearError}
        writeState={<WriteState label={m.uncertainSave} state={save}
          allowRetry={detail.eligibility.save_artifact.allowed && running?.resource_check_status === "confirmed"} />} />}
    </section>
  </>;
}

function WriteState({ label, state, allowRetry }: {
  label: string; allowRetry: boolean;
  state: { busy: boolean; error: unknown; pending?: { payload: StartPayload | SavePayload; checked: boolean };
    lookup: () => Promise<void> | undefined; retry: () => Promise<void> | false | undefined };
}) {
  const { m } = useDevelopmentMessages();
  const payload = state.pending?.payload;
  const receiptButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (payload) receiptButton.current?.focus(); }, [payload]);
  return <>
    {state.busy && <p role="status">{m.pending}</p>}
    {state.error !== undefined && <Failure error={state.error} />}
    {payload && <div className="dev-task-notice" role="status">
      <h3>{label}</h3><p>{m.receiptHint}</p>
      <Facts rows={[[m.requestId, <code>{payload.request_id}</code>],
        ...("expected_digest" in payload ? [[m.packageDigest, <code>{payload.expected_digest}</code>]] as [string, ReactNode][] : [])]} />
      <button ref={receiptButton} type="button" disabled={state.busy} onClick={() => void state.lookup()}>{m.receiptQuery}</button>
      {state.pending?.checked && allowRetry && <button type="button" disabled={state.busy} onClick={() => void state.retry()}>{m.receiptRetry}</button>}
    </div>}
  </>;
}

function formatDuration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(seconds / 60).toString().padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

function ExecutionRecord({ attemptId, record, failure, detail, cancelRequested, working, cancel, retry }: {
  attemptId: string; record: AttemptRecord; failure: unknown; detail: TaskDetail; cancelRequested: boolean;
  working: boolean; cancel: () => Promise<boolean>; retry: () => void;
}) {
  const { m, status, date } = useDevelopmentMessages();
  const attempt = record.attempt;
  if (!attempt) return <div className="dev-task-content">
    {failure !== undefined ? <><Failure error={failure} /><button type="button" onClick={retry}>{m.retry}</button></>
      : <p role="status">{attemptId ? m.load : m.noAttempt}</p>}
  </div>;
  const pendingCleanup = attempt.resource_check_status !== "confirmed" && (cancelRequested || attempt.phase !== "active");
  const limits: Limits = detail.plan.attempt_plan.limits;
  const started = record.events[0]?.occurred_at_ms;
  const end = attempt.resource_check_status === "confirmed" ? record.events.at(-1)?.occurred_at_ms : record.readAt;
  const tool = attempt.active_tool;
  return <div className="dev-task-columns dev-task-execution" data-unconfirmed={pendingCleanup}>
    <div className="dev-task-content dev-task-execution-main">
      <div className="dev-task-execution-summary">
      <header className="dev-task-heading"><h2>{m.record}</h2><span aria-live="polite">{m.cursor} {record.cursor}</span></header>
      {failure !== undefined && <Failure error={failure} />}
      {pendingCleanup && <div className="dev-task-notice" role="status">
        <strong>{m.runningUnknown}</strong>{cancelRequested || attempt.phase === "cancel_requested" ? <p>{m.cancelRequested}</p> : null}
      </div>}
      {tool.state === "active" && <div className="dev-task-tool">
        <h3>{status(tool.name)}</h3>
        {tool.name === "run_tests" && <code>{verificationCommand}</code>}
        <Facts rows={[[m.candidate, <code>{tool.candidate_digest}</code>], [m.startedAt, date(tool.started_at_ms)],
          [m.elapsed, record.readAt ? formatDuration(record.readAt - tool.started_at_ms) : m.unknown]]} />
      </div>}
      </div>
      <div className="dev-task-execution-events">
      {record.events.length ? <ol className="dev-task-timeline">{record.events.map(event => <li key={event.sequence}>
        <time dateTime={new Date(event.occurred_at_ms).toISOString()}>{date(event.occurred_at_ms)}</time>
        <div><strong>{status(event.type)}</strong>{event.reason && <p>{status(event.reason)}</p>}</div>
        <span className="dev-task-tag">{event.sequence}</span>
      </li>)}</ol> : <p>{m.noEvents}</p>}
      </div>
    </div>
    <aside className="dev-task-rail" aria-label={m.resourceCheck}>
      <h2>{m.resourceCheck}</h2>
      <Facts rows={[
        [m.modelConnection, status(attempt.resource_status.model_connection)], [m.sdkWorker, status(attempt.resource_status.sdk_worker)],
        [m.codeEnvironment, status(attempt.resource_status.code_environment)],
        [m.elapsed, started !== undefined && end !== undefined ? formatDuration(end - started) : m.unknown],
        [m.modelCalls, attempt.budget.model_reservations + " / " + limits.max_model_calls],
        [m.toolCalls, attempt.budget.tool_reservations + " / " + limits.max_tool_calls],
        [m.usage, attempt.usage_status === "settled" ? attempt.budget.spent_tokens + " " + m.tokens + " · " + attempt.budget.spent_cost_microusd + " μUSD"
          : attempt.usage_status === "unknown" ? m.unknownUsage : status(attempt.usage_status)],
        [m.retained, attempt.budget.held_tokens + " " + m.tokens + " · " + attempt.budget.held_cost_microusd + " μUSD"],
      ]} />
      {attempt.phase === "active" && detail.eligibility.cancel.allowed && <><h3>{m.cancelTitle}</h3><p>{m.cancelHint}</p>
        <button type="button" disabled={working || cancelRequested} onClick={event => {
          const button = event.currentTarget;
          void cancel().then(accepted => {
            if (!accepted) window.requestAnimationFrame(() => { if (button.isConnected && !button.disabled) button.focus(); });
          });
        }}>{m.requestCancel}</button></>}
      {cancelRequested && attempt.phase === "active" && <p role="status">{m.cancelRequested}</p>}
      <button type="button" className={pendingCleanup ? "dev-task-primary" : undefined} onClick={retry}>{m.retry}</button>
    </aside>
  </div>;
}
