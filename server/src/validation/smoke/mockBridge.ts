/**
 * The mock `forge` bridge injected before an artifact runs under the smoke harness. Unlike the
 * fixed bridge used for the plain load check, this one is parameterized per test: it seeds
 * storage, can reject every write (to prove the artifact survives a failed Verdict), and records
 * each bridge call so assertions can inspect them (`calls.storage.set == [[key, value], ...]`).
 */

/** Every bridge call recorded as an array of its argument tuples, grouped by outlet + method. */
export interface CallLog {
  app: { info: unknown[][]; log: unknown[][] };
  storage: { get: unknown[][]; set: unknown[][]; remove: unknown[][]; keys: unknown[][] };
  notifications: { schedule: unknown[][]; cancel: unknown[][]; list: unknown[][] };
  http: { call: unknown[][] };
}

export function emptyCallLog(): CallLog {
  return {
    app: { info: [], log: [] },
    storage: { get: [], set: [], remove: [], keys: [] },
    notifications: { schedule: [], cancel: [], list: [] },
    http: { call: [] },
  };
}

/**
 * Build the bridge as browser-side JS. Values are inlined as JSON literals, so `storage` and
 * `rejectWrites` must be JSON-serializable (they always are: they come from a test's options).
 */
export function buildMockBridgeJs(storage: Record<string, unknown>, rejectWrites: boolean): string {
  return `
window.__forgeCalls = ${JSON.stringify(emptyCallLog())};
(function () {
  var store = ${JSON.stringify(storage)};
  var reject = ${JSON.stringify(Boolean(rejectWrites))};
  function record(outlet, method, args) {
    try { window.__forgeCalls[outlet][method].push(args); } catch (e) {}
  }
  function verdict(ok) {
    return { ok: ok, errors: ok ? [] : [{ code: "rejected_by_harness", message: "write rejected by smoke harness" }] };
  }
  window.forge = {
    apiVersion: 1,
    app: {
      info: function () { record("app", "info", []); return Promise.resolve({ id: "test", name: "test", apiVersion: 1 }); },
      log: function (level, message) { record("app", "log", [level, message]); },
    },
    storage: {
      get: function (key) {
        record("storage", "get", [key]);
        return Promise.resolve(Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null);
      },
      set: function (key, value) {
        record("storage", "set", [key, value]);
        if (reject) return Promise.resolve(verdict(false));
        store[key] = value;
        return Promise.resolve(verdict(true));
      },
      remove: function (key) {
        record("storage", "remove", [key]);
        if (reject) return Promise.resolve(verdict(false));
        delete store[key];
        return Promise.resolve(verdict(true));
      },
      keys: function () { record("storage", "keys", []); return Promise.resolve(Object.keys(store)); },
    },
    notifications: {
      schedule: function (spec) {
        record("notifications", "schedule", [spec]);
        if (reject) return Promise.resolve({ ok: false, errors: [{ code: "rejected_by_harness", message: "rejected" }] });
        return Promise.resolve({ ok: true, errors: [], id: "n1" });
      },
      cancel: function (id) { record("notifications", "cancel", [id]); return Promise.resolve(verdict(!reject)); },
      list: function () { record("notifications", "list", []); return Promise.resolve([]); },
    },
    http: {
      call: function (binding, request) {
        record("http", "call", [binding, request]);
        if (reject) return Promise.resolve({ ok: false, status: 0, body: null, errors: [{ code: "rejected_by_harness", message: "rejected" }] });
        return Promise.resolve({ ok: true, status: 200, body: null, errors: [] });
      },
    },
  };
})();
`;
}

/** Inject a script as the first thing in the document, so it runs before the artifact's own code. */
export function injectBeforeArtifact(html: string, js: string): string {
  const tag = `<script>${js}</script>`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (match) => match + tag);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (match) => match + tag);
  return tag + html;
}
