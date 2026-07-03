import type { Issue, ValidationResult } from "../../types";
import { ok } from "../../types";
import type { ValidationContext, Validator } from "../Validator";

/**
 * JS APIs a Type A artifact may not use: any direct network path, and any dynamic code
 * execution. External API access must go through forge.http instead (see AGENTS.md).
 */
const FORBIDDEN: { code: string; pattern: RegExp; reason: string }[] = [
  { code: "direct_network", pattern: /\bfetch\s*\(/, reason: "fetch() — use forge.http.call instead" },
  { code: "direct_network", pattern: /\bXMLHttpRequest\b/, reason: "XMLHttpRequest — use forge.http.call instead" },
  { code: "direct_network", pattern: /\bWebSocket\b/, reason: "WebSocket is not allowed" },
  { code: "direct_network", pattern: /\bEventSource\b/, reason: "EventSource is not allowed" },
  { code: "direct_network", pattern: /\bsendBeacon\s*\(/, reason: "navigator.sendBeacon is not allowed" },
  { code: "dynamic_code", pattern: /\beval\s*\(/, reason: "eval() is not allowed" },
  { code: "dynamic_code", pattern: /\bnew\s+Function\s*\(/, reason: "new Function() is not allowed" },
  { code: "dynamic_code", pattern: /\bimport\s*\(/, reason: "dynamic import() is not allowed" },
  { code: "dynamic_code", pattern: /\bimportScripts\s*\(/, reason: "importScripts is not allowed" },
  { code: "dynamic_code", pattern: /^\s*import\s.+from\s/m, reason: "ES module import is not allowed" },
];

/**
 * Heuristic source scan for forbidden APIs. Fast and strict, but regex-based; TODO harden
 * with a real JS parse (acorn) so string/comment occurrences don't false-positive and
 * obfuscated calls can't slip through. The WebView CSP is the actual runtime guarantee;
 * this catches problems before shipping.
 */
export class ForbiddenApiValidator implements Validator {
  readonly name = "forbidden-api";

  async run({ spec, bundle }: ValidationContext): Promise<ValidationResult> {
    if (spec.type !== "A") return ok;
    const html = await bundle.read("artifact.html");
    if (html === null) return ok;

    const errors: Issue[] = [];
    for (const rule of FORBIDDEN) {
      if (rule.pattern.test(html)) {
        errors.push({ code: rule.code, message: `forbidden API: ${rule.reason}`, path: "artifact.html" });
      }
    }
    return errors.length ? { ok: false, errors } : ok;
  }
}
