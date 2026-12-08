import { useEffect, useRef, useState } from "react";
import { developmentRequestId, type DevelopmentAPI } from "./api.ts";
import { accessLost, Failure, type RejectAccess } from "./components.tsx";
import type { ArtifactScope, Capabilities, Contract } from "./contract.ts";
import { useDevelopmentMessages } from "./messages.ts";
import { developmentHref } from "./route.ts";

export function DevelopmentTaskIndex({ api, deny, scope }: { api: DevelopmentAPI; deny: RejectAccess; scope: ArtifactScope }) {
  const { m, date, status } = useDevelopmentMessages();
  const [capabilities, setCapabilities] = useState<Capabilities>();
  const [page, setPage] = useState<Contract["task_page"]>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(true);
  const [read, setRead] = useState(0);
  const operation = useRef(false);
  const createRequest = useRef("");
  useEffect(() => {
    let current = true;
    void Promise.all([api.capabilities(), api.tasks()]).then(([settings, entries]) => {
      if (!current) return;
      setCapabilities(settings);
      setPage(entries);
    }).catch(failure => {
      if (!current) return;
      if (accessLost(failure)) deny();
      else setError(failure);
    }).finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [api, read]); // The owning scope unmounts when its authority changes.

  async function moreOrCreate(kind: "more" | "create") {
    if (operation.current || !capabilities || !page) return;
    operation.current = true;
    setBusy(true);
    setError(undefined);
    const route = window.location.hash;
    try {
      if (kind === "create") {
        const model = capabilities.model_refs[0];
        if (!capabilities.eligibility.create_task.allowed || !model) return;
        createRequest.current ||= developmentRequestId();
        const detail = await api.create(createRequest.current, capabilities.source_profile_id, model, capabilities.limits);
        if (window.location.hash === route) window.location.hash = developmentHref(scope.workspace_id, scope.application_id, { taskId: detail.task.task_id });
      } else {
        const next = await api.tasks(page.next_cursor);
        const ids = new Set(page.tasks.map(task => task.task_id));
        setPage({ ...next, tasks: [...page.tasks, ...next.tasks.filter(task => !ids.has(task.task_id))] });
      }
    } catch (failure) {
      if (accessLost(failure)) deny();
      else setError(failure);
    } finally { operation.current = false; setBusy(false); }
  }

  return <>
    <header className="dev-task-heading"><h1>{m.title}</h1>
      <button className="dev-task-primary" type="button" disabled={busy || !capabilities?.eligibility.create_task.allowed}
        onClick={() => void moreOrCreate("create")}>{m.create}</button></header>
    <p>{m.requirement}</p>
    {capabilities && !capabilities.eligibility.create_task.allowed && <p role="status">{status(capabilities.eligibility.create_task.reason)}</p>}
    {error !== undefined && <><Failure error={error} />
      <button type="button" onClick={() => { setBusy(true); setError(undefined); setRead(value => value + 1); }}>{m.retry}</button></>}
    {busy && !page && <p role="status">{m.load}</p>}
    {page && <section aria-label={m.taskHistory}>
      <h2>{m.taskHistory}</h2>
      {page.tasks.length === 0 ? <p>{m.emptyTasks}</p> : <ul className="dev-task-list">
        {page.tasks.map(task => <li key={task.task_id}>
          <a href={developmentHref(scope.workspace_id, scope.application_id, { taskId: task.task_id })}>{m.taskTitle}</a>
          <span><code>{task.task_id}</code> · {date(task.created_at_ms)}</span>
        </li>)}
      </ul>}
      {page.has_more && <button type="button" disabled={busy} onClick={() => void moreOrCreate("more")}>{m.loadMore}</button>}
    </section>}
    {capabilities?.eligibility.read_artifacts.allowed && <DevelopmentPackageLinks api={api} scope={scope} onDenied={deny} />}
  </>;
}

export function DevelopmentPackageLinks({ api, scope, onDenied }: { api: DevelopmentAPI; scope: ArtifactScope; onDenied?: RejectAccess }) {
  const { m, date, status } = useDevelopmentMessages();
  const [page, setPage] = useState<Contract["artifact_page"]>();
  const [error, setError] = useState<unknown>();
  const [pending, setPending] = useState(true);
  const [request, setRequest] = useState({ cursor: "" });
  useEffect(() => {
    let current = true;
    void api.artifacts(request.cursor).then(next => {
      if (!current) return;
      setPage(previous => {
        if (!request.cursor || !previous) return next;
        const existing = new Set(previous.artifacts.map(item => item.artifact_id));
        return { ...next, artifacts: [...previous.artifacts, ...next.artifacts.filter(item => !existing.has(item.artifact_id))] };
      });
    }).catch(failure => {
      if (!current) return;
      if (accessLost(failure)) {
        setPage(undefined);
        onDenied?.();
      } else setError(failure);
    }).finally(() => { if (current) setPending(false); });
    return () => { current = false; };
  }, [api, request]);
  function load(cursor: string) {
    setPending(true);
    setError(undefined);
    setRequest({ cursor });
  }
  if (!page && error === undefined && !onDenied) return null;
  return <section aria-label={m.savedPackages} className="dev-task-package-list">
    <h2>{m.savedPackages}</h2>
    {error !== undefined && <Failure error={error} />}
    {!page && error === undefined && <p role="status">{m.load}</p>}
    {page?.artifacts.length === 0 && <p>{m.emptyArtifacts}</p>}
    {page && page.artifacts.length > 0 && <ul className="dev-task-list">{page.artifacts.map(item => <li key={item.artifact_id}>
      <a href={developmentHref(scope.workspace_id, scope.application_id, { artifactId: item.artifact_id })}>{item.artifact_id}</a>
      <span>{status(item.verification_state)} · {date(item.saved_at_ms)}</span>
    </li>)}</ul>}
    {(error !== undefined || page?.has_more) && <button type="button" disabled={pending}
      onClick={() => load(error !== undefined ? request.cursor : page?.next_cursor ?? "")}>
      {error !== undefined ? m.retryLoad : m.loadMore}
    </button>}
  </section>;
}
