# forge-server

Node/TypeScript orchestrator for Forge. Three jobs: relay spec-phase chat, run the `/generate` codegen pipeline, and mediate `forge.http` via `/proxy`. Provider-blind — the coding agent and the LLM sit behind swappable seams.

See [../ARCHITECTURE.md](../ARCHITECTURE.md) for the module map and [../PROJECT.md](../PROJECT.md) for the rules.

## Requirements

- Node.js ≥ 18 (uses the global `fetch`).
- The Claude Code CLI on PATH for real generation (MVP codegen engine). Without it, `/generate` returns a codegen error but the server still runs.

## Setup

```bash
cd server
npm install
cp .env.example .env          # then edit: set DEVICE_SECRET at least
cp bindings.example.json bindings.json   # optional: configure forge.http endpoints
npm run dev                   # tsx watch; or: npm run build && npm start
```

## Layout (one module = one seam)

```
src/
├── index.ts              composition root — wires the object graph, starts the server
├── config.ts            env → typed Config
├── types.ts             shared domain types (Spec, Manifest, Issue, ValidationResult)
├── api/                 Express app, device-secret auth, routes (chat/generate/proxy)
├── chat/                ChatProvider seam + placeholder impl
├── codegen/             CodegenEngine seam + ClaudeCodeEngine (shells `claude -p`)
├── validation/          Validator seam, pipeline, SchemaSet (ajv), and validator plugs
├── orchestrator/        GenerateOrchestrator — the generate→validate→repair workflow
├── proxy/               EndpointRegistry + ProxyService for forge.http
└── workspace/           WorkspaceManager + ArtifactBundle (throwaway job dirs)
```

## Endpoints

All except `/health` require the `x-forge-device-secret` header.

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/health` | — | `{ ok: true }` |
| POST | `/chat` | `{ messages: ChatMessage[] }` | `{ reply }` |
| POST | `/generate` | `{ spec: Spec }` | `{ ok, bundle }` or `422 { ok:false, errors, failedAt }` |
| POST | `/proxy` | `{ binding, request }` | `HttpResponse` (`{ ok, status, body, errors }`) |

## The generation pipeline

`/generate` runs a bounded **generate → validate → repair** loop (`MAX_REPAIR_ATTEMPTS`). Each job gets a fresh workspace seeded with the contract; the agent writes the artifact; a fail-fast validator pipeline (cheap → expensive) judges it; failures feed back into the next attempt. Validators, in order:

1. `structure` — required files exist
2. `size` — Type A ≤ 256 KB
3. `manifest` — schema-valid and consistent with the spec + host bridge version
4. `forbidden-api` — no direct network / dynamic code in Type A
5. `remote-resource` — no remote URLs or inline handlers in Type A
6. `typeb-config` — Type B `config.json` matches its outlet schema
7. `headless-run` — loads the artifact in headless Chromium (Playwright) with a mock `forge` bridge; fails on any uncaught error or a blank render

Requires Chromium: `npx playwright install chromium` (once). Verify the validator with `npx tsx scripts/check-headless.ts`.

## Known stubs / build-time TODOs

- **`HeadlessRunValidator`** loads and runs the artifact but does **not yet execute** the agent-written `smoke.test.js` assertions — it only proves the artifact loads and runs without error. Wiring the smoke harness (see `contract/examples/.../smoke.test.js`) is the next increment.
- **CLI sandboxing** — codegen runs `claude` with `--permission-mode bypassPermissions` and Read/Write/Edit tools in the job workspace. Confirm at deploy time the workspace is OS-sandboxed (no access to server files/keys/wider network). The flags are config-driven (`CODEGEN_ARGS`).
- **`ClaudeCliChatProvider`** — `/chat` is backed by the same CLI in print mode with tools disabled (`--tools ""`); the transcript is re-sent on stdin each turn and the reply parsed from the JSON `result` field. `PlaceholderChatProvider` remains as an offline fallback.
- **`ForbiddenApiValidator` / `RemoteResourceValidator`** are regex heuristics; harden with a real JS/HTML parser so strings/comments don't false-positive and obfuscation can't slip through.
