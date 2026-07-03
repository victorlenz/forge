# Artifact Rules (read before generating)

You are the coding agent. Your job: turn the `spec.json` in this workspace into a **Type A** mini-app or a **Type B** config, following these rules exactly. The output is validated by deterministic checks after you finish; anything that breaks a hard rule is rejected and you will be asked to fix it. Write to pass on the first try.

> This file is dropped into the codegen workspace (as `CLAUDE.md` / `AGENTS.md`) alongside `bridge.d.ts`, the JSON schemas, and golden examples. Treat `bridge.d.ts` as the exact API you may call.

## Which type am I building?

`spec.json` has a `type` field:

- **`"A"` (web mini-app)** → produce `artifact.html`, `manifest.json`, and `smoke.test.js`.
- **`"B"` (native config)** → produce `config.json` (validated against the outlet's schema in `schemas/`) and `manifest.json`. **No HTML, no runtime code.**

## Type A — hard rules (violating any = rejected)

1. **One self-contained file.** Everything goes in `artifact.html`: markup, a single inline `<style>`, a single inline `<script>`. No separate `.js`/`.css` files, no imports.
2. **No direct network, no remote resources.** No `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `navigator.sendBeacon`; no `<img>`/`<link>`/`<script>`/`<iframe>` pointing at any URL. The WebView blocks all of these. Embed any asset as a `data:` URI. **To reach an external API, use `forge.http.call(binding, …)`** (see below) — never a direct request.
3. **No dynamic code.** No `eval`, no `new Function`, no `import()`/`import`, no `setTimeout(string)`.
4. **Reach native only through `forge.*`.** The `forge` global is the sole bridge (see `bridge.d.ts`). There is no other way to persist data, notify, or touch the device.
5. **Stay under the size cap.** `artifact.html` ≤ **256 KB**. Keep it lean.
6. **No inline event-handler attributes** (`onclick="…"`). Attach listeners in the script. (Keeps the artifact CSP-clean.)

## Type A — how to use the bridge correctly

- **Every mutating call returns a `Verdict`** (`{ ok, errors }`) — it does **not** throw on validation failure. Always check `ok`; on `false`, show the user a sensible message from `errors`. Never assume a write succeeded.
- **Reads** (`storage.get`, `notifications.list`) return data or `null`. Handle `null`.
- **Storage is namespaced and idempotent.** `storage.set(key, value)` fully overwrites; there is no partial merge. Keep your own data model in one or a few keys.
- **A `ForgeError` is thrown only** for `capability_missing` (the outlet isn't in this build) or `internal`. Let these surface; don't pretend the feature works. The spec's `requiredOutlets` should already match the device, so this is an edge case.
- **Notifications don't run code.** An "alarm"/reminder is display-only at fire time. Never design behavior that assumes your JS runs when the notification fires.
- **Prefer `dryRun` in tests**, real commits in the running app.
- **External APIs go through `forge.http.call(binding, request)`.** `binding` is a name the spec declared in `requiredEndpoints` (e.g. `"weather"`); the server owns the real URL and any API key. Never hardcode a URL, host, or key — you don't have them and can't use them. Check `response.ok`; on failure show the user something from `response.errors`. Assume the call can fail (server unreachable, rate-limited) and degrade gracefully.

## `manifest.json` (both types)

Must validate against `schemas/manifest.schema.json`. Required fields:

- `name` — short display name.
- `icon` — a single emoji, or a `data:` URI image.
- `type` — `"A"` or `"B"`.
- `bridgeApiVersion` — the `BRIDGE_API_VERSION` you targeted (from `bridge.d.ts`).
- `requiredOutlets` — array of outlet names you actually use (e.g. `["storage","notifications"]`). Must be a subset of what the spec declared.
- `requiredEndpoints` — array of `forge.http` binding names you actually call (e.g. `["weather"]`). Omit or `[]` if the app makes no external calls. Must be a subset of the spec's `requiredEndpoints`.
- `entry` — `"artifact.html"` for Type A, `"config.json"` for Type B.
- `version` — start at `"1.0.0"`.

## `smoke.test.js` (Type A only)

A handful of assertions the server runs headless against a **mock bridge**, proving the artifact's core behavior. Follow the golden example in `examples/`. Keep tests fast, independent, and each checking one concept. Cover at least: it renders without error, its main action produces the expected `forge.*` call, and it handles a rejected `Verdict` without crashing.

### Smoke execution environment (write for this, or the run is rejected)

- The file runs in a **bare sandbox**: no `require`, no `fs`, no `process`, no `node:test`, no jsdom, no npm packages. The only names available are `test`, `expect`, `loadArtifact`, and a silent `console`.
- The two `import` lines shown in the golden example (`forge-smoke-harness`, `forge-smoke-runner`) are stripped before execution — write them exactly as in the example, and import nothing else.
- `loadArtifact({ storage, rejectWrites })` loads the real `artifact.html` in a headless browser and resolves `{ page, calls }`.
- `page` has **exactly three methods**: `textContent(selector)`, `click(selector)`, `waitForTimeout(ms)`. There is no `evaluate`, no keyboard, no element handles.
- `expect(actual)` supports only: `toBe`, `toEqual`, `toContainEqual`, `toBeNull`, `toBeTruthy`, `toBeFalsy`, and `.not`.
- Each test is killed after **5 seconds**. `click` waits for the element to be actionable, so clicking a `disabled` element hangs until that timeout — **never `disable` an element a test clicks**; ignore the event in the handler instead.
- You **cannot mock or patch anything inside the artifact** (no stubbing `Math.random`, no reaching into its script). If the app has randomness, assert only invariants — e.g. loop `click`/`textContent` until a deterministic end state — or don't test the random part.

## Error model summary

| Situation | How it reaches your code | What you do |
|---|---|---|
| Invalid input to a mutating call | `Verdict.ok === false`, reasons in `errors` | show the user; don't proceed |
| Outlet not in this build | `ForgeError` `capability_missing` | let it surface (rare; spec pre-checks) |
| Bridge/internal fault | `ForgeError` `internal` | let it surface |
| Read of absent value | `null` | handle the empty case |

When in doubt, copy the shape of the golden example in `examples/`.
