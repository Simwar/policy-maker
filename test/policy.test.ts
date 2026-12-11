import { describe, expect, test } from "bun:test";
import type { StreamHooks, StreamOptions } from "@astropods/adapter-core";
import { createAdapter } from "../src/agent.ts";
import { checkPolicy } from "../src/policy.ts";
import { parseTask } from "../src/task.ts";
import { writePolicy } from "../src/writer.ts";
import { SPEND_DOCUMENT, taskText } from "./fixtures.ts";

const errorsOf = (doc: unknown) => {
  const r = checkPolicy(doc);
  return r.ok ? [] : r.errors.map((e) => `${e.path}: ${e.problem}`);
};

describe("checkPolicy", () => {
  test("accepts the sentinel's spend policy unchanged", () => {
    expect(checkPolicy(SPEND_DOCUMENT)).toEqual({ ok: true, document: SPEND_DOCUMENT as never });
  });

  test("names a nameless document after its trigger and fills the entity", () => {
    const { name: _, entity: __, ...rest } = SPEND_DOCUMENT;
    const r = checkPolicy(rest);
    expect(r.ok && r.document.name).toBe("The agent spends over $12 per day");
    expect(r.ok && r.document.entity).toBe("agent");
  });

  test("rejects an unknown trigger and lists the scope's triggers", () => {
    expect(errorsOf({ ...SPEND_DOCUMENT, when: { kind: "agent_spends" } })).toEqual([
      "when.kind: unknown trigger \"agent_spends\" (valid: agent_spend_exceeds, agent_traffic_below, agent_deploy_status)",
    ]);
  });

  test("rejects a trigger the scope cannot watch", () => {
    expect(errorsOf({ ...SPEND_DOCUMENT, entity: undefined, when: { kind: "account_spend_exceeds", amountUsd: 5, per: "day" } })[0]).toStartWith(
      "when.kind: scope \"agent\" cannot watch a account",
    );
  });

  test("rejects an unknown action kind, a missing required parameter and an audience outside the scope", () => {
    expect(
      errorsOf({ ...SPEND_DOCUMENT, when: { kind: "agent_spend_exceeds", per: "day" }, then: [{ kind: "notify", audience: "owner" }, { kind: "delete_agent" }] }),
    ).toEqual([
      "then[0].audience: invalid value \"owner\" (valid: agent_owner, maintainers)",
      "then[1].kind: unknown kind \"delete_agent\" for entity \"agent\" (valid: check_name, switch_status, pause_agent, notify)",
      "when.amountUsd: required",
    ]);
  });

  test("rejects unknown top-level fields, an empty then list and a long name", () => {
    expect(errorsOf({ ...SPEND_DOCUMENT, name: "x".repeat(81), extra: 1, then: [] })).toEqual([
      "extra: unknown field (valid: name, scope, entity, when, appliesTo, then)",
      "name: longer than 80 characters",
      "then: at least one node required (valid: check_name, switch_status, pause_agent, notify)",
    ]);
  });

  test("rejects a request-only action under a sweep trigger", () => {
    const doc = { name: "n", scope: "account", when: { kind: "member_spend_exceeds", amountUsd: 5, per: "day" }, then: [{ kind: "refuse" }] };
    expect(errorsOf(doc)).toEqual(["then[0].kind: \"refuse\" cannot run under this trigger"]);
  });

  test("walks a check's branches", () => {
    const doc = { ...SPEND_DOCUMENT, then: [{ kind: "check_name", matches: "prod-*", then: [{ kind: "pause_agent", bogus: 1 }] }] };
    expect(errorsOf(doc)).toEqual([
      "then[0].then[0].bogus: unknown parameter on \"pause_agent\" (valid: kind, reason)",
    ]);
  });
});

describe("writePolicy", () => {
  test("replies with an explanation and the document in an astropods-policy block", () => {
    expect(writePolicy(parseTask(taskText()))).toBe(
      [
        'Drafted the agent-scope automation policy "Cap support-bot daily spend". It runs when the agent spends over $12 per day, then steps through: notify agent_owner, then pause the agent. A person with automation:create approves it before Astropods creates the policy.',
        "",
        "```astropods-policy",
        JSON.stringify(SPEND_DOCUMENT, null, 2),
        "```",
      ].join("\n"),
    );
  });

  test("says the name was filled in when the finding gave none", () => {
    const { name: _, ...rest } = SPEND_DOCUMENT;
    const text = writePolicy(parseTask(taskText({ document: rest })));
    expect(text).toContain("The finding gave no name, so the policy is named after its trigger.");
    expect(text).toContain('"name": "The agent spends over $12 per day"');
  });

  test("fails with the validation errors for an invalid document", () => {
    expect(() => writePolicy(parseTask(taskText({ document: { ...SPEND_DOCUMENT, scope: "galaxy" } })))).toThrow(
      'The policy document is invalid: scope: must be "account" or "agent".',
    );
  });

  test("fails when the payload has no document", () => {
    expect(() => writePolicy(parseTask(taskText({ policy: {} })))).toThrow("Bad payload: the payload has no document field.");
  });
});

describe("adapter", () => {
  function run(text: string) {
    const seen = { chunks: [] as string[], errors: [] as string[], finishes: 0 };
    const hooks = {
      onChunk: (t: string) => seen.chunks.push(t),
      onError: (e: Error) => seen.errors.push(e.message),
      onFinish: () => {
        seen.finishes++;
      },
    } as unknown as StreamHooks;
    const adapter = createAdapter("policy-maker", "d", async (p) => writePolicy(parseTask(p)));
    return adapter.stream(text, hooks, { conversationId: "mesh-1", userId: "u" } as StreamOptions).then(() => seen);
  }

  test("finishes with the reply so the room task completes with it", async () => {
    const seen = await run(taskText());
    expect(seen.errors).toEqual([]);
    expect(seen.finishes).toBe(1);
    expect(seen.chunks[0]).toContain("```astropods-policy\n{");
  });

  test("reports an invalid document through onError without finishing", async () => {
    const seen = await run(taskText({ document: {} }));
    expect(seen.finishes).toBe(0);
    expect(seen.errors[0]).toStartWith("The policy document is invalid:");
  });
});
