import { chromium, type Browser } from "playwright";
import { fail, ok, type Issue, type ValidationResult } from "../../types";
import type { ValidationContext, Validator } from "../Validator";
import { injectBeforeArtifact } from "../smoke/mockBridge";
import { SmokeHarness } from "../smoke/SmokeHarness";

/** Fixed mock bridge for the plain load check (no seeding, no recording — just enough to run). */
const MOCK_BRIDGE = `
window.forge = {
  apiVersion: 1,
  app: {
    info: async () => ({ id: "test", name: "test", apiVersion: 1 }),
    log: () => {},
  },
  storage: (() => {
    const store = {};
    return {
      get: async (k) => (k in store ? store[k] : null),
      set: async (k, v) => { store[k] = v; return { ok: true, errors: [] }; },
      remove: async (k) => { delete store[k]; return { ok: true, errors: [] }; },
      keys: async () => Object.keys(store),
    };
  })(),
  notifications: {
    schedule: async () => ({ ok: true, errors: [], id: "n1" }),
    cancel: async () => ({ ok: true, errors: [] }),
    list: async () => [],
  },
  http: {
    call: async () => ({ ok: true, status: 200, body: null, errors: [] }),
  },
};
`;

const LOAD_SETTLE_MS = 300;

/**
 * The final, most expensive wall: run the artifact in a real headless browser. Two checks, in
 * order: first the artifact must load and render without an uncaught error (fixed mock bridge);
 * then, if it ships smoke tests, every agent-authored assertion in smoke.test.js must pass
 * (parameterized mock bridge via SmokeHarness). Assertion failures feed the repair loop.
 *
 * Fails CLOSED on artifact faults (uncaught exception, empty body, failed assertion). Fails OPEN
 * on infrastructure faults (browser won't launch) — not the artifact's problem, and the cheaper
 * validators plus the on-device WebView CSP remain in force.
 */
export class HeadlessRunValidator implements Validator {
  readonly name = "headless-run";

  async run({ spec, bundle }: ValidationContext): Promise<ValidationResult> {
    if (spec.type !== "A") return ok;
    const html = await bundle.read("artifact.html");
    if (html === null) return ok; // StructureValidator reports the absence

    let browser: Browser;
    try {
      browser = await chromium.launch({ headless: true });
    } catch (e) {
      console.warn(`[headless-run] browser launch failed, skipping: ${(e as Error).message}`);
      return ok;
    }

    try {
      const loadResult = await this.loadAndInspect(browser, html);
      if (!loadResult.ok) return loadResult;

      const smokeSource = await bundle.read("smoke.test.js");
      if (smokeSource === null) return ok; // no assertions to run

      const issues = await new SmokeHarness(browser).run(html, smokeSource);
      return issues.length ? fail(...issues) : ok;
    } finally {
      await browser.close();
    }
  }

  private async loadAndInspect(browser: Browser, html: string): Promise<ValidationResult> {
    const page = await browser.newPage();
    const runtimeErrors: string[] = [];
    page.on("pageerror", (error) => runtimeErrors.push(error.message));

    await page.setContent(injectBeforeArtifact(html, MOCK_BRIDGE), { waitUntil: "load" });
    await page.waitForTimeout(LOAD_SETTLE_MS); // let async init (forge.* calls) settle

    const errors: Issue[] = [];
    for (const message of runtimeErrors) {
      errors.push({ code: "runtime_error", message: `uncaught error while running: ${message}`, path: "artifact.html" });
    }

    // Passed as a string so this server package needn't pull in the DOM lib just for one check.
    const hasContent = await page.evaluate<boolean>("document.body !== null && document.body.children.length > 0");
    if (!hasContent) {
      errors.push({ code: "blank_render", message: "artifact rendered nothing into <body>", path: "artifact.html" });
    }

    await page.close();
    return errors.length ? fail(...errors) : ok;
  }
}
