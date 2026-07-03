# Forge — Architecture

Companion to [PRD.md](PRD.md). Reflects decisions made after the PRD was written:

- **Both Android and iOS**, MVP first (PRD was iOS-only)
- **Shell framework: Flutter** (one Dart shell for both platforms; single validation layer). Native outlets are still per-platform native code (Kotlin / Swift) exposed via platform channels / Pigeon — no framework generates those.
- **Codegen engine: Claude Code CLI** (headless) for MVP, invoked as a subprocess by the Node orchestrator. This replaces OpenCode as the engine while keeping the same workspace + validator design.
- **Provider-agnostic at the swap seam**: the orchestrator shells out to a *configured coding-agent command* (MVP = `claude`). Agnosticism lives at that subprocess boundary, not inside it. No server logic parses Claude-specific output beyond the CLI's generic `--output-format json`. Nothing above the seam is hardened around Anthropic.

## System Overview

```
┌────────────────────────── PHONE (Android / iOS) ──────────────────────────┐
│                                                                            │
│  HOST APP SHELL (Flutter — shared Dart; platform channels per outlet)      │
│  ┌──────────┐  ┌──────────┐  ┌──────────────────────────────────┐         │
│  │ Chat UI  │  │ Gallery  │  │ Mini-app Runtime                 │         │
│  │ (spec    │  │ (bundles │  │ WebView, sandboxed, no direct net│         │
│  │  phase)  │  │  on disk)│  │ runs artifact.html               │         │
│  └────┬─────┘  └────┬─────┘  └───────────────┬──────────────────┘         │
│       │             │             forge.* JS bridge calls                 │
│       │             │        ┌────────────────▼──────────────────┐        │
│       │             │        │ BRIDGE + VALIDATION LAYER (trusted)│        │
│       │             │        │ schema-checks every call; verdict │        │
│       │             │        │ style; dryRun before commit       │        │
│       │             │        └───────┬───────────────────────────┘        │
│       │             │        ┌───────▼───────────────────────────┐        │
│       │             │        │ NATIVE OUTLETS (per platform)     │        │
│       │             │        │ notifications, KV store, camera…  │        │
│       │             │        │ Android: CallScreeningService     │        │
│       │             │        │ iOS: CallDirectory ext + AppGroup │        │
│       │             │        └───────────────────────────────────┘        │
│       │             │        CAPABILITY MANIFEST (what this build has)    │
└───────┼─────────────┼──────────────────────────────────────────────────── ┘
        │ HTTPS + device shared secret
        ▼
┌────────────────────────── SERVER (owner's OCI VM) ─────────────────────────┐
│  Nginx → ORCHESTRATOR (Node, provider-blind)                               │
│  ├─ POST /chat      → relays chat to LLM (via provider config)             │
│  ├─ POST /proxy     → forge.http mediator: resolves named binding,         │
│  │                    injects key server-side, allowlist+rate-limit, fwd   │
│  ├─ POST /generate  → job pipeline:                                        │
│  │    1. fresh workspace ← contract template + spec.json                   │
│  │    2. coding-agent CLI headless subprocess (MVP: `claude -p`)           │
│  │    3. validators (deterministic): lint / CSP / size / ajv /             │
│  │       headless Chromium + mock bridge + smoke tests                     │
│  │    4. fail → retry with errors (max N) │ pass → sealed bundle           │
│  └─ LLM keys / auth live only in server env, never in responses            │
└─────────────────────────────────────────────────────────────────────────── ┘

┌───────────── CONTRACT PACKAGE (versioned, single source of truth) ─────────┐
│  bridge.d.ts · AGENTS.md rules · JSON schemas (spec, TypeB, manifest)      │
│  · golden examples                                                         │
│  consumed by: app bridge impls ─ server validators ─ codegen workspace     │
└─────────────────────────────────────────────────────────────────────────── ┘
```

## Components

### Host app shell (Flutter — shared Dart shell, platform channels per outlet)

- **Chat UI** — drives requirement → mini-PRD → spec conversation via server `/chat`
- **Gallery** — locally stored sealed bundles; launch, version, delete. Offline after generation
- **Mini-app runtime** — sandboxed WebView (WKWebView / Android WebView), no network, loads `artifact.html`
- **Bridge + validation layer** (trusted) — the only path from generated JS to native. Verdict-style (`validate → {ok, errors}`), idempotent commits (full overwrite), bounded sizes, per-app namespace, dryRun before any commit
- **Native outlets** — fixed, compiled-in capabilities, each behind a Flutter platform channel (Kotlin on Android, Swift on iOS). Adding one = native code + app rebuild
- **Capability manifest** — machine-readable list of outlets + limits present in this build; spec capability check runs against it

### Server (owner's OCI VM, Nginx + Node orchestrator)

Provider-blind. Endpoints:

- `POST /chat` — multi-turn spec-phase conversation, relayed to configured LLM
- `POST /proxy` — `forge.http` mediator (runtime, not just create-time): a networked mini-app's bridge call arrives here naming a binding; the server resolves it to a real host via `endpoint-binding` config, injects the API key server-side, enforces allowlist + rate limit, forwards, and returns JSON. Keys never reach the device. This puts the server in the hot path for any app with network bindings.
- `POST /generate` — job pipeline:
  1. Fresh throwaway workspace per job: contract template (`AGENTS.md` / `CLAUDE.md`, `bridge.d.ts`, schemas, examples) + `spec.json`
  2. Run the coding-agent CLI headless in the workspace (MVP: `claude -p "<prompt>" --output-format json`, cwd = workspace, tools restricted, sandboxed); it produces `artifact.html`, `manifest.json`, smoke tests
  3. Deterministic validators (no LLM): forbidden-API lint (fetch/eval/WebSocket/import), CSP/size checks, ajv schema validation, headless Chromium run with mock bridge + smoke tests
  4. Fail → re-run the agent with validator errors (bounded retries) · Pass → sealed bundle to app

LLM API keys / auth live only in the server environment. Auth: per-device shared secret on every request. The orchestrator invokes a *configured* coding-agent command — swapping engines is a config change, not a rewrite.

### Contract package (versioned, single source of truth)

```
contract/
├── bridge.d.ts        # exact forge.* JS API signatures
├── AGENTS.md          # artifact rules: single-file HTML, no direct network/eval,
│                      #   forge.http for APIs, size caps, namespacing, error model
│                      #   (dropped into the workspace as CLAUDE.md for the CLI)
├── schemas/           # JSON Schemas: spec, manifest, Type B config, endpoint-binding
└── examples/          # golden artifacts (few-shot for the agent)
```

Consumed by three parties: app bridge implementations, server validators, codegen workspace. Artifact manifests declare `bridgeApiVersion`; host refuses artifacts newer than it implements. New outlet ⇒ new contract version ⇒ app rebuild.

## Key Data Flows

1. **Create:** chat → mini-PRD → spec (declares required outlets) → capability check against device manifest (missing outlet ⇒ "request from admin", never a broken artifact) → `/generate` → bundle `{artifact.html, manifest.json, smokeTests}` → on-device dryRun → gallery
2. **Run (offline app):** gallery → WebView loads artifact → bridge calls validated → outlets. No network needed
3. **Run (networked app):** as above, plus `forge.http.call(binding)` → device HTTPS to server `POST /proxy` → server resolves binding, adds key, allowlist-checks, forwards to 3rd-party API → JSON back to the app. WebView never opens a direct socket; server must be reachable
4. **Type B (call blocker):** spec holds *intent* (patterns); server compiles per platform — Android: pattern rules for `CallScreeningService` (receives caller number at call time; real pattern matching); iOS: enumerated sorted number list within Call Directory entry budget. Config → validate → dryRun → explicit user "apply" → commit + reload

## Trust Boundaries

Generated code is untrusted regardless of which model produced it. Three walls:

| Wall | Protects against |
|---|---|
| Server validators | broken/hostile generation reaching the phone at all |
| App bridge validation + dryRun | anything that slipped through touching native state |
| Outlet re-validation (defense in depth) | bugs in the bridge layer itself |
| `/proxy` allowlist + named bindings | a networked artifact reaching any host but the ones the owner configured; API keys never on device |

The model/provider sits *outside* all walls — untrusted by design. Server-side hardening: fresh isolated workspace per generation job (agent never sees server code, keys, or other jobs); workspace network/filesystem restricted where possible.

## Platform Asymmetries

| Concern | Android | iOS |
|---|---|---|
| Call blocking | `CallScreeningService` (API 29+): sees incoming number, per-call pattern logic | Call Directory ext: pre-enumerated sorted numbers only, entry budget, never sees caller |
| Distribution | install APK, done | sideload; free cert = 7-day expiry / paid $99/yr; Mac or cloud Mac CI required to build |
| Dev on this machine (Windows) | full local build/test | requires cloud Mac CI |

Same user intent → different Type B artifact per platform; gallery artifacts tagged with target platform + required capabilities.

## Workflow vs Agent (design stance)

The `/generate` pipeline is a **workflow** (orchestrator controls the steps: generate → validate → repair → return). The coding-agent CLI inside step 2 (Claude Code for MVP) is an **agent** (decides its own steps within the sandboxed workspace). Validators — not the model — judge success.

## Module Boundaries & Seams

Design rule: **high cohesion, low coupling.** Each module is independently ownable, testable, and replaceable. Modules talk *only* through the seams below — never to each other's internals. The `contract/` package is the single shared dependency.

### App side (Flutter / Dart)

| Module | Owns | Seam it depends on |
|---|---|---|
| Chat UI | spec-phase conversation screen | server API contract |
| Gallery | local bundle store; launch / version / delete | manifest schema |
| Runtime | WebView host; injects `forge.*` | `bridge.d.ts` |
| Bridge / validation core | routes `forge.*` → outlets; verdict / dryRun / size caps | Outlet interface + contract schemas |
| Native outlet (× N) | one capability each (notifications, call blocker, storage…) | Outlet interface |

Uniform **Outlet interface** — the bridge core never references a specific outlet. New/replaced outlet = one new class + register; nothing else changes.

```dart
abstract class Outlet {
  String get name;                          // "callBlocker"
  OutletManifest describe();                // limits, version
  ValidationResult validate(Json args);     // pure, no side effects
  ValidationResult dryRun(Json args);       // simulate, no commit
  Future<CommitResult> commit(Json args);   // idempotent, full overwrite
}
```

### Server side (Node)

| Module | Owns | Seam |
|---|---|---|
| API / auth layer | Nginx routes, device secret | API contract |
| Chat service | relays to LLM | ChatProvider interface |
| Generate orchestrator | the workflow loop | CodegenEngine + Validator interfaces |
| Codegen adapter | wraps `claude -p` | CodegenEngine interface |
| Validator pipeline | each check is a plug | Validator interface |
| Workspace manager | throwaway job dirs; injects contract | filesystem only |

```ts
interface CodegenEngine { generate(dir, spec): Promise<{ files, logs }> }        // ClaudeCodeEngine now; OpenCode/other later
interface Validator     { name: string; run(bundle): Promise<{ ok, errors }> }   // lint, csp, size, schema, headless-run
interface ChatProvider  { send(messages): Promise<Reply> }                       // swap LLM without touching orchestrator
```

The orchestrator holds an *ordered list* of `Validator`s and one `CodegenEngine`, both injected by config — reorder / add / swap without editing the workflow.

### Coupling rules

- Only `contract/` is a cross-module dependency; modules never import each other's internals.
- Communicate through interfaces + schema-validated data, not concrete classes.
- Contract is **versioned** — breaking change = version bump, not a silent edit; downstream sees a typed break.
- Every module is testable in isolation against a mock of its seam (mock bridge, mock outlet, mock engine, mock provider).

## Proposed Repo Layout

```
app-builder/
├── PRD.md
├── ARCHITECTURE.md
├── contract/            # bridge.d.ts, AGENTS.md, schemas/, examples/  ← build v1 first (shared kernel)
├── server/
│   ├── api/             # routes + auth
│   ├── chat/            # ChatProvider impls
│   ├── orchestrator/    # generate workflow (depends on interfaces only)
│   ├── codegen/         # CodegenEngine impls (claude-code adapter)
│   ├── validators/      # one file per Validator plug
│   └── workspace/       # throwaway job dirs + contract injection
├── app/
│   ├── lib/             # Flutter shell: chat/, gallery/, runtime/, bridge/
│   ├── outlets/         # one module per Outlet (Dart iface + platform channel)
│   ├── android/         # Kotlin native side per outlet
│   └── ios/             # Swift native side per outlet
└── docs/
```

## Decided

- **Shell framework** — Flutter (Dart shell shared across platforms; native outlets via platform channels). Backend is Node.js.
- **Codegen engine (MVP)** — Claude Code CLI headless subprocess, behind a swappable "coding-agent command" seam.

## Open Decisions

1. **Platform order** — Android-first (recommended: local build on Windows, no signing pain, better call-block API) vs iOS-first
2. **Contract v1 surface** — exact `forge.*` methods (draft candidates: `storage`, `notifications`, `callBlocker`, `app` meta)
3. Spec schema format/versioning; repair-loop retry budget
4. **Verify at build time (unverified):** Claude Code CLI headless flags (`-p`, `--output-format json`, `--allowedTools`, permission/sandbox mode), server-side auth (API key vs subscription), and how to lock the CLI's own tool access so it can only write the artifact.
