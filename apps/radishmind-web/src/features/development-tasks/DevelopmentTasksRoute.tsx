import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLocalIdentity } from "../local-identity/localIdentityContext.ts";
import { listApplicationCatalogRecords, readApplicationCatalogConfig, readApplicationCatalogRecord, type ApplicationCatalogRecord } from "../control-plane-read/applicationCatalogConsumer.ts";
import { createDevelopmentAPI, type DevelopmentAPI } from "./api.ts";
import type { ArtifactScope } from "./contract.ts";
import { developmentHref, parseDevelopmentRoute } from "./route.ts";
import { useDevelopmentMessages } from "./messages.ts";
import { DevelopmentTaskIndex } from "./DevelopmentTaskIndex.tsx";
import type { RejectAccess } from "./components.tsx";
import "./developmentTasks.css";

const DevelopmentTaskDetail = lazy(() => import("./DevelopmentTaskDetail.tsx").then(module => ({ default: module.DevelopmentTaskDetail })));
const SavedDevelopmentPackage = lazy(() => import("./DevelopmentDelivery.tsx").then(module => ({ default: module.SavedDevelopmentPackage })));

type CatalogState = { application: ApplicationCatalogRecord | null; failure?: "denied" | "unavailable" };
const catalogConfig = readApplicationCatalogConfig();

export function DevelopmentScope({ scope, children }: {
  scope: ArtifactScope;
  children: (api: DevelopmentAPI, deny: RejectAccess) => ReactNode;
}) {
  const [api, setAPI] = useState<DevelopmentAPI>();
  const [denied, setDenied] = useState(false);
  const lifetime = useRef<AbortController>(null);
  const deny = useCallback(() => { lifetime.current?.abort(); setDenied(true); }, []);
  const { m } = useDevelopmentMessages();
  const { tenant_ref, workspace_id, account_id, application_id } = scope;
  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    setAPI(createDevelopmentAPI({ tenant_ref, workspace_id, account_id, application_id }, controller.signal));
    return () => controller.abort();
  }, [tenant_ref, workspace_id, account_id, application_id]);
  if (denied) return <p className="dev-task-notice" role="alert">{m.inaccessible}</p>;
  return api ? children(api, deny) : <p role="status">{m.load}</p>;
}

export default function DevelopmentTasksRoute({ hash, workspaceId, selectedApplicationId }: {
  hash: string; workspaceId: string; selectedApplicationId: string;
}) {
  const route = parseDevelopmentRoute(hash);
  const identity = useLocalIdentity();
  const { m } = useDevelopmentMessages();
  const id = route?.applicationId || selectedApplicationId;
  const account = identity?.profile.account.userId ?? "";
  const tenant = catalogConfig.tenantRef;
  return <section className="dev-task-page" id="development-tasks" aria-label={m.title}>
    {!route || route.workspaceId && route.workspaceId !== workspaceId ? (
      <p className="dev-task-notice" role="alert">{m.invalidLink}</p>
    ) : !account ? (
      <p className="dev-task-notice" role="alert">{m.inaccessible}</p>
    ) : !id ? (
      <ChooseOwnedApplication key={JSON.stringify([workspaceId, account, identity?.authorityRevision])}
        tenant={tenant} workspaceId={workspaceId} account={account} />
    ) : (
      <OwnedApplication key={JSON.stringify([tenant, workspaceId, account, id, identity?.authorityRevision])}
        scope={{ tenant_ref: tenant, workspace_id: workspaceId, account_id: account, application_id: id }}
        taskId={route.taskId} artifactId={route.artifactId} />
    )}
  </section>;
}

function OwnedApplication({ scope, taskId, artifactId }: { scope: ArtifactScope; taskId: string; artifactId: string }) {
  const { m } = useDevelopmentMessages();
  const [catalog, setCatalog] = useState<CatalogState>({ application: null });
  const [read, setRead] = useState(0);
  const { tenant_ref, workspace_id, account_id, application_id } = scope;
  useEffect(() => {
    let current = true;
    const config = { ...catalogConfig, tenantRef: tenant_ref, workspaceId: workspace_id, subjectRef: "user:" + account_id };
    void readApplicationCatalogRecord(config, application_id).then(result => {
      if (!current) return;
      const record = result.record;
      const owned = result.status === "loaded" && record?.applicationId === application_id && record.workspaceId === workspace_id
        && record.tenantRef === tenant_ref && record.ownerSubjectRef === "user:" + account_id;
      if (owned) setCatalog({ application: record });
      else setCatalog({ application: null, failure: result.status === "failed" && result.failureCode === "application_catalog_store_unavailable"
        ? "unavailable" : "denied" });
    });
    return () => { current = false; };
  }, [account_id, application_id, tenant_ref, workspace_id, read]);
  if (catalog.failure) return <><p className="dev-task-notice" role="alert">{catalog.failure === "unavailable" ? m.serverError : m.inaccessible}</p>
    <button type="button" onClick={() => { setCatalog({ application: null }); setRead(value => value + 1); }}>{m.retry}</button></>;
  if (!catalog.application) return <p role="status">{m.load}</p>;
  return <>
    <div className="dev-task-breadcrumb">
      <span><a href="#workspace-applications">{m.applications}</a> / {catalog.application.displayName} / {m.title}</span>
      <span className="dev-task-tag">{m.fixed}</span>
    </div>
    <DevelopmentScope scope={scope} key={taskId + "/" + artifactId}>
      {(api, deny) => <Suspense fallback={<p role="status">{m.load}</p>}>
        {artifactId ? <SavedDevelopmentPackage api={api} deny={deny} scope={scope} artifactId={artifactId} />
          : taskId ? <DevelopmentTaskDetail api={api} deny={deny} scope={scope} taskId={taskId} />
          : <DevelopmentTaskIndex api={api} deny={deny} scope={scope} />}
      </Suspense>}
    </DevelopmentScope>
  </>;
}

function ChooseOwnedApplication({ tenant, workspaceId, account }: { tenant: string; workspaceId: string; account: string }) {
  const { m } = useDevelopmentMessages();
  const [applications, setApplications] = useState<ApplicationCatalogRecord[]>([]);
  const [nextCursor, setNextCursor] = useState("");
  const [request, setRequest] = useState({ cursor: "" });
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    let current = true;
    const owner = "user:" + account;
    const config = { ...catalogConfig, tenantRef: tenant, workspaceId, subjectRef: owner };
    void listApplicationCatalogRecords(config, "active", request.cursor).then(result => {
      if (!current) return;
      if (result.status !== "ready" && result.status !== "empty") {
        setState("failed");
        return;
      }
      const owned = result.records.filter(app => app.ownerSubjectRef === owner);
      setApplications(previous => {
        if (!request.cursor) return owned;
        const existing = new Set(previous.map(app => app.applicationId));
        return [...previous, ...owned.filter(app => !existing.has(app.applicationId))];
      });
      setNextCursor(result.nextCursor);
      setState("ready");
    });
    return () => { current = false; };
  }, [account, request, tenant, workspaceId]);
  function load(cursor: string) {
    setState("loading");
    setRequest({ cursor });
  }
  return <div className="dev-task-content">
    <h1>{m.title}</h1><p>{m.chooseApp}</p>
    {state === "loading" && <p role="status">{m.load}</p>}
    {state === "failed" && <><p className="dev-task-notice" role="alert">{m.serverError}</p>
      <button type="button" onClick={() => load(request.cursor)}>{m.retry}</button></>}
    {state === "ready" && !applications.length && !nextCursor && <p role="status">{m.noOwnedApps}</p>}
    {applications.length > 0 && <ul className="dev-task-list">{applications.map(app => <li key={app.applicationId}>
      <a href={developmentHref(workspaceId, app.applicationId)}>{app.displayName}</a>
    </li>)}</ul>}
    {nextCursor && <button type="button" disabled={state === "loading"} onClick={() => load(nextCursor)}>{m.loadMore}</button>}
  </div>;
}
