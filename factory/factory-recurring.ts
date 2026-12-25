// Recurring Factory (F-801). Runs a stored template on a daily trigger; blocked by approval, window or overlap rules.
import { startTemplate } from "./factory-lib/trigger.mjs";

const { workflow, daily, Tick } = T3;

export default workflow(
  "factory-recurring",
  { version: 1, payload: Tick, triggers: [daily("02:00")] },
  Effect.fn(function* () {
    return yield* startTemplate({ T3, Effect, Schema, Option }, { kind: "tick" });
  }),
);
