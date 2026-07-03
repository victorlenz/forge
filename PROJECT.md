# Forge — Start Here

Entry point for anyone (human or LLM) opening this repo. Read this first, then the doc you need.

## What Forge is

A personal, single-user, open-source **prompt-to-app platform**. The owner chats with an LLM to create small custom "mini-apps" that are saved to an in-app gallery and run on their own phone (Android + iOS). The device's native capabilities are pre-built into the host app as fixed "outlets"; mini-apps reach them only through a controlled bridge. An owner-operated server turns an approved spec into an artifact using a coding agent.

Not a marketplace, not App Store distributed. One user, one device.

## The two things Forge generates

- **Type A — web mini-app:** one self-contained `artifact.html` (inline CSS + JS) run in a sandboxed WebView. It talks to the device only via the `forge.*` bridge and has **no direct network** — external APIs are reached through `forge.http`, which proxies the call through the owner's server (server holds hosts + keys). Apps with no network bindings run fully offline. Example: a habit counter (offline) or a weather app (proxied).
- **Type B — native-driven config:** a schema-validated JSON config that drives a pre-built native outlet. No code runs. Example: the spam call-blocker number list.

## Map of the repo

| Path | What it is | Read when |
|---|---|---|
| `PROJECT.md` | this file — orientation + build order + rules | first, always |
| `PROGRESS.md` | current state, what's verified, and the to-do list to resume from | resuming work |
| `PRD.md` | product requirements, outlets, user flow, iOS ground truths | you need *what* and *why* |
| `ARCHITECTURE.md` | system diagram, components, module seams, trust boundaries | you need *how it fits together* |
| `contract/` | the shared kernel: `forge.*` API, agent rules, JSON schemas, examples | building anything that touches the bridge |
| `server/` | Node orchestrator, codegen adapter, validators, workspace mgr | building generation |
| `app/` | Flutter shell + per-outlet native code | building the phone app |
| `docs/` | supporting notes | as needed |

## Stack (decided)

- **App shell:** Flutter (Dart), one codebase for Android + iOS. Native outlets = per-platform Kotlin/Swift behind platform channels.
- **Server:** Node.js.
- **Codegen engine (MVP):** Claude Code CLI, run headless as a subprocess by the server, behind a swappable `CodegenEngine` seam.
- **Platform order:** Android-first for MVP (local builds on Windows, no iOS signing pain, better call-blocking API). *(recommended — confirm before app work starts)*

## Non-negotiable rules (an LLM MUST follow these)

1. **Generated code is untrusted** — regardless of which model produced it. It reaches native state only through validated bridge calls. Three trust walls: server validators → app bridge validation + dryRun → outlet re-validation. See ARCHITECTURE.md.
2. **Provider-agnostic above the seam.** The server shells out to a *configured coding-agent command* (MVP = `claude`). Do not add Anthropic-specific assumptions above that seam; do not parse Claude-specific output beyond the CLI's generic JSON.
3. **High cohesion, low coupling.** Modules talk only through the seams in ARCHITECTURE.md (`Outlet`, `CodegenEngine`, `Validator`, `ChatProvider`). The `contract/` package is the *only* cross-module dependency. Never import another module's internals.
4. **The contract is versioned.** A breaking change to `forge.*` or a schema is a version bump, not a silent edit. Artifacts declare `bridgeApiVersion`; the host refuses anything newer than it implements.
5. **Type A artifacts are plain, single-file, no-remote-code.** No frameworks, no build step, no `eval`, no direct network (`fetch`/XHR/WebSocket) and no remote resources — the WebView blocks them. Reach native only via `forge.*`; reach external APIs only via `forge.http.call(binding, …)`, which proxies through the server. Stay under the size cap. See `contract/AGENTS.md`.
6. **Do not design against iOS ground truths** (PRD §8): no runtime native codegen, frozen entitlements, unreliable background scheduling, call blocking = individual sorted numbers only.

## Build order

Each step depends on the seam produced by the one before it, so build in this order:

1. **`contract/` v1** — `bridge.d.ts`, `AGENTS.md`, schemas (spec, manifest, Type B, endpoint-binding), golden example. *Everything else is written against this.* ✅ done
2. **Server generation pipeline** — ✅ built and **verified end-to-end with the real Claude CLI** (generated a valid Type A artifact that passed all validators, first try). Workspace manager → `ClaudeCodeEngine` → validator pipeline (incl. real Playwright `headless-run`) → orchestrator `/generate`; plus `/chat` (also Claude CLI, tools disabled) and `/proxy`. Remaining increment: run the agent's `smoke.test.js` assertions inside `headless-run` (currently proves load-without-error only).
3. **App shell (Flutter)** — ← current. Vertical slice built and **verified** (`flutter analyze` clean, 12 unit tests pass): WebView runtime (`RuntimeScreen`, CSP + `forge` injection), bridge (`ForgeBridge`, verdict/dryRun, `Outlet` interface), storage outlet (pure Dart, persisted, size-capped), notifications outlet (validated via injectable `NotificationScheduler` — OS firing is the pending native step), gallery (`GalleryStore` + seeded habit counter). Flutter SDK at `D:\flutter`; JDK = Android Studio jbr. **Remaining to a runnable APK: install the Android SDK** (not present). Then: chat UI, OS-backed notification scheduler, call-blocker (Type B, needs Kotlin `CallScreeningService`), and server download integration.
4. **Outlets** — one at a time behind the `Outlet` interface. Order: `storage` → `notifications` → `callBlocker` (Type B). Each is an independent module.
5. **Integration** — device capability check, dryRun, sealed-bundle install, offline run.

## Success criteria (v1)

From PRD §9: create/save/reopen a Type A habit counter from chat (works offline); create the call-blocker Type B config from chat and have the OS accept it; a spec needing an absent outlet yields a clear "request from admin" message, never a broken artifact; no API key anywhere on device; a hostile artifact cannot cause any native side effect.

## Open decisions

Tracked at the bottom of ARCHITECTURE.md. Currently: platform order confirmation, exact `forge.*` v1 surface, spec schema versioning + repair-retry budget, and build-time verification of Claude Code CLI headless flags and sandboxing.
