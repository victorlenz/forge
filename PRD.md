# PRD: Forge (working name) — Personal Prompt-to-App Platform for iOS

## 1. Overview

A single sideloaded iOS host app in which the owner (single user, personal device) creates custom mini-apps by chatting with an LLM. Generated mini-apps are saved to an in-app gallery and run inside the host app. Native device capabilities are pre-built into the host app as fixed "outlets" and exposed to mini-apps through a controlled bridge. An owner-operated server proxies all LLM calls.

**Not a marketplace. Not App Store distributed. One user, one device, open-source.**

## 2. Goals

- Create working mini-apps from natural-language chat, without Xcode, for anything within pre-built capabilities.
- Persist mini-apps in a local gallery; they work offline after generation.
- Drive real native features (first use case: spam call blocking by number enumeration) from generated artifacts, safely.
- Keep the LLM API key off the device (server-side proxy on owner's OCI VM).

## 3. Non-Goals

- No runtime generation or compilation of native code (impossible on iOS; kernel-enforced code signing).
- No App Store submission (review guidelines 2.5.2 / §3.3.2 out of scope; sideload only).
- No exact-time background execution or periodic background "scheduler" (iOS BGTaskScheduler is non-deterministic and may never run; do not build features that depend on it).
- No prefix/wildcard call blocking beyond what enumeration allows (CallKit accepts individual numbers only; extension never sees the incoming number).
- No multi-user/auth system beyond a single device shared secret.

## 4. Core Concepts

### 4.1 Two artifact types
- **Type A (web mini-app):** self-contained HTML/JS/CSS rendered in a sandboxed WKWebView. E.g. trackers, calculators, dashboards.
- **Type B (native-driven config):** structured JSON config that drives a pre-built native outlet. E.g. a block-number list for the Call Directory extension. Generated code never becomes native code.

### 4.2 Native outlets (fixed, compiled into host app)
Pre-declared capabilities with permissions and purpose strings in the signed binary. Adding a new outlet = Xcode rebuild + re-sign + reinstall (weekly free-cert cycle or yearly paid cert).

Starter set (v1):
| Outlet | iOS API | Notes |
|---|---|---|
| Local notifications / "alarm" / reminders | UNUserNotificationCenter | The only reliable time-based mechanism. "Alarm" = scheduled notification, cannot run code at fire time. |
| Camera | AVFoundation / UIImagePickerController | Permission-gated. |
| Photo library | PhotosUI | Permission-gated. |
| Location (when-in-use) | CoreLocation | No background/always in v1. |
| Contacts (read) | Contacts framework | Permission-gated. |
| Calendar (read/write) | EventKit | Permission-gated. |
| Call blocking | CallKit Call Directory extension + App Group storage | Type B only. List-based; sorted individual numbers; reload via CXCallDirectoryManager with pass/fail in completion handler. |
| Key-value storage | App-local store (per mini-app namespace) | For mini-app persistence. |

### 4.3 Trust model (critical)
- Generated JS is **untrusted**. It runs in WKWebView with zero native access by default.
- Generated code **never calls native functions with raw arguments**. It produces data/specs only.
- A trusted validation layer (schema validation: types, ranges, size caps, allowed values) sits between any generated artifact and any native outlet. Only host-app code invokes native APIs, with already-validated data.
- Bridge methods exposed to mini-apps must be safe-by-construction: verdict-style (validate → {ok, errors}), idempotent commits (full overwrite, never append), bounded (size caps), and scoped to the app's own sandbox/App Group.
- Native outlets re-validate inputs independently (defense in depth) and fail safe.
- No dangerous bridges: no raw filesystem paths, no arbitrary native selectors, no unvalidated system-state mutation.

## 5. User Flow

1. **Chat:** user describes the requirement in the app's chat screen. LLM asks clarifying questions (product behavior + security-relevant choices).
2. **PRD:** LLM produces a short PRD for the mini-app. User reviews and approves.
3. **Spec:** approved PRD becomes a structured spec (machine-readable). Spec declares which outlets it needs.
4. **Capability check:** if the spec requires an outlet not present in the host app, the app tells the user: "requires capability X — request from admin." These requests form the developer's build queue. No runtime workaround.
5. **Generation (server):** phone sends spec to owner's server. Server calls Anthropic API (key server-side only), generates the artifact (Type A code or Type B config).
6. **Server validation:** lint + headless run of Type A code; confirm it uses only allowed bridge methods. Schema-validate Type B config; check enumerated list size against Call Directory limits.
7. **Device integration check:** on-device, non-destructive. Type A: load into offscreen WKWebView, run smoke assertions. Type B: dryRun validation via bridge (no commit). Real native side effects only on explicit user "apply."
8. **Gallery:** artifact saved locally with name, icon, spec, and version. Launch from gallery; runs offline.

## 6. First Use Case: Spam Call Blocker (Type B)

- User describes patterns (e.g. numbers like `+91 80XX XXX 123` with N varying digits).
- LLM/spec expands patterns via digit enumeration into a full sorted number list.
- Hard rule: reject patterns whose enumeration exceeds the entry budget (a few varying digits is fine; a full 2-digit prefix ≈ 10^8 numbers is impossible on iOS — tell the user honestly).
- Flow: config → validate (schema + size) → write to App Group store → `CXCallDirectoryManager.reloadExtension` → surface success/error to user.
- User must enable the extension in Settings → Phone → Call Blocking & Identification (app shows guided instructions and detects enabled status).

## 7. System Components

### 7.1 iOS host app (Swift)
- Chat UI, gallery, mini-app runtime (WKWebView), bridge (WKScriptMessageHandler), validation layer, native outlets, Call Directory extension target, App Group.

### 7.2 Server (Node.js, owner's OCI VM, behind Nginx/PM2)
- Single proxy + generation service.
- Endpoints (indicative): `POST /generate` (spec in, artifact out), `POST /validate` (artifact checks).
- Injects Anthropic API key server-side; key never ships in the app.
- Auth: per-device shared secret / signed token on every request (endpoint is public once app is on cellular).
- Model choice centralized on server; swappable without app reship. Non-streaming responses acceptable in v1.

## 8. Constraints & Ground Truths (do not design against these)

- iOS forbids downloading/executing native code; JS via WebKit/JavaScriptCore is the sanctioned dynamic path.
- Entitlements/permissions are frozen in the signed binary; runtime code cannot add new ones.
- Call Directory: individual sorted numbers only; no per-call logic; no wildcard; extension never sees caller number.
- BGTaskScheduler timing is advisory and may never fire; never promise periodic background work.
- Signing: free Apple ID = 7-day expiry, 3-app limit (SideStore refresh currently broken on iOS 26.4); paid $99/yr = 1-year validity + full entitlements. macOS (or cloud Mac CI) required to build/sign.
- Verify the Call Directory entitlement works on free signing before committing to free tier (unconfirmed).

## 9. Success Criteria (v1)

- Create, save, and re-open a Type A mini-app (e.g. a habit counter) entirely from chat; works offline afterward.
- Create the call-blocker Type B config from chat; iOS accepts the reload; a test number in the list is blocked.
- A spec requiring an unavailable outlet produces a clear "request from admin" message, never a broken artifact.
- No API key present anywhere in the app binary or on device.
- Malformed/hostile generated artifact cannot invoke any native side effect (validation layer rejects; dryRun proves it).

## 10. Open Questions (for spec phase)

- Exact Call Directory max entry count (budget for enumeration cap).
- Spec schema format and versioning.
- Bridge API surface v1: exact method signatures, dryRun contract, error model.
- Gallery artifact format (single-file HTML vs bundle), migration on regeneration.
- Free vs paid signing decision (drives rebuild cadence for new outlets).
