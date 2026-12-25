// Webhook trigger for the Factory (F-807). POST {"template":"<name>"} to the hook URL from `t3 workflow hooks`.
import { startTemplate, templateNamed } from "./factory-lib/trigger.mjs";

const { workflow, step, skip, webhook, WebhookRequest } = T3;

export default workflow(
  "factory-hook",
  { version: 1, payload: WebhookRequest, triggers: [webhook("factory")] },
  Effect.fn(function* (req) {
    const body = yield* step("parse", { returns: Schema.String }, Effect.sync(() => String(req.body ?? "")));
    const { name, problem } = templateNamed(body);
    if (problem) return yield* skip(problem);
    return yield* startTemplate({ T3, Effect, Schema, Option }, { kind: "webhook", name });
  }),
);
