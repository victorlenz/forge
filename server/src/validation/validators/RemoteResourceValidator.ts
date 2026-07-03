import type { Issue, ValidationResult } from "../../types";
import { ok } from "../../types";
import type { ValidationContext, Validator } from "../Validator";

/** Any http(s) URL in markup means a remote resource — forbidden; assets must be inlined or data: URIs. */
const REMOTE_URL = /(?:src|href)\s*=\s*["']\s*https?:\/\//gi;

/** Inline event-handler attributes (onclick=, onload=, …) — listeners must be attached in script. */
const INLINE_HANDLER = /\son[a-z]+\s*=\s*["']/gi;

/**
 * Keeps a Type A artifact self-contained and CSP-clean: no remote resources, no inline
 * event handlers. This is what makes "validated == running" hold — nothing is fetched at
 * runtime that wasn't reviewed.
 */
export class RemoteResourceValidator implements Validator {
  readonly name = "remote-resource";

  async run({ spec, bundle }: ValidationContext): Promise<ValidationResult> {
    if (spec.type !== "A") return ok;
    const html = await bundle.read("artifact.html");
    if (html === null) return ok;

    const errors: Issue[] = [];
    if (REMOTE_URL.test(html)) {
      errors.push({ code: "remote_resource", message: "remote src/href URL found; inline the asset or use a data: URI", path: "artifact.html" });
    }
    if (INLINE_HANDLER.test(html)) {
      errors.push({ code: "inline_handler", message: "inline on* event handler found; attach listeners in the script", path: "artifact.html" });
    }
    return errors.length ? { ok: false, errors } : ok;
  }
}
