import { useEffect, useState } from "react";
import { useLocalIdentity } from "../local-identity/localIdentityContext.ts";
import { workbenchConfiguration } from "../../runtime/workbenchConfiguration.ts";
import { createDevelopmentAPI, type DevelopmentAPI } from "./api.ts";
import type { ArtifactScope } from "./contract.ts";
import { DevelopmentPackageLinks } from "./DevelopmentTaskIndex.tsx";
import "./developmentTasks.css";

export default function DevelopmentResultLinks({ applicationId, workspaceId, owner }: {
  applicationId: string; workspaceId: string; owner: string;
}) {
  const identity = useLocalIdentity();
  const tenant = workbenchConfiguration()?.tenant_ref;
  const account = identity?.profile.account.userId;
  if (!tenant || !account || owner !== "user:" + account || !applicationId || !workspaceId) return null;
  return <ApplicationPackages key={JSON.stringify([tenant, workspaceId, account, applicationId, identity.authorityRevision])}
    scope={{ tenant_ref: tenant, workspace_id: workspaceId, account_id: account, application_id: applicationId }} />;
}

function ApplicationPackages({ scope }: { scope: ArtifactScope }) {
  const [api, setAPI] = useState<DevelopmentAPI>();
  useEffect(() => {
    const controller = new AbortController();
    setAPI(createDevelopmentAPI(scope, controller.signal));
    return () => controller.abort();
  }, [scope]);
  return api ? <DevelopmentPackageLinks api={api} scope={scope} /> : null;
}
