import { checkPolicy, formatErrors, reply } from "./policy.ts";
import type { Task } from "./task.ts";

export class TaskError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TaskError";
  }
}

export function writePolicy(task: Task): string {
  switch (task.payload.status) {
    case "missing":
      throw new TaskError("Bad payload: the task has no Payload section, so there is no policy to draft.");
    case "truncated":
      throw new TaskError("Bad payload: the task description was cut off inside the Payload section.");
    case "invalid":
      throw new TaskError(`Bad payload: ${task.payload.error}.`);
  }
  const value = task.payload.value;
  const document =
    value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>).document : undefined;
  if (document === undefined) throw new TaskError("Bad payload: the payload has no document field.");
  const result = checkPolicy(document);
  if (!result.ok) throw new TaskError(`The policy document is invalid: ${formatErrors(result.errors)}.`);
  const named = typeof (document as Record<string, unknown>).name === "string" &&
    ((document as Record<string, unknown>).name as string).trim() !== "";
  return reply(result.document, !named);
}
