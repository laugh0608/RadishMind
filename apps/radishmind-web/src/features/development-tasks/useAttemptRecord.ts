import { useEffect, useRef, useState } from "react";
import { DevelopmentRequestError, type DevelopmentAPI } from "./api.ts";
import { accessLost, type RejectAccess } from "./components.tsx";
import type { Attempt, AttemptEvent } from "./contract.ts";

export type AttemptRecord = {
  attempt?: Attempt; events: AttemptEvent[]; cursor: number; eventVersion: number; readAt?: number;
};

export function useAttemptRecord(api: DevelopmentAPI, taskId: string, attemptId: string, onDenied: RejectAccess, refreshTask: () => Promise<unknown>) {
  const latest = useRef<AttemptRecord>({ events: [], cursor: 0, eventVersion: 0 });
  const listeners = useRef({ onDenied, refreshTask });
  useEffect(() => { listeners.current = { onDenied, refreshTask }; }, [onDenied, refreshTask]);
  const [record, setRecord] = useState(latest.current);
  const [failure, setFailure] = useState<unknown>();
  const refreshRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!attemptId) return;
    let timer: number | undefined;
    let current = true;
    let inFlight = false;
    let again = false;
    let denied = false;
    let completionRefreshed = false;
    const canRead = () => current && !denied && !document.hidden && navigator.onLine;
    const stopTimer = () => window.clearTimeout(timer);
    async function read() {
      stopTimer();
      if (!canRead()) return;
      if (inFlight) { again = true; return; }
      inFlight = true;
      const previous = latest.current;
      let caught: unknown;
      try {
        const attempt = await api.attempt(taskId, attemptId);
        if (!canRead()) return;
        if (previous.attempt && attempt.record_version < previous.attempt.record_version) {
          throw new DevelopmentRequestError(0, "contract");
        }
        let page;
        let next = latest.current;
        do {
          page = await api.events(taskId, attemptId, next.cursor);
          if (!canRead()) return;
          if (page.record_version < attempt.record_version || page.record_version < next.eventVersion) {
            throw new DevelopmentRequestError(0, "contract");
          }
          next = {
            attempt, cursor: page.next_sequence, eventVersion: page.record_version,
            events: next.events.concat(page.events), readAt: Date.now(),
          };
          latest.current = next;
          setRecord(next);
        } while (page.has_more);
        if (attempt.resource_check_status === "confirmed" && !completionRefreshed) {
          await listeners.current.refreshTask();
          completionRefreshed = true;
        }
        if (current) setFailure(undefined);
      } catch (error) {
        if (!current) return;
        caught = error;
        if (accessLost(error)) {
          denied = true;
          listeners.current.onDenied();
        } else setFailure(error);
      } finally {
        inFlight = false;
        if (canRead()) {
          if (again) { again = false; timer = window.setTimeout(read, 0); }
          else if (!completionRefreshed || caught !== undefined) timer = window.setTimeout(read, 2000);
        }
      }
    }
    const visibility = () => { if (document.hidden) stopTimer(); else void read(); };
    const online = () => { void read(); };
    const offline = () => { stopTimer(); setFailure(new DevelopmentRequestError(0, "connection")); };
    refreshRef.current = () => { void read(); };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    void read();
    return () => {
      current = false;
      stopTimer();
      refreshRef.current = () => {};
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
    };
  }, [api, taskId, attemptId]);
  return { record, failure, refresh: () => refreshRef.current() };
}
