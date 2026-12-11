import { serve } from "@astropods/adapter-core";
import { createAdapter } from "./agent.ts";
import { parseTask } from "./task.ts";
import { writePolicy } from "./writer.ts";

const DESCRIPTION =
  "Takes policy.write room tasks, validates the finding's automation document, and returns it for approval in an astropods-policy block.";

serve(createAdapter("policy-maker", DESCRIPTION, async (prompt) => writePolicy(parseTask(prompt))));
