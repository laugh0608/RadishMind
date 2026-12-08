import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocalePreference } from "../../i18n/LocaleProvider.tsx";
import { formatDisplayDate, formatDisplayNumber } from "../../i18n/formatters.ts";
import { gatewayReviewState } from "./gatewayReviewMessages.ts";
import type { GatewayRequestHistoryDetail } from "./modelGatewayRequestHistoryConsumer.ts";
import { gatewayRequestTrace } from "./modelGatewayRequestRouteExplanation.ts";

export function GatewayRequestTrace({ detail }: { detail: GatewayRequestHistoryDetail }) {
  const { t } = useTranslation("gateway");
  const { locale } = useLocalePreference();
  const [position, setPosition] = useState(0);
  const steps = gatewayRequestTrace(detail);
  const step = steps[position];
  if (!step) return null;

  const date = (value: string) => formatDisplayDate(value, locale) ?? t($ => $.requestHistory.unavailable);
  return (
    <details className="gateway-request-trace">
      <summary>{t($ => $.requestHistory.trace.title)}</summary>
      <div className="gateway-request-trace-controls">
        <button type="button" disabled={position === 0} onClick={() => setPosition(position - 1)}>
          {t($ => $.requestHistory.trace.previous)}
        </button>
        <button type="button" disabled={position === steps.length - 1} onClick={() => setPosition(position + 1)}>
          {t($ => $.requestHistory.trace.next)}
        </button>
      </div>
      <div className="gateway-request-trace-step" aria-live="polite" aria-atomic="true">
        <p><strong>{t($ => $.requestHistory.trace.steps[step.kind])}</strong>{" · "}
          {t($ => $.requestHistory.trace.position, {
            current: formatDisplayNumber(position + 1, locale) ?? String(position + 1),
            total: formatDisplayNumber(steps.length, locale) ?? String(steps.length),
          })}
        </p>
        {step.kind === "plan" && (
          <>
            <ul>{step.plan.targets.map((target) => (
              <li key={target.attemptId}>
                {target.ordinal === 1 ? t($ => $.requestHistory.primary) : t($ => $.requestHistory.backup)}
                {` · ${target.providerId} / ${target.upstreamModel}`}
              </li>
            ))}</ul>
            {detail.providerAttempts.length === 0 && <p>{t($ => $.requestHistory.trace.noAttemptRecorded)}</p>}
          </>
        )}
        {(step.kind === "primary" || step.kind === "backup") && (
          <>
            <p>{`${step.attempt.providerId} / ${step.attempt.upstreamModel} · `}{gatewayReviewState(t, step.attempt.status)}</p>
            <p>{t($ => $.requestHistory.trace.dispatch[step.dispatch])}
              {step.dispatch === "responseRecorded" && step.attempt.failure?.httpStatusClass && ` · HTTP ${step.attempt.failure.httpStatusClass}`}
            </p>
            <p>{t($ => $.requestHistory.trace.attemptRecorded)}{" "}<time dateTime={step.attempt.startedAt}>{date(step.attempt.startedAt)}</time></p>
            {step.attempt.completedAt && <p>{t($ => $.requestHistory.completed)}{" "}<time dateTime={step.attempt.completedAt}>{date(step.attempt.completedAt)}</time></p>}
          </>
        )}
        {step.kind === "fallback" && <p>{t($ => $.requestHistory.fallbackExplanation[step.explanation.reason])}</p>}
        {step.kind === "result" && (
          <p>{gatewayReviewState(t, step.status)}{" · "}
            {step.completedAt ? <time dateTime={step.completedAt}>{date(step.completedAt)}</time> : t($ => $.requestHistory.notCompleted)}
          </p>
        )}
      </div>
    </details>
  );
}
