export const SPEND_DOCUMENT = {
  name: "Cap support-bot daily spend",
  scope: "agent",
  entity: "agent",
  when: { kind: "agent_spend_exceeds", amountUsd: 12, per: "day" },
  then: [{ kind: "notify", audience: "agent_owner" }, { kind: "pause_agent" }],
};

export function taskText(payload: unknown = { document: SPEND_DOCUMENT }): string {
  return [
    "Cap the agent's daily spend",
    "",
    "- **Reported by:** sentinel",
    "- **Fingerprint:** `security:runaway_spend:agent_spend_exceeds`",
    "",
    "### Why",
    "",
    "Runaway runs have no step limit.",
    "",
    "### Traces",
    "",
    "- [trace-a](https://app.astropods.ai/accounts/acme/agents/dep-1/quality/traces?trace=trace-a)",
    "",
    "### Prompt",
    "",
    "Review the drafted automation policy in this finding's payload.",
    "",
    "### Payload",
    "",
    "```json",
    JSON.stringify(payload, null, 2),
    "```",
  ].join("\n");
}
