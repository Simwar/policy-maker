export interface TraceLink {
  id: string;
  url?: string;
}

export interface Task {
  title: string;
  description: string;
  fields: Record<string, string>;
  sections: Record<string, string>;
  reportedBy?: string;
  fingerprint?: string;
  why?: string;
  prompt?: string;
  traces: TraceLink[];
  payload: PayloadResult;
}

export type PayloadResult =
  | { status: "missing" }
  | { status: "truncated" }
  | { status: "invalid"; error: string }
  | { status: "ok"; value: unknown };

const APPENDED_SECTIONS = ["\n\n## Earlier in this chain\n", "\n\n## Updates\n\n"];
const FIELD_LINE = /^- \*\*(.+?):\*\* (.*)$/;
const TRACE_LINE = /^- (?:\[(.+?)\]\((.+)\)|(.+))$/;

export function parseTask(text: string): Task {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  const split = normalized.indexOf("\n\n");
  const title = (split < 0 ? normalized : normalized.slice(0, split)).trim();
  let description = split < 0 ? "" : normalized.slice(split + 2);
  for (const marker of APPENDED_SECTIONS) {
    const at = description.indexOf(marker);
    if (at >= 0) description = description.slice(0, at);
  }
  description = description.trim();

  const fields: Record<string, string> = {};
  const sections: Record<string, string> = {};
  const blocks = description.split(/\n\n(?=### )/);
  for (const block of blocks) {
    if (block.startsWith("### ")) {
      const newline = block.indexOf("\n");
      const heading = (newline < 0 ? block.slice(4) : block.slice(4, newline)).trim();
      const body = newline < 0 ? "" : block.slice(newline + 1).trim();
      if (!(heading in sections)) sections[heading] = body;
      continue;
    }
    for (const line of block.split("\n")) {
      const m = FIELD_LINE.exec(line);
      if (m && !(m[1] in fields)) fields[m[1]] = m[2].trim();
    }
  }

  return {
    title,
    description,
    fields,
    sections,
    reportedBy: fields["Reported by"],
    fingerprint: fields.Fingerprint?.replace(/^`(.*)`$/, "$1"),
    why: sections.Why,
    prompt: sections.Prompt,
    traces: parseTraces(sections.Traces),
    payload: parsePayload(sections.Payload),
  };
}

function parseTraces(body: string | undefined): TraceLink[] {
  if (!body) return [];
  const out: TraceLink[] = [];
  for (const line of body.split("\n")) {
    const m = TRACE_LINE.exec(line.trim());
    if (!m) continue;
    out.push(m[1] !== undefined ? { id: m[1], url: m[2] } : { id: m[3].trim() });
  }
  return out;
}

function parsePayload(body: string | undefined): PayloadResult {
  if (body === undefined) return { status: "missing" };
  const open = body.match(/^```(?:json)?\n/);
  if (!open) return { status: "invalid", error: "the Payload section has no fenced json block" };
  const rest = body.slice(open[0].length);
  const close = rest.lastIndexOf("\n```");
  if (close < 0) return { status: "truncated" };
  try {
    return { status: "ok", value: JSON.parse(rest.slice(0, close)) };
  } catch (err) {
    return { status: "invalid", error: `the payload is not valid JSON (${(err as Error).message})` };
  }
}
