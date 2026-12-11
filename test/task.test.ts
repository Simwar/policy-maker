import { describe, expect, test } from "bun:test";
import { parseTask } from "../src/task.ts";
import { SPEND_DOCUMENT, taskText } from "./fixtures.ts";

describe("parseTask", () => {
  test("reads the title, fingerprint, why and payload from a sentinel policy task", () => {
    const task = parseTask(taskText());
    expect(task.title).toBe("Cap the agent's daily spend");
    expect(task.reportedBy).toBe("sentinel");
    expect(task.fingerprint).toBe("security:runaway_spend:agent_spend_exceeds");
    expect(task.why).toBe("Runaway runs have no step limit.");
    expect(task.traces).toEqual([
      { id: "trace-a", url: "https://app.astropods.ai/accounts/acme/agents/dep-1/quality/traces?trace=trace-a" },
    ]);
    expect(task.payload).toEqual({ status: "ok", value: { document: SPEND_DOCUMENT } });
  });

  test("reports a payload cut off by the description limit", () => {
    expect(parseTask(taskText().slice(0, -20)).payload).toEqual({ status: "truncated" });
  });

  test("reports a missing Payload section", () => {
    expect(parseTask(taskText().split("\n\n### Payload")[0]).payload).toEqual({ status: "missing" });
  });
});
