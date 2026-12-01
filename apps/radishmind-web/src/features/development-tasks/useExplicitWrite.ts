import { useRef, useState } from "react";
import { developmentError } from "./api.ts";
import { accessLost, uncertainWrite, type RejectAccess } from "./components.tsx";

export function useExplicitWrite<P extends { request_id: string }, Result>(
  send: (payload: P) => Promise<Result>,
  find: (payload: P) => Promise<Result>,
  complete: (result: Result) => void,
  deny: RejectAccess,
) {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ payload: P; checked: boolean }>();
  const [error, setError] = useState<unknown>();
  async function run(payload: P, action: "submit" | "lookup") {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const result = await (action === "submit" ? send(payload) : find(payload));
      setPending(undefined);
      complete(result);
    } catch (failure) {
      if (accessLost(failure, action === "submit")) deny();
      else if (action === "lookup") {
        // Only the exact receipt lookup's 404 makes the same request eligible
        // for manual resubmission. The outcome remains unknown.
        setPending({ payload, checked: developmentError(failure).status === 404 });
        if (developmentError(failure).status !== 404) setError(failure);
      } else {
        setPending(uncertainWrite(failure) ? { payload, checked: false } : undefined);
        setError(failure);
      }
    } finally { inFlight.current = false; setBusy(false); }
  }
  return {
    busy, pending, error, clearError: () => setError(undefined),
    submit: (payload: P) => run(payload, "submit"),
    lookup: () => pending && run(pending.payload, "lookup"),
    retry: () => pending?.checked && run(pending.payload, "submit"),
  };
}
