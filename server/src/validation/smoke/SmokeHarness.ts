import vm from "node:vm";
import type { Browser, Page } from "playwright";
import type { Issue } from "../../types";
import { buildMockBridgeJs, emptyCallLog, injectBeforeArtifact, type CallLog } from "./mockBridge";
import { expect, SmokeAssertionError } from "./expect";

/**
 * Runs an artifact's agent-authored `smoke.test.js` against the parameterized mock bridge and
 * reports each failing assertion as a validation Issue (which feeds the orchestrator's repair
 * loop). This implements the two modules the tests import — `forge-smoke-harness` (loadArtifact)
 * and `forge-smoke-runner` (test/expect) — described in contract/examples/.../smoke.test.js.
 *
 * The test file is agent-generated and therefore untrusted. It runs in a vm context with no
 * ambient Node globals (no require/process/fs), which raises the bar but is NOT a hard security
 * boundary — the real walls are the other validators, the on-device WebView CSP, and the
 * isolated, throwaway generation workspace. This harness is a correctness gate, not a sandbox.
 */
export class SmokeHarness {
  private static readonly LOAD_SETTLE_MS = 250;
  private static readonly ACTION_SETTLE_MS = 120;
  private static readonly TEST_TIMEOUT_MS = 5000;
  private static readonly REGISTER_TIMEOUT_MS = 2000;

  constructor(private readonly browser: Browser) {}

  async run(html: string, smokeSource: string): Promise<Issue[]> {
    const openPages: Page[] = [];
    const tests: RegisteredTest[] = [];
    const loadArtifact = this.makeLoader(html, openPages);
    const register = (name: string, fn: TestFn) => {
      if (typeof name === "string" && typeof fn === "function") tests.push({ name, fn });
    };

    try {
      this.registerTests(smokeSource, { loadArtifact, test: register, expect });
    } catch (error) {
      return [issue("smoke_unloadable", `smoke.test.js could not be loaded: ${message(error)}`)];
    }

    try {
      return await this.runTests(tests);
    } finally {
      await Promise.all(openPages.map((page) => page.close().catch(() => {})));
    }
  }

  /** The `loadArtifact` the tests call: a fresh page with a per-test bridge, and recorded calls. */
  private makeLoader(html: string, openPages: Page[]): LoadArtifact {
    return async (options) => {
      const page = await this.browser.newPage();
      openPages.push(page);
      const pageErrors: string[] = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));

      const bridge = buildMockBridgeJs(options?.storage ?? {}, options?.rejectWrites ?? false);
      await page.setContent(injectBeforeArtifact(html, bridge), { waitUntil: "load" });
      await page.waitForTimeout(SmokeHarness.LOAD_SETTLE_MS);

      const calls = emptyCallLog();
      const syncCalls = async () => {
        const snapshot = (await page.evaluate("window.__forgeCalls")) as CallLog | null;
        if (snapshot) Object.assign(calls, snapshot);
      };
      const failOnPageError = () => {
        if (pageErrors.length) throw new SmokeAssertionError(`uncaught error in artifact: ${pageErrors[0]}`);
      };
      await syncCalls();

      const driver: PageDriver = {
        async textContent(selector) {
          const text = await page.textContent(selector);
          await syncCalls();
          failOnPageError();
          return text;
        },
        async click(selector) {
          await page.click(selector);
          await page.waitForTimeout(SmokeHarness.ACTION_SETTLE_MS);
          await syncCalls();
          failOnPageError();
        },
        async waitForTimeout(ms) {
          await page.waitForTimeout(ms);
          await syncCalls();
          failOnPageError();
        },
      };
      return { page: driver, calls };
    };
  }

  /** Execute the (untrusted) test source to collect its `test(...)` registrations. */
  private registerTests(source: string, sandbox: Record<string, unknown>): void {
    const context = vm.createContext({ ...sandbox, console: SILENT_CONSOLE });
    const script = new vm.Script(stripModuleImports(source), { filename: "smoke.test.js" });
    script.runInContext(context, { timeout: SmokeHarness.REGISTER_TIMEOUT_MS });
  }

  private async runTests(tests: RegisteredTest[]): Promise<Issue[]> {
    const issues: Issue[] = [];
    for (const { name, fn } of tests) {
      try {
        await withTimeout(Promise.resolve(fn()), SmokeHarness.TEST_TIMEOUT_MS, name);
      } catch (error) {
        issues.push(issue("smoke_failed", `${name}: ${message(error)}`));
      }
    }
    return issues;
  }
}

type TestFn = () => unknown | Promise<unknown>;
interface RegisteredTest { name: string; fn: TestFn; }

interface PageDriver {
  textContent(selector: string): Promise<string | null>;
  click(selector: string): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
}

type LoadArtifact = (options?: {
  storage?: Record<string, unknown>;
  rejectWrites?: boolean;
}) => Promise<{ page: PageDriver; calls: CallLog }>;

const SILENT_CONSOLE = { log() {}, info() {}, warn() {}, error() {}, debug() {} };

function issue(code: string, message: string): Issue {
  return { code, message, path: "smoke.test.js" };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Remove the harness/runner import lines so the file runs as a plain script in the vm context. */
function stripModuleImports(source: string): string {
  return source
    .replace(/^\s*import[^\n;]*;?\s*$/gm, "")
    .replace(/^\s*export\s+(?=(default\s+|const |let |var |function |class ))/gm, "");
}

async function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
