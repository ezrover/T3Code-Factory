import { redact } from "./evidence.mjs";

export function safeMessage(value) {
  return redact(String(value ?? "").replace(/https?:\/\/[^\s/@]+@/gi, "https://[REDACTED]@")
    .replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]").replace(/\s+/g, " ")).text.slice(0, 320);
}

export function failure({ step, operation, outcome = "unknown", message, last = "Unknown" }) {
  const actions = {
    failed: "Inspect the failure in Workflows before starting another goal.",
    notification: "Answer in Workflows under Needs you. Leave the existing question open.",
    output: "Check the output file path and write permission, or omit --out to print the report.",
    server: "Check the T3 Code server and run the status command again.",
    claim: "Check the issue marker and labels before resuming intake.",
    push: "Compare the remote branch with the approved commit before resuming.",
    draft: "Check GitHub for the matching draft and operation marker before resuming.",
    stopped: "Inspect the run and retained branch before starting another goal.",
    paused: "Inspect the failed step in Workflows and resolve its cause before resuming.",
    command: "Check the command arguments and the current project state before retrying.",
  };
  return { step: safeMessage(step), operation, outcome, retrySafe: operation === "server",
    message: safeMessage(message || "No detail available"), last: safeMessage(last), next: actions[operation] ?? actions.command };
}

export function describeFailure(f) {
  return `${f.step} (${f.operation}, ${f.outcome}). ${f.message} Last confirmed action: ${f.last}. ${f.next}`;
}

export function runFailure(run) {
  const steps = run.steps ?? [];
  const failed = steps.findLast((s) => s.status === "failed");
  const last = steps.findLast((s) => s.status === "completed" && !/^(log:|onEnd$)/.test(s.name));
  const detail = failed?.detail || run.detail || run.result;
  const message = typeof detail === "string" ? detail : JSON.stringify(detail);
  const step = failed?.name ?? run.workflow;
  const context = step + " " + message;
  const operation = /\(draft,|matching draft|pull request/i.test(message) || /^draft/i.test(message) ? "draft" : /push-and-draft-pr|remote branch/i.test(context) ? "push"
    : /claim-/i.test(context) ? "claim" : run.status;
  return failure({ step, operation, outcome: run.status, message, last: last?.name });
}
