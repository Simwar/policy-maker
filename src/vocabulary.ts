// Mirrors registry V1 in astro-server's internal/automation/registry.go.

export type Entity = "agent" | "account" | "member";
export type Scope = "account" | "agent";
type Category = "trigger" | "check" | "switch" | "action";
type Activation = "" | "event" | "request";

export interface Param {
  name: string;
  type: "string" | "number" | "integer" | "enum";
  required?: boolean;
  values?: string[];
  valuesByScope?: Partial<Record<Scope, string[]>>;
  min?: number;
  max?: number;
  minLen?: number;
  maxLen?: number;
}

export interface Kind {
  name: string;
  category: Category;
  entity: Entity;
  summary: string;
  params: Param[];
  compare?: Param;
  activation?: Activation;
}

export const MAX_NAME_LEN = 80;
export const MAX_NODES = 100;
export const MAX_CASES = 10;

export const PAIRS: Array<[Scope, Entity]> = [
  ["account", "agent"],
  ["account", "account"],
  ["account", "member"],
  ["agent", "agent"],
];

const periods = ["billing_period", "calendar_month", "day", "custom"];
const spendParams = (): Param[] => [
  { name: "amountUsd", type: "number", required: true, min: 0 },
  { name: "per", type: "enum", required: true, values: periods },
  { name: "perDays", type: "integer", min: 1, max: 365 },
];
const reason: Param = { name: "reason", type: "string", maxLen: 280 };
const headline: Param = { name: "headline", type: "string", maxLen: 120 };
const message: Param = { name: "message", type: "string", maxLen: 280 };

export const KINDS: Kind[] = [
  { name: "agent_spend_exceeds", category: "trigger", entity: "agent", summary: "the agent spends over ${amountUsd} per {per}", params: spendParams() },
  {
    name: "agent_traffic_below", category: "trigger", entity: "agent",
    summary: "the agent serves {requests} requests or fewer in {days} days",
    params: [
      { name: "requests", type: "integer", required: true, min: 0 },
      { name: "days", type: "integer", required: true, min: 1, max: 365 },
    ],
  },
  {
    name: "agent_deploy_status", category: "trigger", entity: "agent", activation: "event",
    summary: "the agent's deployment is {status}",
    params: [{ name: "status", type: "enum", required: true, values: ["failed", "active", "stopped", "suspended"] }],
  },
  { name: "account_spend_exceeds", category: "trigger", entity: "account", summary: "the account spends over ${amountUsd} per {per}", params: spendParams() },
  {
    name: "member_uses_personal_account", category: "trigger", entity: "member", activation: "request",
    summary: "a member deploys or pushes to a personal account", params: [],
  },
  { name: "member_spend_exceeds", category: "trigger", entity: "member", summary: "a member spends over ${amountUsd} per {per}", params: spendParams() },
  {
    name: "check_name", category: "check", entity: "agent", summary: "check the agent name matches {matches}", params: [],
    compare: { name: "matches", type: "string", required: true, minLen: 1, maxLen: 64 },
  },
  {
    name: "check_member", category: "check", entity: "member", summary: "check the member is {equals}", params: [],
    compare: { name: "equals", type: "string", required: true, minLen: 1, maxLen: 39 },
  },
  {
    name: "switch_status", category: "switch", entity: "agent", summary: "branch on the agent status", params: [],
    compare: { name: "equals", type: "enum", required: true, values: ["running", "paused", "error"] },
  },
  { name: "pause_agent", category: "action", entity: "agent", summary: "pause the agent", params: [reason] },
  { name: "pause_all_agents", category: "action", entity: "account", summary: "pause every running agent", params: [reason] },
  {
    name: "notify", category: "action", entity: "agent", summary: "notify {audience}",
    params: [
      {
        name: "audience", type: "enum", required: true, values: ["owner", "owners_and_admins", "maintainers"],
        valuesByScope: { agent: ["agent_owner", "maintainers"] },
      },
      headline,
      message,
    ],
  },
  {
    name: "notify", category: "action", entity: "account", summary: "notify {audience}",
    params: [{ name: "audience", type: "enum", required: true, values: ["owner", "owners_and_admins"] }, headline, message],
  },
  { name: "refuse", category: "action", entity: "member", activation: "request", summary: "refuse the action", params: [reason] },
  {
    name: "notify", category: "action", entity: "member", summary: "notify {audience}",
    params: [{ name: "audience", type: "enum", required: true, values: ["owners_and_admins", "member"] }, headline, message],
  },
];

export function lookup(entity: Entity, name: string): Kind | undefined {
  return KINDS.find((k) => k.entity === entity && k.name === name);
}

export function triggerEntity(name: string): Entity | undefined {
  return KINDS.find((k) => k.category === "trigger" && k.name === name)?.entity;
}

export function triggersInScope(scope: Scope): string[] {
  const entities = PAIRS.filter(([s]) => s === scope).map(([, e]) => e);
  return KINDS.filter((k) => k.category === "trigger" && entities.includes(k.entity)).map((k) => k.name);
}

export function nodeKinds(entity: Entity): string[] {
  return KINDS.filter((k) => k.entity === entity && k.category !== "trigger").map((k) => k.name);
}

export function valuesIn(p: Param, scope: Scope): string[] | undefined {
  return p.valuesByScope?.[scope] ?? p.values;
}
