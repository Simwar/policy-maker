# policy-maker

An Astropods writer agent for the `policy.write` job. A room routes a sentinel
`policy` finding to it. It checks the finding's automation document and returns
it for approval. It uses no model and never calls the automations API.

## How it works

1. The messaging sidecar's mesh adapter hands each room task to the agent as a
   conversation message: the task title, a blank line, then the description.
   `@astropods/adapter-core` (`serve()`) receives it over gRPC.
2. The agent reads the `Payload` section's json block, `{ "document": { ... } }`.
3. It validates the document against a minimal mirror of astro-server's
   automation registry V1 (`src/vocabulary.ts`, from
   `apps/astro-server/internal/automation/registry.go`): top-level fields,
   scope and entity pairs, trigger and node kinds, parameters, and branches.
4. It fills a missing `name` from the trigger summary, and a missing `entity`
   from the trigger.
5. Its reply becomes the task result. astro-server reads the
   `astropods-policy` block, opens an approval, and creates the policy when a
   person with `automation:create` approves it.

Reply on success:

````text
Drafted the agent-scope automation policy "<name>". It runs when <trigger summary>, then steps through: <step>, then <step>. A person with automation:create approves it before Astropods creates the policy.

```astropods-policy
{ ...the document, 2-space indented JSON... }
```
````

When the name was filled in, the explanation adds `The finding gave no name,
so the policy is named after its trigger.`

On failure the agent reports an error, such as `The policy document is
invalid: when.kind: unknown trigger "x" (valid: ...).` or `Bad payload: ...`.
The room retries the task once, then blocks it with that reason.

## Deploy

1. Push the blueprint: `ast push`.
2. Deploy it with the **Agent mesh** interface (`mesh` in the deployment's
   interfaces). Without it the agent never receives room tasks. It takes no
   inputs.
3. Join the agent to the room that watches the agent, so the room routes
   `policy.write` tasks to it.

## Develop

```sh
bun install
bun test
bun run typecheck
docker build -t registry.localhost/<account>/policy-maker:dev .
```

Keep `src/vocabulary.ts` in step with astro-server's registry when it changes;
the server validates the document again on approval.
