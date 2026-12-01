export const developmentTasksAnchor = "#development-tasks";
export type DevelopmentRoute = { workspaceId: string; applicationId: string; taskId: string; artifactId: string };
const resourceId = /^[a-z][a-z0-9_-]{2,63}$/u;
const applicationIdPattern = /^app_[a-z0-9]{16}$/u;
const artifactIdPattern = /^devart_[a-f0-9]{32}$/u;
const keys = ["workspace_id", "application_id", "task_id", "artifact_id"] as const;

export function isDevelopmentTasksRoute(hash: string) {
  return hash === developmentTasksAnchor || hash.startsWith(developmentTasksAnchor + "?");
}

// An invalid explicit reference is never replaced with the active application.
export function parseDevelopmentRoute(hash: string): DevelopmentRoute | null {
  if (!isDevelopmentTasksRoute(hash) || hash.length > 512) return null;
  const query = new URLSearchParams(hash.slice(developmentTasksAnchor.length + 1));
  for (const key of query.keys()) {
    if (!keys.some(allowed => allowed === key) || query.getAll(key).length !== 1 || query.get(key) === "") return null;
  }
  const [workspaceId, applicationId, taskId, artifactId] = keys.map(key => query.get(key) ?? "");
  if (workspaceId && !resourceId.test(workspaceId) || applicationId && !applicationIdPattern.test(applicationId)
    || taskId && !resourceId.test(taskId) || artifactId && !artifactIdPattern.test(artifactId)
    || Boolean(workspaceId) !== Boolean(applicationId) || (taskId || artifactId) && !applicationId || taskId && artifactId) return null;
  return { workspaceId, applicationId, taskId, artifactId };
}

export function developmentHref(workspaceId: string, applicationId: string, ref?: { taskId: string } | { artifactId: string }) {
  const query = new URLSearchParams({ workspace_id: workspaceId, application_id: applicationId });
  if (ref) {
    if ("taskId" in ref) query.set("task_id", ref.taskId);
    else query.set("artifact_id", ref.artifactId);
  }
  return developmentTasksAnchor + "?" + query;
}
