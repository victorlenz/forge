# Forge — Progress & Resume Notes

Last updated: 2026-07-03. Read [PROJECT.md](PROJECT.md) for orientation, [ARCHITECTURE.md](ARCHITECTURE.md) for the design. This file is the working state + the to-do list to resume from.

---

## TL;DR status

- **Contract v1** — done. `contract/` (bridge.d.ts, AGENTS.md, schemas, golden example).
- **Server MVP + gaps closed** — chat/generate/proxy + **the three server gaps now done** (smoke-test execution, spec synthesis `/spec`, Type-B budget check). **16 server tests pass**; server boots and all routes verified. `/spec` verified live with real claude.
- **App create-and-run loop — code done + tested** (tasks: server client + auth, `HttpOutlet`, Chat UI, create→install, capability check). **22 app tests pass**, analyze clean. **Verified live on the emulator: chat → server → real claude reply**, connectivity (cleartext fix), device auth, capability gating, "Create app" UI.
- **⚠️ Blocked:** the full `chat→/generate→install→run` happy path could not be verified live because the **claude account hit a session limit (429, "resets 5:50am Asia/Calcutta")** — an external limit, not a code bug (the server surfaced it cleanly). `/generate` happy path was verified in a prior session + the pipeline additions are unit-tested.
- **✅ Notifications (task 9) — FIXED + VERIFIED (2026-07-03):** root cause was flutter_local_notifications v16+ no longer declaring its `<receiver>`s — the alarm fired but the broadcast hit an undeclared `ScheduledNotificationReceiver` and was dropped. Fix: declare the receiver(s) + `RECEIVE_BOOT_COMPLETED` in `AndroidManifest.xml`. Verified: scheduled notification now posts on the emulator. Icon was a red herring. See task 3 below.
- **Not started:** call-blocker Kotlin `CallScreeningService` (task 10), final review + full e2e (task 11), iOS (hard-blocked on Windows: no Xcode/macOS).

---

## Toolchain (this Windows machine)

| Tool | State | Path / note |
|---|---|---|
| claude CLI | ✅ | `C:\Users\Terminator\.local\bin\claude.exe` — used by server for chat + codegen |
| node | ✅ | server runtime, verified |
| git | ✅ | `C:\Program Files\Git` |
| Flutter SDK | ✅ | **`D:\flutter`** (stable 3.44.4), NOT on PATH → call `D:\flutter\bin\flutter.bat` |
| JDK | ✅ | OpenJDK 21 at `D:\Program Files\AndroidStudio\jbr` (set via `flutter config --jdk-dir`) |
| **Android SDK** | ✅ | **`D:\Android\Sdk`** (platform-tools 37, platforms;android-36, build-tools;36.0.0, cmake;3.22.1). Licenses accepted. `flutter config --android-sdk D:/Android/Sdk` done; doctor green. |
| **Debug APK** | ✅ | `flutter build apk --debug` → `app\build\app\outputs\flutter-apk\app-debug.apk` (~149MB). Needs `kotlin.incremental=false` in `app/android/gradle.properties` (Windows Kotlin cache bug). |
| Android emulator/AVD | ✅ | `emulator` 36.6.11 + `system-images;android-36;google_apis;x86_64` installed; AVD `forge_test` (also pre-existing `Pixel_10_Pro`). Boots + runs the app. Start: `D:\Android\Sdk\emulator\emulator.exe -avd forge_test` (needs JAVA_HOME=jbr). |
| Playwright Chromium | ✅ | installed for the server headless validator |
| server `.env` | ✅ | `server/.env` created with `DEVICE_SECRET=forge-dev-secret-2f9c1a7b4e6d8a0c3b5e7f9a1c2d4e6f`. `npm run dev` does NOT auto-load it → run `node --env-file=.env node_modules/tsx/dist/cli.mjs src/index.ts` (or export vars). |
| app build config | ✅ | `app/android/app/build.gradle.kts`: **minSdk pinned to 29** (call-blocker needs it), **core library desugaring enabled** (`desugar_jdk_libs:2.1.4`, required by flutter_local_notifications). |
| app network | ✅ | `AndroidManifest.xml`: INTERNET + POST_NOTIFICATIONS + USE_EXACT_ALARM; `res/xml/network_security_config.xml` permits cleartext only to `10.0.2.2`/localhost (prod stays HTTPS). |

---

## What is DONE (and how it was verified)

### contract/  (v1, the shared kernel)
- `bridge.d.ts` — `forge.app / storage / notifications / http`, verdict style, `BRIDGE_API_VERSION = 1`.
- `AGENTS.md` — artifact rules (single-file, no direct network, `forge.http` for APIs, size cap, error model).
- `schemas/` — `spec`, `manifest`, `callblocker` (Type B), `endpoint-binding` (server proxy config). Draft **2020-12**.
- `examples/habit-counter/` — golden Type A (spec, artifact.html, manifest, smoke.test.js).

### server/  (Node + TypeScript) — VERIFIED end-to-end
- Modular seams: `CodegenEngine`, `Validator`, `ChatProvider` interfaces; composition root in `src/index.ts`.
- `/chat` → `ClaudeCliChatProvider` (claude `-p`, `--tools ""`, transcript on stdin, spec-phase system prompt). **Verified live.**
- `/generate` → workspace seed → `ClaudeCodeEngine` (claude `-p` writing files) → validator pipeline → sealed bundle. **Verified: real CLI generated a valid "Water Counter" artifact that passed all validators first try.**
- Validators (fail-fast, cheap→expensive): `structure`, `size`, `manifest`, `forbidden-api`, `remote-resource`, `typeb-config`, `headless-run` (Playwright + mock bridge; tested good + broken artifacts).
- `/proxy` → `EndpointRegistry` + `ProxyService` (named bindings, allowlist, server-side key injection, rate limit, path/host sanitization).
- Auth: `x-forge-device-secret` (constant-time). `/health` open.
- **Server gaps closed (2026-07-03):**
  - **Smoke-test execution** — `validation/smoke/` (`SmokeHarness`, `mockBridge`, `expect`) runs agent `smoke.test.js` assertions in a vm-sandboxed runner driving real Playwright pages; wired into `HeadlessRunValidator` (base load check still first). Honest soft-sandbox (real security walls are the other validators + on-device CSP).
  - **Spec synthesis** — new `POST /spec` (`spec/SpecService` validate-and-repair loop + `SpecSynthesizer` seam + `ClaudeCliSpecSynthesizer`) turns an approved conversation into a schema-valid spec. Shared CLI plumbing extracted to `chat/cliCompletion.ts`. **Verified live** (produced a valid tip-calculator spec).
  - **Type-B budget** — `typeb/callBlocker.ts` + `CallBlockerBudgetValidator` (in the pipeline after typeb-config) reject configs enumerating over `MAX_ENUMERATED_NUMBERS=100_000` (placeholder for the iOS Call Directory budget, PRD §6/§10). Android per-call matcher compilation is on-device (config.json is schema-locked).
- Tests: `npm test` (`test/*.test.ts` via `tsx --test`) — **16 pass** (4 smoke harness, 7 spec service, 5 budget). Typecheck: `npm run typecheck`.
- Verify: `cd server && npm install`; `.env` already has DEVICE_SECRET; boot via `node --env-file=.env node_modules/tsx/dist/cli.mjs src/index.ts`. Playwright: `npx playwright install chromium`.

### app/ create-and-run loop — code done + tested (2026-07-03)
- **Server client + auth** — `net/device_settings.dart` (`DeviceSettings`, `SettingsController` persisted to `forge_settings.json`, defaults to `http://10.0.2.2:8080` + dev secret) and `net/forge_client.dart` (`ForgeClient`: chat/synthesizeSpec/generate/proxy; typed `SpecResult`/`GenerateResult`; `x-forge-device-secret`).
- **HttpOutlet** — `outlets/http_outlet.dart` backs `forge.http.call` via `/proxy`; gates undeclared bindings as `capability_missing`; dryRun makes no network call. Registered in `webview_host.dart`.
- **Chat UI** — `chat/chat_screen.dart` (bubbles, send, "Create app"); `create/generation_service.dart` (sealed `GenerationOutcome`: Installed / CapabilityMissing / SpecInvalid / GenerateFailed / NetworkFailure); `settings/settings_dialog.dart`. Gallery has a "New app" FAB + settings gear.
- **Capability check** — `capabilities/device_capabilities.dart` (`DeviceCapabilities.current` = {storage, notifications}); checked pre-generate and at launch (replaces the old version-only guard in `webview_host.dart`).
- Testability seam: `GalleryStore implements BundleInstaller`.
- Tests: `test/create_flow_test.dart` (10, using `http` MockClient + fake installer) + `widget_test.dart` (12) = **22 pass**, analyze clean.
- **Verified live on emulator:** "New app" → chat → real claude spec-phase reply; connectivity + auth + capability gating work.

### app/  (Flutter) — VERIFIED via analyze + unit tests (NOT on device)
- Runtime: `lib/runtime/webview_host.dart` — sandboxed WebView, injects CSP (`connect-src 'none'`) + `forge` bootstrap before the artifact runs.
- Bridge: `lib/bridge/` — `ForgeBridge` (routes `forge.*` → `Outlet`, verdict/dryRun, resolve/reject over `ForgeChannel`), `Outlet`, `Verdict`, `ForgeError`, `forge_js.dart` (JS matching bridge.d.ts).
- Outlets: `app` (meta/log), `storage` (pure Dart, per-app namespaced JSON, size-capped), `notifications` (validated via injectable `NotificationScheduler`; in-memory impl only).
- Gallery: `lib/gallery/` — `GalleryStore` (list/install bundles), seeded with the habit counter.
- Tests: `test/widget_test.dart` — 12 tests (storage set/get/persist/namespace/dryRun/size-cap/throw; notifications schedule/validate/dryRun; bridge resolve + capability_missing).
- Verify: `cd app && D:\flutter\bin\flutter.bat analyze` and `... flutter.bat test`.

---

## What is LEFT (to-do, prioritized)

### 0. Unblock — install Android SDK ✅ DONE (2026-07-02)
- Installed headless via cmdline-tools to `D:\Android\Sdk` (platform-tools 37, platforms;android-36, build-tools;36.0.0; cmake auto-added). Licenses accepted; `flutter config --android-sdk D:/Android/Sdk`; doctor Android toolchain green.
- `flutter build apk --debug` **succeeds** → `app-debug.apk`. Fix applied: `kotlin.incremental=false` in `app/android/gradle.properties`.
- **Runtime verified ✅** on emulator `forge_test` (android-36): APK installs, gallery + WebView render, storage persists across cold restart. Nothing left here.

### ~~1. Create-and-run loop~~ ✅ CODE DONE + TESTED (2026-07-03)
See the DONE section above. Only the live `chat→/generate→install→run` happy path remains unverified — **blocked by the external claude session limit**, not code. To finish it next session: with the server running and the claude limit reset, tap "New app" → chat a turn → "Create app" → confirm a NEW app installs and runs in the WebView.

### ~~2. Server gaps~~ ✅ DONE + TESTED (2026-07-03)
Smoke-test execution, `/spec` synthesis, Type-B budget — all done, 16 server tests pass. See DONE section.

### 3. ✅ App — OS-backed notifications — FIXED + VERIFIED (2026-07-03)
- Wired `outlets/os_notification_scheduler.dart` (flutter_local_notifications) + threaded through main→gallery→runtime→NotificationsOutlet; fallback to InMemory if init throws. Permissions + desugaring + minSdk 29 added.
- **ROOT CAUSE (found + fixed):** **flutter_local_notifications v16+ (we use 18.0.1) no longer declares its own `<receiver>`s** — the app must declare them. Without `ScheduledNotificationReceiver` in the merged manifest, the AlarmManager alarm fires (`dumpsys alarm` shows a wake) but the broadcast targets an undeclared component, so it's silently dropped → `onReceive` never runs → nothing posts, no exception (hence `mLastNotificationUpdateTimeMs=0`). The icon was a red herring.
- **Fix:** added to `AndroidManifest.xml` — `ScheduledNotificationReceiver` (`exported=false`) + `ScheduledNotificationBootReceiver` (BOOT_COMPLETED/MY_PACKAGE_REPLACED/QUICKBOOT intent-filter, reschedules after reboot) + `RECEIVE_BOOT_COMPLETED` permission.
- **How it was diagnosed:** temp immediate `plugin.show()` at startup **posted fine** (isolated posting-works, scheduling-broken); then `aapt2 dump xmltree` on the APK showed the merged manifest had **no dexterous receiver** (only ProfileInstallReceiver). Root cause confirmed.
- **Verified on emulator forge_test:** after the fix, a temp `zonedSchedule(15s)` posted (`dumpsys notification` shows `id=999002` on channel `forge_reminders`, `mLastNotificationUpdateTimeMs` now non-zero); several previously-stuck real reminder-test alarms also fired the instant the receiver existed. Temp diagnostics removed; 22 app tests pass; analyze clean; clean APK reinstalled.
- Repro harness still available: "Reminder Test" bundle in the emulator gallery (`.../app_flutter/forge_gallery/reminder-test/`) schedules 12s out. Tap it, wait ~15s, `dumpsys notification | grep forge_reminders`.

### 4. App — call-blocker (Type B, Kotlin) — NOT STARTED
- First real native module. Plan (from the subsystem map): new `outlets/call_blocker_outlet.dart` (implements `Outlet`) → new Flutter `MethodChannel` (recommend name `com.forge.forge_app/callBlocker`) → new Kotlin `CallScreeningService` doing per-call X-wildcard matching + a native-readable rule store; manifest `<service android:permission="android.permission.BIND_SCREENING_SERVICE">` + `ROLE_CALL_SCREENING` request via `RoleManager`; register the outlet in `webview_host.dart` and add `callBlocker` to `DeviceCapabilities.current.supportedOutlets`. Gallery "apply" flow for Type B: validate→dryRun→explicit Apply→commit. minSdk already pinned to 29.

### 5. Review + full e2e — NOT STARTED
- Adversarial review of all new server + app code; complete the create happy-path e2e once claude resets; confirm notifications fire and Type-B applies.

### 6. Later (post-Android MVP)
- iOS entirely (hard-blocked on this Windows box — needs macOS/Xcode): signing, Call Directory extension, App Group.
- Hardening: Claude CLI workspace OS-sandboxing; smoke-harness is a soft sandbox by design.

---

## Known stubs / TODOs left in code
- `server`: `PlaceholderChatProvider` unused (fallback only); regex-based `forbidden-api`/`remote-resource` validators (harden with a real parser); confirm Claude CLI workspace OS-sandboxing; smoke harness runs untrusted test code in a `vm` (soft sandbox — documented in `SmokeHarness.ts`).
- `app`: OS notifications don't post yet (see task 3 above); `callBlocker` outlet not implemented.

## First moves next session
1. ~~Fix the notification bug (task 3)~~ ✅ DONE — see task 3. Optional: tap the "Reminder Test" bundle in the gallery for a full UI→bridge→outlet→post confirmation (the diagnostic already exercised the identical `zonedSchedule` call).
2. **Finish the create happy-path e2e** — start the server (`node --env-file=.env node_modules/tsx/dist/cli.mjs src/index.ts` in `server/`), boot `forge_test`, and (once the claude limit has reset) drive New app → chat → Create → run a NEW app. For fast iteration use `D:\flutter\bin\flutter.bat run -d emulator-5554` (JAVA_HOME=jbr, ANDROID_SDK_ROOT=D:/Android/Sdk). Emulator reaches the host server at `10.0.2.2`.
3. **Build the call-blocker (task 4)** — the first native Kotlin outlet.
4. Then task 5 review + e2e.

## Session note (2026-07-03)
Left running (may still be up): the **Forge server on :8080** (background; kill via `netstat -ano | grep :8080` → `taskkill //PID <pid> //F`) and the **emulator** `emulator-5554`. The claude CLI hit a **session limit** mid-session (blocked live `/generate`).
