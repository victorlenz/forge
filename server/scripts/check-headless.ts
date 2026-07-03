import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DirectoryBundle } from "../src/workspace/ArtifactBundle";
import { HeadlessRunValidator } from "../src/validation/validators/HeadlessRunValidator";
import type { Spec } from "../src/types";

const spec: Spec = { specVersion: 1, id: "t", name: "t", type: "A", summary: "", requiredOutlets: ["storage"] };

function bundleWith(html: string): DirectoryBundle {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hr-"));
  fs.writeFileSync(path.join(dir, "artifact.html"), html);
  return new DirectoryBundle(dir);
}

async function main() {
  const validator = new HeadlessRunValidator();
  const good = fs.readFileSync(path.resolve(__dirname, "../../contract/examples/habit-counter/artifact.html"), "utf8");

  const cases: [string, string][] = [
    ["golden habit-counter (expect ok)", good],
    ["throws on load (expect runtime_error)", "<!doctype html><body><div>x</div><script>throw new Error('boom')</script></body>"],
    ["blank body (expect blank_render)", "<!doctype html><head></head><body></body>"],
  ];

  for (const [label, html] of cases) {
    const result = await validator.run({ spec, bundle: bundleWith(html), bridgeApiVersion: 1 });
    console.log(`${result.ok ? "OK  " : "FAIL"}  ${label}  ${result.ok ? "" : JSON.stringify(result.errors)}`);
  }
}

main().then(() => process.exit(0));
