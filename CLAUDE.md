# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**Forge** — a personal, single-user prompt-to-app platform. The owner chats with an LLM to create small "mini-apps" that install into a gallery in a Flutter host app on their own phone. An owner-operated Node server turns an approved spec into an artifact using a coding-agent CLI (Claude Code, headless) and validates it before it ever reaches the device.

Read in this order when you need context (don't duplicate their content here):

- `PROJECT.md` — orientation, build order, the non-negotiable rules
- `PROGRESS.md` — **current state + resume to-do list; read this first when resuming work**
- `ARCHITECTURE.md` — system diagram, module seams, trust boundaries
- `PRD.md` — product requirements, iOS ground truths

## Commands

### Server (`server/`, Node + TypeScript)

```
npm test                 # tsx --test test/*.test.ts
npx tsx --test test/spec.test.ts   # single test file
npm run typecheck        # tsc --noEmit
npm run dev              # tsx watch — but does NOT load .env; instead run:
node --env-file=.env node_modules/tsx/dist/cli.mjs src/index.ts
npx playwright install chromium    # one-time, for the headless-run validator
```

`server/.env` holds `DEVICE_SECRET` (required) and config like `CODEGEN_MODEL`. Server listens on :8080; the emulator reaches it at `10.0.2.2`.

### App (`app/`, Flutter)

Flutter is NOT on PATH — use `D:\flutter\bin\flutter.bat`. Android SDK at `D:\Android\Sdk`; JDK at `D:\Program Files\AndroidStudio\jbr` (set `JAVA_HOME` to it for emulator/gradle).

```
D:\flutter\bin\flutter.bat analyze
D:\flutter\bin\flutter.bat test                          # all tests
D:\flutter\bin\flutter.bat test test/create_flow_test.dart   # single file
D:\flutter\bin\flutter.bat build apk --debug             # → app\build\app\outputs\flutter-apk\
D:\flutter\bin\flutter.bat run -d emulator-5554          # fast iteration on emulator
D:\Android\Sdk\emulator\emulator.exe -avd forge_test     # start emulator (needs JAVA_HOME=jbr)
```

Windows quirk: `kotlin.incremental=false` must stay in `app/android/gradle.properties` (Kotlin cache bug). minSdk is pinned to 29 (call-blocker requires it) — don't lower it.

## Architecture (big picture)

Three top-level pieces, and `contract/` is the **only** cross-module dependency:

- **`contract/`** — versioned shared kernel: `bridge.d.ts` (the `forge.*` JS API), `AGENTS.md` (rules injected into every codegen workspace), JSON Schemas (spec, manifest, Type B, endpoint-binding), golden examples. Consumed by app bridge, server validators, and codegen workspaces alike.
- **`server/src/`** — provider-blind orchestrator. `/chat` and `/spec` relay to the LLM via `ChatProvider`/`SpecSynthesizer` seams; `/generate` is a **workflow** (async job: fresh throwaway workspace seeded with contract + spec → `CodegenEngine` subprocess → ordered `Validator` pipeline → bounded repair retries → sealed bundle); `/proxy` resolves named endpoint bindings and injects API keys server-side so keys never reach the device. Composition root wiring all seams: `src/index.ts`.
- **`app/lib/`** — Flutter shell: chat UI → spec → generate → install into gallery; mini-apps run in a sandboxed WebView (`runtime/webview_host.dart`, CSP + `forge` bootstrap injected) whose only path to native is `bridge/` routing `forge.*` calls to registered `Outlet` implementations (`outlets/`). Native code (Kotlin) lives behind platform channels per outlet.

Two artifact types: **Type A** = single self-contained `artifact.html` in the WebView; **Type B** = schema-validated JSON config driving a pre-built native outlet (e.g. call blocker) — no generated code runs.

## Non-negotiable rules (full list in PROJECT.md)

1. **Generated code is untrusted.** It reaches native state only through validated bridge calls; three trust walls (server validators → app bridge validation + dryRun → outlet re-validation). Never weaken a wall for convenience.
2. **Provider-agnostic above the seam.** The server shells out to a configured coding-agent command (MVP = `claude`). No Anthropic-specific assumptions or output parsing above the `CodegenEngine`/`ChatProvider` seams.
3. **Modules talk only through the seams** (`Outlet`, `CodegenEngine`, `Validator`, `ChatProvider`) — never import another module's internals. New outlet = one class + register; new validator = one plug in the ordered list.
4. **The contract is versioned.** Breaking a `forge.*` signature or schema = version bump, never a silent edit.
5. **Type A artifacts:** single file, no build step, no `eval`, no direct network — external APIs only via `forge.http.call(binding)` proxied through the server.
6. **Don't design against iOS ground truths** (PRD §8): no runtime native codegen, call blocking = enumerated sorted numbers only, etc.

## Keeping docs current

`PROGRESS.md` is the session-to-session resume file — when you finish or verify a work item, update it (status, how it was verified, what's next).
