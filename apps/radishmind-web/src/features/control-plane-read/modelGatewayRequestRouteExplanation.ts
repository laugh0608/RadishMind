import type {
  GatewayProviderAttemptCostSummary,
  GatewayProviderAttemptPlan,
  GatewayRequestHistoryDetail,
} from "./modelGatewayRequestHistoryConsumer.ts";

type FallbackReason =
  | "noBackup"
  | "fallbackDisabled"
  | "backupQuotaRejected"
  | "backupCanceledBeforeDispatch"
  | "backupResultUnknown"
  | "backupAttemptRecorded"
  | "primaryFailureAllowedFallback"
  | "backupPending"
  | "primarySucceeded"
  | "primaryQuotaRejected"
  | "primaryFailureIneligible"
  | "noBackupAttemptYet"
  | "reasonNotRecorded";

type GatewayFallbackExplanation = {
  reason: FallbackReason;
  target?: GatewayProviderAttemptPlan["targets"][number];
};

export function explainGatewayFallback(detail: GatewayRequestHistoryDetail): GatewayFallbackExplanation | null {
  const plan = detail.attemptPlan;
  if (detail.schemaVersion !== "gateway_request_record.v3" || !plan) return null;
  const target = plan.targets[1];
  if (!target) return { reason: "noBackup" };

  const primary = detail.providerAttempts.find(attempt => attempt.attemptId === plan.targets[0]?.attemptId);
  const backup = detail.providerAttempts.find(attempt => attempt.attemptId === target.attemptId);
  if (backup) {
    if (backup.status === "quota_rejected") return { target, reason: "backupQuotaRejected" };
    if (backup.status === "failed" && !backup.quotaAdmissionId && backup.costEstimate.reason === "provider_not_attempted") {
      return { target, reason: "backupCanceledBeforeDispatch" };
    }
    if (backup.status === "outcome_unknown") return { target, reason: "backupResultUnknown" };
    if (primary?.failure?.fallbackDisposition === "eligible") return { target, reason: "primaryFailureAllowedFallback" };
    return { target, reason: "backupAttemptRecorded" };
  }

  if (!plan.fallbackAllowed) return { target, reason: "fallbackDisabled" };
  if (detail.attemptPhase === "fallback_pending") return { target, reason: "backupPending" };

  if (primary?.status === "succeeded") return { target, reason: "primarySucceeded" };
  if (primary?.status === "quota_rejected") return { target, reason: "primaryQuotaRejected" };
  if (primary?.failure?.fallbackDisposition === "ineligible") return { target, reason: "primaryFailureIneligible" };
  if (detail.attemptPhase === "not_started" || detail.attemptPhase === "primary_running") {
    return { target, reason: "noBackupAttemptYet" };
  }
  return { target, reason: "reasonNotRecorded" };
}

export function knownGatewayAttemptCost(summary: GatewayProviderAttemptCostSummary | null): number | null {
  return summary && summary.estimatedAttemptCount > 0 ? summary.knownCostMicros : null;
}
