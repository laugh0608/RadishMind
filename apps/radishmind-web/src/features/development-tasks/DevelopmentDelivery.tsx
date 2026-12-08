import { useEffect, useRef, useState, type ReactNode } from "react";
import { developmentError, type DevelopmentAPI } from "./api.ts";
import { accessLost, Facts, Failure, type RejectAccess } from "./components.tsx";
import type { ArtifactRecord, ArtifactScope, Attempt, Bundle, Preview, TaskDetail } from "./contract.ts";
import { useDevelopmentMessages } from "./messages.ts";
import { developmentHref } from "./route.ts";

export function DevelopmentDelivery({ api, detail, attempt, deny, scope, busy, writeError, clearWriteError, writeState, save }: {
  api: DevelopmentAPI; detail: TaskDetail; attempt?: Attempt; deny: RejectAccess;
  scope: ArtifactScope; busy: boolean; writeError: unknown; clearWriteError: () => void; writeState: ReactNode; save: (preview: Preview) => void;
}) {
  const { m, date, status } = useDevelopmentMessages();
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState<unknown>();
  const [reading, setReading] = useState(0);
  const [review, setReview] = useState(false);
  const [expired, setExpired] = useState(false);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const resourceCheck = attempt?.resource_check_status;
  const { task_id: taskId, attempt_id: attemptId } = detail.task;
  const mayPreview = detail.eligibility.preview_artifact.allowed && resourceCheck === "confirmed";
  useEffect(() => {
    if (!mayPreview || !attemptId) return;
    let current = true;
    void api.preview(taskId, attemptId).then(value => {
      if (current) setPreview(value);
    }).catch(failure => {
      if (!current) return;
      if (accessLost(failure)) deny();
      else setError(failure);
    });
    return () => { current = false; };
  }, [api, mayPreview, taskId, attemptId, reading]);

  useEffect(() => {
    if (!preview) return;
    setExpired(false);
    const timeout = window.setTimeout(() => { setExpired(true); setReview(false); }, Math.max(0, preview.expires_at_ms - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [preview]);

  useEffect(() => {
    if (writeError === undefined) return;
    const { status } = developmentError(writeError);
    if (status === 409 || status === 410) {
      setPreview(undefined);
      setError(writeError);
      setReview(false);
      clearWriteError();
    } else if (status !== 0 && status < 500) reviewButton.current?.focus();
  }, [writeError]);
  const current = mayPreview && preview && !expired && preview.expires_at_ms > Date.now() ? preview : undefined;
  const reload = () => { clearWriteError(); setError(undefined); setPreview(undefined); setReading(value => value + 1); };
  return <div className="dev-task-columns">
    <div className="dev-task-content">
      {current ? <CandidateContent key={current.digest} bundle={current.bundle} /> : <>
        <h2>{m.delivery}</h2>
        {error !== undefined ? <>
          {developmentError(error).status === 503 ? <p className="dev-task-notice" role="alert">{m.previewMissing}</p> : <Failure error={error} />}
          <button type="button" onClick={reload}>{m.preview}</button>
        </> : expired ? <p className="dev-task-notice" role="status">{m.sourceExpired}</p>
          : mayPreview ? <p role="status">{m.load}</p>
          : <p role="status">{resourceCheck === "confirmed" ? status(detail.eligibility.preview_artifact.reason) : m.noPreview}</p>}
      </>}
    </div>
    <aside className="dev-task-rail" aria-label={m.saveTitle}>
      <h2>{m.saveTitle}</h2>
      {current && <Facts rows={[
        [m.resourceCheck, status(resourceCheck ?? "unconfirmed")], [m.expires, date(current.expires_at_ms)],
        [m.packageDigest, <code>{current.digest}</code>],
      ]} />}
      {writeState}
      {current && <button ref={reviewButton} className="dev-task-primary" type="button"
        disabled={!detail.eligibility.save_artifact.allowed || busy} onClick={() => setReview(true)}>{m.reviewSave}</button>}
      {detail.saved_artifact_ids.length > 0 && <><h3>{m.savedPackages}</h3><ul className="dev-task-list">
        {detail.saved_artifact_ids.map(id => <li key={id}>
          <a href={developmentHref(scope.workspace_id, scope.application_id, { artifactId: id })}>{id}</a>
        </li>)}
      </ul></>}
    </aside>
    {review && current && <SaveDialog key={current.digest} preview={current} close={() => { setReview(false); window.requestAnimationFrame(() => reviewButton.current?.focus()); }} onSave={() => {
      setReview(false);
      if (current.expires_at_ms > Date.now() && detail.eligibility.save_artifact.allowed) save(current);
    }} />}
  </div>;
}

function SaveDialog({ preview, close, onSave }: { preview: Preview; close: () => void; onSave: () => void }) {
  const { m, status } = useDevelopmentMessages();
  const dialog = useRef<HTMLDialogElement>(null);
  const [checked, setChecked] = useState(false);
  const unverified = preview.verification_state !== "command_passed";
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    node.showModal();
    return () => { node.close(); };
  }, []);
  return <dialog className="dev-task-dialog" ref={dialog} aria-labelledby="dev-task-save-heading" onCancel={event => {
    event.preventDefault(); close();
  }}>
    <h2 id="dev-task-save-heading">{m.saveTitle}</h2>
    {unverified && <p className="dev-task-notice" role="status">{preview.verification_state === "stale" ? m.staleHint : m.unverifiedHint}</p>}
    <Facts rows={[[m.candidate, <code>{preview.bundle.candidate_digest}</code>], [m.evidence, status(preview.verification_state)],
      [m.packageDigest, <code>{preview.digest}</code>]]} />
    <p>{m.saveScope}</p>
    {unverified && <label className="dev-task-check"><input type="checkbox" checked={checked}
      onChange={event => setChecked(event.target.checked)} />{m.saveAcknowledge}</label>}
    <div className="dev-task-actions">
      <button type="button" onClick={close}>{m.close}</button>
      <button className="dev-task-primary" type="button" disabled={unverified && !checked} onClick={onSave}>
        {unverified ? m.saveUnverified : m.saveConfirmed}
      </button>
    </div>
  </dialog>;
}

type DiffLine = { position: number; text: string; kind: "context" | "removed" | "added" };
function compactDiff(base: string, candidate: string): DiffLine[] | null {
  const oldLines = base.split("\n");
  const newLines = candidate.split("\n");
  let start = 0;
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (start < oldEnd && start < newEnd && oldLines[start] === newLines[start]) start += 1;
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) { oldEnd -= 1; newEnd -= 1; }
  const maxChangedLinesPerSide = 16;
  if (oldEnd - start > maxChangedLinesPerSide || newEnd - start > maxChangedLinesPerSide) return null;
  const lines = (items: string[], from: number, to: number, kind: DiffLine["kind"]) =>
    items.slice(from, to).map((text, index) => ({ text, position: from + index + 1, kind }));
  return [
    ...lines(oldLines, Math.max(0, start - 2), start, "context"),
    ...lines(oldLines, start, oldEnd, "removed"),
    ...lines(newLines, start, newEnd, "added"),
    ...lines(newLines, newEnd, newEnd + 2, "context"),
  ];
}

function CandidateContent({ bundle }: { bundle: Bundle }) {
  const { m, status, date } = useDevelopmentMessages();
  const changed = bundle.files.filter(file => file.base_digest !== file.candidate_digest);
  const [filePath, setFilePath] = useState(changed[0]?.path ?? bundle.files[0]?.path);
  const file = bundle.files.find(item => item.path === filePath);
  const differences = file && file.base_digest !== file.candidate_digest ? compactDiff(file.base, file.candidate) : [];
  const latest = bundle.tests.at(-1);
  return <>
    <div className="dev-task-heading"><h2>{m.candidateChanges}</h2><span>{m.filesChanged} {changed.length}</span></div>
    <p className="dev-task-digest">{m.baseline} <code title={bundle.plan.baseline_digest}>{bundle.plan.baseline_digest.slice(7, 19)}</code>
      {" → "}{m.candidate} <code title={bundle.candidate_digest}>{bundle.candidate_digest.slice(7, 19)}</code></p>
    <label className="dev-task-file">{m.openCode}
      <select value={filePath} onChange={event => setFilePath(event.target.value)}>{bundle.files.map(item => <option key={item.path}>{item.path}</option>)}</select>
    </label>
    {differences === null ? <p className="dev-task-notice">{m.diffExceedsPreview}</p> : differences.length ? <div className="dev-task-code" tabIndex={0} aria-label={filePath}>
      {differences.map((line, i) => <div className={"dev-task-diff-" + line.kind} key={i}><span>{line.position}</span>
        <span>{line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " "}</span><code>{line.text}</code></div>)}
    </div> : <p>{m.noDiff}</p>}
    {bundle.patch && <details open={differences === null}><summary>{m.patch}</summary><pre className="dev-task-pre" tabIndex={0}>{bundle.patch}</pre></details>}
    {file && <details><summary>{m.openCode} · {file.path}</summary><pre className="dev-task-pre" tabIndex={0}>{file.candidate}</pre></details>}
    <div className="dev-task-heading dev-task-evidence"><h2>{m.evidence}</h2>
      <span className="dev-task-tag" data-tone={bundle.verification_state === "command_passed" ? "good" : "warning"}>
        {status(bundle.verification_state)}
      </span></div>
    {latest && <>
      <Facts rows={[[m.command, <code>{latest.argv.join(" ")}</code>], [m.testCandidate, <code>{latest.candidate_digest}</code>],
        [m.commandExit, latest.exit_known ? latest.exit_code : m.unknown], [m.oom, latest.oom_killed ? m.yes : m.no],
        [m.truncated, latest.output_truncated ? m.yes : m.no]]} />
      {bundle.tests.map(test => <details key={test.request_id}>
        <summary>{m.testOutput} · {status(test.status)} · {date(test.finished_at)}{test.log_redacted ? " · " + m.logRedacted : ""}</summary>
        <Facts rows={[[m.command, <code>{test.argv.join(" ")}</code>], [m.testCandidate, <code>{test.candidate_digest}</code>],
          [m.startedAt, date(test.started_at)], [m.go, <code>{test.image_digest}</code>], [m.executor, <code>{test.runner_digest}</code>]]} />
        <pre className="dev-task-pre" tabIndex={0}>{test.log}</pre>
      </details>)}
    </>}
  </>;
}

export function SavedDevelopmentPackage({ api, deny, scope, artifactId }: {
  api: DevelopmentAPI; deny: RejectAccess; scope: ArtifactScope; artifactId: string;
}) {
  const { m, date } = useDevelopmentMessages();
  const [record, setRecord] = useState<ArtifactRecord>();
  const [error, setError] = useState<unknown>();
  const [reading, setReading] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportDenied, setExportDenied] = useState(false);
  useEffect(() => {
    let current = true;
    void api.artifact(artifactId).then(value => { if (current) setRecord(value); }).catch(failure => {
      if (!current) return;
      if (accessLost(failure)) deny();
      else setError(failure);
    });
    return () => { current = false; };
  }, [api, artifactId, reading]);
  async function download() {
    if (!record || exporting) return;
    setError(undefined);
    setExporting(true);
    setExportDenied(false);
    const current = window.location.hash;
    try {
      const data = await api.exportArtifact(record);
      if (window.location.hash !== current) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = artifactId + ".json";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (failure) {
      if (developmentError(failure).status === 403) {
        try {
          await api.artifact(artifactId);
          setExportDenied(true);
        } catch (readFailure) {
          if (accessLost(readFailure)) deny();
          else setError(readFailure);
        }
      } else if (accessLost(failure)) deny();
      else setError(failure);
    } finally { setExporting(false); }
  }
  return <>
    <div className="dev-task-heading"><h1>{m.savedPackages}</h1>
      <a href={developmentHref(scope.workspace_id, scope.application_id)}>{m.back}</a></div>
    {error !== undefined && <Failure error={error} />}
    {!record && error === undefined && <p role="status">{m.load}</p>}
    {!record && error !== undefined && <button type="button" onClick={() => { setError(undefined); setReading(value => value + 1); }}>{m.retry}</button>}
    {record && <div className="dev-task-columns">
      <div className="dev-task-content"><CandidateContent key={record.bundle.digest} bundle={record.bundle} /></div>
      <aside className="dev-task-rail" aria-label={m.saved}>
        <h2>{m.saved}</h2>
        <Facts rows={[[m.artifactRef, <code>{record.artifact_id}</code>], [m.savedWhen, date(record.saved_at)],
          [m.packageDigest, <code>{record.bundle.digest}</code>]]} />
        {exportDenied && <p className="dev-task-notice" role="alert">{m.exportDenied}</p>}
        <button className="dev-task-primary" type="button" disabled={exporting} onClick={() => void download()}>{m.export}</button>
        <a className="dev-task-link" href={developmentHref(scope.workspace_id, scope.application_id, { taskId: record.bundle.origin.task_id })}>{m.goToTask}</a>
      </aside>
    </div>}
  </>;
}
