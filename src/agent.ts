import type { AgentAdapter, StreamHooks, StreamOptions } from "@astropods/adapter-core";
export type Handler = (prompt: string) => Promise<string>;

export function createAdapter(name: string, description: string, handle: Handler): AgentAdapter {
  return {
    name,
    async stream(prompt: string, hooks: StreamHooks, _options: StreamOptions) {
      try {
        hooks.onChunk(await handle(prompt));
        hooks.onFinish();
      } catch (err) {
        hooks.onError(err instanceof Error ? err : new Error(String(err)));
      }
    },
    getConfig() {
      return { systemPrompt: description, tools: [] };
    },
  };
}
