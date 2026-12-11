import {
  MAX_CASES,
  MAX_NAME_LEN,
  MAX_NODES,
  PAIRS,
  lookup,
  nodeKinds,
  triggerEntity,
  triggersInScope,
  valuesIn,
  type Entity,
  type Kind,
  type Param,
  type Scope,
} from "./vocabulary.ts";

export interface PolicyError {
  path: string;
  problem: string;
}

export type PolicyDocument = Record<string, unknown> & {
  name: string;
  scope: Scope;
  entity: Entity;
  when: Record<string, unknown>;
  then: Array<Record<string, unknown>>;
};

export type CheckResult = { ok: true; document: PolicyDocument } | { ok: false; errors: PolicyError[] };

const TOP_LEVEL = ["name", "scope", "entity", "when", "appliesTo", "then"];

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const oneOf = (values: string[]) => ` (valid: ${values.join(", ")})`;

export function checkPolicy(input: unknown): CheckResult {
  if (!isObject(input)) return { ok: false, errors: [{ path: "", problem: "the document must be a JSON object" }] };
  const errors: PolicyError[] = [];
  const doc: Record<string, unknown> = { ...input };

  for (const key of Object.keys(doc)) {
    if (!TOP_LEVEL.includes(key)) errors.push({ path: key, problem: `unknown field${oneOf(TOP_LEVEL)}` });
  }

  const scope = doc.scope as Scope;
  if (scope !== "account" && scope !== "agent") {
    errors.push({ path: "scope", problem: `must be "account" or "agent"` });
    return { ok: false, errors };
  }

  const when = doc.when;
  const triggerName = isObject(when) && typeof when.kind === "string" ? when.kind : undefined;
  if (!isObject(when)) {
    errors.push({ path: "when", problem: `required${oneOf(triggersInScope(scope))}` });
    return { ok: false, errors };
  }
  const entity = triggerName ? triggerEntity(triggerName) : undefined;
  if (!triggerName || !entity) {
    errors.push({
      path: "when.kind",
      problem: `${triggerName ? `unknown trigger "${triggerName}"` : "required"}${oneOf(triggersInScope(scope))}`,
    });
    return { ok: false, errors };
  }
  if (!PAIRS.some(([s, e]) => s === scope && e === entity)) {
    errors.push({ path: "when.kind", problem: `scope "${scope}" cannot watch a ${entity}${oneOf(triggersInScope(scope))}` });
    return { ok: false, errors };
  }
  if (doc.entity === undefined) doc.entity = entity;
  else if (doc.entity !== entity) errors.push({ path: "entity", problem: `must be "${entity}", the entity ${triggerName} watches` });

  const trigger = lookup(entity, triggerName)!;
  const walker = new Walker(entity, scope, trigger.activation ?? "", errors);
  walker.count++;
  walker.params("when", when, trigger);
  walker.nodes("then", doc.then, 0);
  if (walker.count > MAX_NODES) errors.push({ path: "then", problem: `${walker.count} nodes, at most ${MAX_NODES} allowed` });

  if (typeof doc.name !== "string" || doc.name.trim() === "") {
    doc.name = defaultName(trigger, when);
  } else if ([...doc.name].length > MAX_NAME_LEN) {
    errors.push({ path: "name", problem: `longer than ${MAX_NAME_LEN} characters` });
  }

  if (errors.length > 0) return { ok: false, errors: errors.sort((a, b) => a.path.localeCompare(b.path)) };
  return { ok: true, document: orderKeys(doc) as PolicyDocument };
}

class Walker {
  count = 0;
  constructor(
    private readonly entity: Entity,
    private readonly scope: Scope,
    private readonly activation: string,
    private readonly errors: PolicyError[],
  ) {}

  nodes(path: string, list: unknown, depth: number): void {
    if (!Array.isArray(list) || list.length === 0) {
      this.errors.push({ path, problem: `at least one node required${oneOf(nodeKinds(this.entity))}` });
      return;
    }
    list.forEach((n, i) => {
      const p = `${path}[${i}]`;
      if (!isObject(n)) {
        this.errors.push({ path: p, problem: "must be an object" });
        return;
      }
      const kind = this.node(p, n, depth);
      if (kind && kind.category !== "action" && i < list.length - 1) {
        this.errors.push({ path: p, problem: "a check or switch must be the last node in its list" });
      }
    });
  }

  private node(path: string, n: Record<string, unknown>, depth: number): Kind | undefined {
    this.count++;
    const name = typeof n.kind === "string" ? n.kind : undefined;
    const k = name ? lookup(this.entity, name) : undefined;
    if (!k || k.category === "trigger") {
      this.errors.push({
        path: `${path}.kind`,
        problem: `${name ? `unknown kind "${name}" for entity "${this.entity}"` : "required"}${oneOf(nodeKinds(this.entity))}`,
      });
      return undefined;
    }
    const act = k.activation ?? "";
    if (k.category === "action" && act !== this.activation && (act === "request" || this.activation === "request")) {
      this.errors.push({ path: `${path}.kind`, problem: `"${k.name}" cannot run under this trigger` });
      return k;
    }
    this.params(path, n, k);
    if (k.category === "check") {
      this.value(`${path}.${k.compare!.name}`, n[k.compare!.name], k.compare!, true);
      this.branch(path, n, depth, true);
    } else if (k.category === "switch") {
      this.cases(path, n, k, depth);
      this.branch(path, n, depth, false);
    }
    return k;
  }

  private branch(path: string, n: Record<string, unknown>, depth: number, needsThen: boolean): void {
    if ("then" in n) this.nodes(`${path}.then`, n.then, depth + 1);
    else if (needsThen) this.errors.push({ path: `${path}.then`, problem: "required" });
    if ("otherwise" in n) this.nodes(`${path}.otherwise`, n.otherwise, depth + 1);
  }

  private cases(path: string, n: Record<string, unknown>, k: Kind, depth: number): void {
    const list = n.cases;
    if (!Array.isArray(list) || list.length === 0) {
      this.errors.push({ path: `${path}.cases`, problem: "at least one case required" });
      return;
    }
    if (list.length > MAX_CASES) this.errors.push({ path: `${path}.cases`, problem: `at most ${MAX_CASES} cases allowed` });
    list.forEach((c, i) => {
      const cp = `${path}.cases[${i}]`;
      if (!isObject(c)) {
        this.errors.push({ path: cp, problem: "must be an object" });
        return;
      }
      this.value(`${cp}.${k.compare!.name}`, c[k.compare!.name], k.compare!, true);
      this.nodes(`${cp}.then`, c.then, depth + 1);
    });
  }

  params(path: string, n: Record<string, unknown>, k: Kind): void {
    const allowed = new Set(["kind", ...k.params.map((p) => p.name)]);
    if (k.category === "check") ["then", "otherwise", k.compare!.name].forEach((a) => allowed.add(a));
    if (k.category === "switch") ["cases", "otherwise"].forEach((a) => allowed.add(a));
    for (const key of Object.keys(n)) {
      if (!allowed.has(key)) this.errors.push({ path: `${path}.${key}`, problem: `unknown parameter on "${k.name}"${oneOf([...allowed].sort())}` });
    }
    for (const p of k.params) this.value(`${path}.${p.name}`, n[p.name], p, !!p.required);
  }

  private value(path: string, v: unknown, p: Param, required: boolean): void {
    if (v === undefined) {
      if (required) this.errors.push({ path, problem: "required" });
      return;
    }
    if (p.type === "enum") {
      const values = valuesIn(p, this.scope) ?? [];
      if (typeof v !== "string" || !values.includes(v)) this.errors.push({ path, problem: `invalid value ${JSON.stringify(v)}${oneOf(values)}` });
    } else if (p.type === "number" || p.type === "integer") {
      if (typeof v !== "number" || !Number.isFinite(v)) return void this.errors.push({ path, problem: "must be a number" });
      if (p.type === "integer" && !Number.isInteger(v)) return void this.errors.push({ path, problem: "must be a whole number" });
      if (p.min !== undefined && v < p.min) this.errors.push({ path, problem: `must be at least ${p.min}` });
      if (p.max !== undefined && v > p.max) this.errors.push({ path, problem: `must be at most ${p.max}` });
    } else {
      if (typeof v !== "string") return void this.errors.push({ path, problem: "must be a string" });
      const n = [...v].length;
      if ((p.minLen && n < p.minLen) || (p.maxLen && n > p.maxLen)) {
        this.errors.push({ path, problem: `length ${n} outside ${p.minLen ?? 0} to ${p.maxLen}` });
      }
    }
  }
}

export function describeNode(k: Kind, n: Record<string, unknown>): string {
  return k.summary.replace(/\{(\w+)\}/g, (_, name: string) => (n[name] === undefined ? name : String(n[name])));
}

function defaultName(trigger: Kind, when: Record<string, unknown>): string {
  const text = describeNode(trigger, when);
  const name = text.charAt(0).toUpperCase() + text.slice(1);
  return [...name].length <= MAX_NAME_LEN ? name : `${[...name].slice(0, MAX_NAME_LEN - 1).join("").trimEnd()}…`;
}

function orderKeys(doc: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of TOP_LEVEL) if (doc[key] !== undefined) out[key] = doc[key];
  return out;
}

function steps(entity: Entity, list: Array<Record<string, unknown>>): string[] {
  const out: string[] = [];
  for (const n of list) {
    const k = lookup(entity, n.kind as string);
    if (k) out.push(describeNode(k, n));
  }
  return out;
}

export function explain(doc: PolicyDocument, nameFilled: boolean): string {
  const trigger = lookup(doc.entity, doc.when.kind as string)!;
  const actions = steps(doc.entity, doc.then);
  const parts = [
    `Drafted the ${doc.scope}-scope automation policy "${doc.name}". It runs when ${describeNode(trigger, doc.when)}, then steps through: ${actions.join(", then ")}.`,
  ];
  if (nameFilled) parts.push("The finding gave no name, so the policy is named after its trigger.");
  parts.push("A person with automation:create approves it before Astropods creates the policy.");
  return parts.join(" ");
}

export const FENCE_INFO = "astropods-policy";

export function reply(doc: PolicyDocument, nameFilled: boolean): string {
  return `${explain(doc, nameFilled)}\n\n\`\`\`${FENCE_INFO}\n${JSON.stringify(doc, null, 2)}\n\`\`\``;
}

export function formatErrors(errors: PolicyError[]): string {
  return errors.map((e) => `${e.path || "(document)"}: ${e.problem}`).join("; ");
}
