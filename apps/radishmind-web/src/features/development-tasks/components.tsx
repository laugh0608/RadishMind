import { type ReactNode } from "react";
import { developmentError } from "./api.ts";
import { useDevelopmentMessages } from "./messages.ts";

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="dev-task-facts">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

export function Failure({ error }: { error: unknown }) {
  const { m } = useDevelopmentMessages();
  const failure = developmentError(error);
  const text = failure.status === 401 || failure.status === 403 || failure.status === 404 ? m.inaccessible
    : failure.status === 409 ? m.changed : failure.status === 410 ? m.sourceExpired
    : failure.status === 429 ? m.quota : failure.code === "contract" ? m.contractError
    : failure.status === 0 ? m.connection : failure.status >= 500 ? m.serverError : m.requestFailed;
  return <p className="dev-task-notice" role="alert">{text}</p>;
}

export function accessLost(error: unknown, exact = true) {
  const { status } = developmentError(error);
  return status === 401 || status === 403 || exact && status === 404;
}

export function uncertainWrite(error: unknown) {
  const { status } = developmentError(error);
  return status === 0 || status >= 500;
}

export type RejectAccess = () => void;
