# Forge — Developer Guide

A developer-focused guide to running, developing, and extending Forge. For product *why*
read [PRD.md](PRD.md); for the design *how-it-fits* read [ARCHITECTURE.md](ARCHITECTURE.md);
for current state + to-do read [PROGRESS.md](PROGRESS.md). This file is the practical
"clone it, run it, change it" reference.

---

## 1. What Forge is (in one paragraph)

A single-user, self-hosted **prompt-to-app platform**. The owner chats with an LLM to
create small **mini-apps** that install into an on-device gallery and run on their own
phone. The owner's **server** turns an approved spec into an artifact using a coding-agent
CLI (Claude Code for MVP). Two kinds of app are produced:

- **Type A — web mini-app:** one self-contained `artifact.html` run in a sandboxed WebView.
  No direct network; it reaches the device only through the `forge.*` bridge and external
  APIs only through `forge.http` (which proxies via the server). Apps with no network
  bindings run fully offline.
- **Type B — native-driven config:** a schema-validated JSON config that drives a pre-built
  native outlet (e.g. the call-blocker number list). No generated code runs.

**Trust stance:** generated code is untrusted regardless of which model produced it. Three
walls guard native state: server validators → app bridge validation + `dryRun` → outlet
re-validation. The LLM/provider sits *outside* all walls.

---

## 2. Repo layout

```
app-builder/
├── contract/     # THE SHARED KERNEL — the only cross-module dependency. Build/read first.
├── server/       # Node + TypeScript orchestrator: /chat /spec /generate /proxy
├── app/          # Flutter shell (Dart) + per-outlet native code (Kotlin/Swift)
├── PROJECT.md    # orientation + build order + non-negotiable rules
├── ARCHITECTURE.md
├── PRD.md
└── PROGRESS.md   # current state, what's verified, resume-from to-do list
```

### `contract/` — versioned single source of truth
Consumed by all three parties (app bridge, server validators, codegen workspace).

| Path | What it defines |
|---|---|
| `bridge.d.ts` | Exact `forge.*` JS API signatures + `BRIDGE_API_VERSION`. |
| `AGENTS.md` | Rules the coding agent must follow when writing an artifact (single-file, no direct network/eval, `forge.http` for APIs, size cap, error model). Dropped into the codegen workspace as the agent's instructions. |
| `schemas/` | JSON Schemas (draft 2020-12): `spec`, `manifest`, `callblocker` (Type B), `endpoint-binding` (proxy config). |
| `examples/habit-counter/` | Golden Type A bundle (spec, artifact.html, manifest, smoke.test.js) — few-shot for the agent + fixture for tests. |

> **Rule:** a breaking change to `forge.*` or a schema is a **version bump**, not a silent
> edit. Artifacts declare `bridgeApiVersion`; the host refuses anything newer than it
> implements.

### `server/src/` — orchestrator (Node/TS)
Modular seams; wired in the composition root `index.ts`.

| Area | Files | Role |
|---|---|---|
| API / auth | `api/server.ts`, `api/auth.ts`, `api/routes/*.route.ts` | Express app; `/health` open, everything else behind the device-secret header. |
| Chat | `chat/ChatProvider.ts` (seam), `chat/ClaudeCliChatProvider.ts`, `chat/cliCompletion.ts` | Relays the spec-phase conversation to the LLM. |
| Spec synthesis | `spec/SpecService.ts`, `spec/SpecSynthesizer.ts` (seam), `spec/ClaudeCliSpecSynthesizer.ts` | Turns an approved conversation into a schema-valid spec (validate-and-repair loop). |
| Generate | `orchestrator/GenerateOrchestrator.ts` | The workflow loop: workspace → engine → validators → repair → sealed bundle. |
| Codegen | `codegen/CodegenEngine.ts` (seam), `codegen/ClaudeCodeEngine.ts` | Wraps the `claude -p` subprocess that writes the artifact files. |
| Validators | `validation/ValidatorPipeline.ts`, `validation/Validator.ts` (seam), `validation/validators/*` | Ordered, fail-fast checks (see §7). |
| Smoke harness | `validation/smoke/*` | Runs the agent's `smoke.test.js` assertions against a real Playwright page + mock bridge. |
| Proxy | `proxy/EndpointRegistry.ts`, `proxy/ProxyService.ts` | `forge.http` mediator: named bindings, allowlist, server-side key injection, rate limit. |
| Type B | `typeb/callBlocker.ts` | Call-blocker budget logic (`CallBlockerBudgetValidator`). |
| Workspace | `workspace/WorkspaceManager.ts`, `workspace/ArtifactBundle.ts` | Throwaway per-job dirs; injects the contract. |
| Config | `config.ts` | Immutable config built once from env (see §5). |

### `app/lib/` — Flutter shell (Dart)
| Area | Files | Role |
|---|---|---|
| Entry / composition | `main.dart` | Builds settings, `ForgeClient`, notification scheduler; injects down. |
| Runtime | `runtime/webview_host.dart` | Sandboxed WebView; injects CSP + `forge` bootstrap; **registers the outlet set** (the one place outlets are wired). |
| Bridge core | `bridge/forge_bridge.dart`, `bridge/outlet.dart`, `bridge/verdict.dart`, `bridge/forge_error.dart`, `bridge/forge_js.dart` | Routes `forge.*` → `Outlet`s; verdict/dryRun; JS side matching `bridge.d.ts`. |
| Outlets | `outlets/app_outlet.dart`, `outlets/storage_outlet.dart`, `outlets/notifications_outlet.dart` + `notification_scheduler.dart`/`os_notification_scheduler.dart`, `outlets/http_outlet.dart` | One capability each behind the `Outlet` interface. |
| Capabilities | `capabilities/device_capabilities.dart` | What this build supports; checked pre-generate and at launch. |
| Chat / create | `chat/chat_screen.dart`, `create/generation_service.dart` | Chat UI + the create→install flow (sealed `GenerationOutcome`). |
| Gallery | `gallery/gallery_store.dart`, `gallery/gallery_screen.dart`, `gallery/seed.dart` | Local bundle store; list/install/launch; seeded with the habit counter. |
| Net | `net/device_settings.dart`, `net/forge_client.dart` | Server base URL + device secret; typed client for `/chat` `/spec` `/generate` `/proxy`. |
| Model | `model/bundle.dart`, `model/manifest.dart` | On-disk bundle + manifest types. |

Native code lives under `app/android/app/src/main/kotlin/...` and `app/ios/...` (per-outlet,
added as outlets need native capabilities).

---

## 3. The `forge.*` bridge API (what a mini-app can call)

Full signatures in `contract/bridge.d.ts`. Summary:

| Namespace | Methods | Notes |
|---|---|---|
| `forge.app` | `info()`, `log(level, message)` | Always present. `log` never throws. |
| `forge.storage` | `get`, `set`, `remove`, `keys` | KV, per-app namespace, size-capped, idempotent full overwrites. |
| `forge.notifications` | `schedule(spec)`, `cancel(id)`, `list()` | Display-only local notifications; over-budget → Verdict error. |
| `forge.http` | `call(binding, request?)` | Named binding only — never a real host/key. Undeclared binding → `capability_missing`. |

**Verdict style:** mutating calls return `{ ok, errors[] }` rather than throwing.
`ForgeError` (`capability_missing` / `internal`) is thrown only for unrecoverable conditions.

---

## 4. Prerequisites / toolchain

This repo is developed on **Windows** (paths below are from `PROGRESS.md` / the
`dev-toolchain` memory). Adjust for your machine.

| Tool | Needed for | Note |
|---|---|---|
| Node ≥ 18 | server | server runtime. |
| `claude` CLI | server codegen + chat | invoked as a subprocess; must be on PATH or set `CLI_COMMAND`. |
| Flutter SDK (stable 3.44.x) | app | on this box at `D:\flutter` (not on PATH → call `D:\flutter\bin\flutter.bat`). |
| JDK 21 | Android build | Android Studio jbr at `D:\Program Files\AndroidStudio\jbr` (`flutter config --jdk-dir`). |
| Android SDK | APK + emulator | at `D:\Android\Sdk`; `flutter config --android-sdk D:/Android/Sdk`. |
| Android emulator/AVD | on-device run | AVD `forge_test` (android-36). |
| Playwright Chromium | server headless validator | `npx playwright install chromium`. |

---

## 5. Running the project

### 5.1 Server

```bash
cd server
npm install
npx playwright install chromium          # once, for the headless-run validator

# .env must define DEVICE_SECRET (see below). npm run dev does NOT auto-load .env,
# so pass it explicitly:
node --env-file=.env node_modules/tsx/dist/cli.mjs src/index.ts
# → forge-server listening on :8080
```

Other scripts (`server/package.json`): `npm test` (tsx test runner), `npm run typecheck`,
`npm run build` (→ `dist/`), `npm start` (run built `dist/index.js`), `npm run dev`
(tsx watch — needs env vars already exported).

**Config (env vars, read in `config.ts`):**

| Var | Default | Purpose |
|---|---|---|
| `DEVICE_SECRET` | **required** | Shared secret; must match the app's setting. |
| `PORT` | `8080` | Listen port. |
| `CLI_COMMAND` | `claude` | Coding-agent command (the swap seam). |
| `CODEGEN_COMMAND` / `CHAT_COMMAND` | `CLI_COMMAND` | Override per role. |
| `CODEGEN_ARGS` / `CHAT_ARGS` | see `config.ts` | JSON array of CLI flags. Prompt always via stdin. |
| `CONTRACT_DIR` | `../contract` | Contract kernel location. |
| `WORKSPACE_ROOT` | `./.workspaces` | Throwaway job dirs. |
| `BINDINGS_FILE` | `./bindings.json` | `forge.http` endpoint bindings. |
| `MAX_REPAIR_ATTEMPTS` | `2` | Validator-failure repair budget. |
| `BRIDGE_API_VERSION` | `1` | Host bridge version. |
| `CODEGEN_TIMEOUT_MS` / `CHAT_TIMEOUT_MS` | `300000` / `120000` | Subprocess timeouts. |

`server/.env` (dev) contains:
```
DEVICE_SECRET=forge-dev-secret-2f9c1a7b4e6d8a0c3b5e7f9a1c2d4e6f
```
This value must equal the app's device secret (its default already matches — see §5.2).

### 5.2 App

```bash
cd app
D:\flutter\bin\flutter.bat pub get
D:\flutter\bin\flutter.bat analyze          # static analysis
D:\flutter\bin\flutter.bat test             # unit + widget tests

# Build a debug APK (needs JAVA_HOME=jbr, ANDROID_SDK_ROOT set):
D:\flutter\bin\flutter.bat build apk --debug
# → app\build\app\outputs\flutter-apk\app-debug.apk
```

**Run on the emulator (fast iteration):**
```bash
# start the AVD (JAVA_HOME must be the jbr)
D:\Android\Sdk\emulator\emulator.exe -avd forge_test
# then
D:\flutter\bin\flutter.bat run -d emulator-5554
```

**Server connectivity from the emulator:** the app defaults to `http://10.0.2.2:8080`
(`10.0.2.2` = the host loopback as seen from the Android emulator) and the dev device
secret (`net/device_settings.dart`). Both are editable at runtime via the in-app settings
gear. Cleartext to `10.0.2.2`/localhost is permitted only in dev by
`res/xml/network_security_config.xml`; production stays HTTPS.

> **Known build note:** `app/android/gradle.properties` sets `kotlin.incremental=false`
> (Windows Kotlin incremental-cache corruption). `build.gradle.kts` pins `minSdk=29`
> (call-blocker) and enables core-library desugaring (required by
> flutter_local_notifications).

### 5.3 End-to-end happy path
1. Start the server (§5.1) and boot the emulator (§5.2).
2. In the app: **New app** (gallery FAB) → chat a turn → **Create app**.
3. The client runs `/chat` → (on approval) `/spec` → capability-check → `/generate` →
   installs the sealed bundle → launches it in the WebView.

---

## 6. The generation pipeline (server internals)

`POST /generate` (in `GenerateOrchestrator`) is a **workflow**, not an agent:

1. **Workspace** — `WorkspaceManager` creates a fresh throwaway dir seeded with the contract
   (`AGENTS.md`, `bridge.d.ts`, schemas, examples) + the `spec.json`.
2. **Codegen** — `ClaudeCodeEngine` runs `claude -p` (tools limited to `Read,Write,Edit`,
   `bypassPermissions`, no session persistence) which writes `artifact.html` + `manifest.json`.
3. **Validate** — the `ValidatorPipeline` runs each check (see §7), fail-fast.
4. **Repair** — on failure, re-run the agent with the validator errors, up to
   `MAX_REPAIR_ATTEMPTS`; on pass, return a **sealed bundle**.

The coding-agent CLI inside step 2 is the only *agent* (decides its own steps in the
sandbox); **validators, not the model, judge success.**

---

## 7. HTTP API reference (server)

All routes except `/health` require header `x-forge-device-secret: <DEVICE_SECRET>`
(constant-time compared; `api/auth.ts`). Missing/wrong → `401`.

| Method | Path | Body | Success | Failure |
|---|---|---|---|---|
| GET | `/health` | — | `{ ok: true }` | — |
| POST | `/chat` | `{ messages: [...] }` | `{ reply }` | `400` bad body, `502` provider error |
| POST | `/spec` | `{ messages: [...] }` | `{ ok: true, spec, attempts }` | `422 { ok:false, errors, attempts }`, `502` |
| POST | `/generate` | `{ spec: {...} }` | `{ ok: true, bundle, attempts }` | `400` invalid spec, `422 { ok:false, errors, failedAt, attempts }`, `500` |
| POST | `/proxy` | binding call (see `proxy.route.ts`) | proxied JSON | allowlist/rate-limit/transport errors as issues |

**Validator order** (`index.ts`, cheap → expensive, fail-fast):
`structure → size → manifest(schema) → forbidden-api → remote-resource →
typeb-config → callblocker-budget → headless-run`.
`headless-run` loads the artifact in Playwright with a mock bridge and runs the agent's
`smoke.test.js` (soft `vm` sandbox — documented in `SmokeHarness.ts`).

---

## 8. How to extend

### 8.1 Add a new outlet (new device capability)
The bridge core never references a concrete outlet, so a new one is **one class + register**.

1. **Contract first.** If it adds a new `forge.*` surface, edit `contract/bridge.d.ts` and
   **bump `BRIDGE_API_VERSION`**; add/adjust any schema under `contract/schemas/`.
2. **Implement `Outlet`** in `app/lib/outlets/<name>_outlet.dart`
   (`app/lib/bridge/outlet.dart` interface: `name`, `describe`, `validate`, `dryRun`,
   `commit`). Keep `validate`/`dryRun` pure (no side effects); `commit` idempotent.
3. **Native (if needed).** Add a Flutter `MethodChannel` + Kotlin/Swift implementation under
   `app/android/.../kotlin/...` (and `app/ios/...`). Declare permissions/services in the
   manifest.
4. **Register** the outlet in the `ForgeBridge(outlets: [...])` list in
   `app/lib/runtime/webview_host.dart`, and add it to
   `capabilities/device_capabilities.dart` (`DeviceCapabilities.current`).
5. **Test** against a mock (see `app/test/widget_test.dart` `NotificationsOutlet` group for
   the pattern — inject a fake, assert validate/dryRun/commit).

> Example in flight: the **call-blocker** (Type B) — `call_blocker_outlet.dart` →
> `MethodChannel` → Kotlin `CallScreeningService` + `ROLE_CALL_SCREENING`. See PROGRESS §4.

### 8.2 Add a server validator
1. Implement the `Validator` seam (`validation/Validator.ts`):
   `{ name, run(bundle): Promise<{ ok, errors }> }` in `validation/validators/`.
2. Insert it into the `new ValidatorPipeline([...])` list in `index.ts`, ordered
   cheap→expensive (it fails fast, so put cheap deterministic checks first).
3. Add a test in `server/test/*.test.ts` (run with `npm test`).

### 8.3 Add a `forge.http` endpoint binding
Bindings map a name the artifact calls to a real host + server-side key. Configure them in
the `BINDINGS_FILE` (default `server/bindings.json`) against
`contract/schemas/endpoint-binding.schema.json`. The API key is referenced by env-var name
and injected server-side by `ProxyService` — it never reaches the device. The artifact's
spec must declare the binding in `requiredEndpoints`, and the app only exposes declared
bindings to the WebView (`HttpOutlet` `allowedBindings`).

### 8.4 Change the contract
Any breaking change to `forge.*` or a schema ⇒ **bump `BRIDGE_API_VERSION`** in
`bridge.d.ts` (and mirror in `app/lib/contract/bridge_version.dart`). The host refuses
artifacts targeting a newer version than it implements — so old bundles keep working and new
ones are gated. New outlet ⇒ new contract version ⇒ app rebuild.

### 8.5 Swap the codegen engine / LLM provider
Provider-agnosticism lives at the subprocess seam. To use a different coding-agent CLI, set
`CODEGEN_COMMAND` / `CODEGEN_ARGS` (and `CHAT_*`) — no orchestrator code changes. To swap the
chat/spec provider in code, implement `ChatProvider` / `SpecSynthesizer` and wire it in
`index.ts`. **Do not** add provider-specific parsing above the seam.

---

## 9. Testing

| Target | Command | Covers |
|---|---|---|
| Server | `cd server && npm test` | smoke harness, spec service, Type-B budget. |
| Server types | `cd server && npm run typecheck` | tsc, no emit. |
| App | `cd app && D:\flutter\bin\flutter.bat test` | bridge, outlets, storage, notifications, create-flow (MockClient + fake installer). |
| App lint | `cd app && D:\flutter\bin\flutter.bat analyze` | static analysis. |

Every module is testable in isolation against a mock of its seam (mock bridge, fake outlet,
mock engine, mock provider) — keep it that way.

---

## 10. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `401 unauthorized` from server | App's device secret ≠ server `DEVICE_SECRET`. Check the settings gear vs `server/.env`. |
| App can't reach server on emulator | Use `10.0.2.2` (not `localhost`) as the host; confirm cleartext is allowed for it in `network_security_config.xml`. |
| `npm run dev` errors on missing env | It doesn't load `.env`; use the `node --env-file=.env ...` boot line in §5.1. |
| `/generate` returns 429 / session limit | External `claude` account limit, not a bug — the server surfaces it cleanly. Retry after reset. `/chat` and `/spec` are lighter. |
| Kotlin `compileDebugKotlin` cache corruption (Windows) | `kotlin.incremental=false` in `app/android/gradle.properties`. |
| **Scheduled notification never posts** (alarm fires, `mLastNotificationUpdateTimeMs=0`) | flutter_local_notifications v16+ no longer declares its receivers. `ScheduledNotificationReceiver` + `ScheduledNotificationBootReceiver` must be declared in `AndroidManifest.xml` (already fixed — see PROGRESS §3). |
| `capability_missing` at launch/generate | The spec/artifact needs an outlet this build doesn't have. Expected behaviour — never a broken artifact. Add the outlet (§8.1) or drop the requirement. |

---

## 11. Non-negotiable rules (must follow)

1. **Generated code is untrusted** — reaches native only via validated bridge calls (three walls).
2. **Provider-agnostic above the seam** — no Anthropic-specific assumptions above the CLI subprocess boundary.
3. **High cohesion, low coupling** — modules talk only through seams (`Outlet`, `CodegenEngine`, `Validator`, `ChatProvider`); `contract/` is the only shared dependency; never import another module's internals.
4. **The contract is versioned** — breaking change = version bump, not a silent edit.
5. **Type A artifacts are plain, single-file, no-remote-code** — no frameworks/build step/`eval`, no direct network; external APIs only via `forge.http`; stay under the size cap (`contract/AGENTS.md`).
6. **Don't design against iOS ground truths** (PRD §8) — no runtime native codegen; call blocking on iOS = sorted enumerated numbers only.
</content>
</invoke>
