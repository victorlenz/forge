import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { loadConfig } from "../src/config";

const MODEL_KEYS = ["CODEGEN_MODEL", "CHAT_MODEL"];

afterEach(() => {
  for (const key of ["DEVICE_SECRET", ...MODEL_KEYS]) delete process.env[key];
});

/** Load config with a clean slate plus the given overrides (assigning undefined to process.env
 *  would stringify to "undefined", so unset keys are deleted rather than set). */
function withEnv(env: Record<string, string>): ReturnType<typeof loadConfig> {
  for (const key of MODEL_KEYS) delete process.env[key];
  process.env.DEVICE_SECRET = "x";
  for (const [key, value] of Object.entries(env)) process.env[key] = value;
  return loadConfig();
}

test("CODEGEN_MODEL appends --model to the codegen args", () => {
  const config = withEnv({ CODEGEN_MODEL: "claude-sonnet-5" });
  const args = config.codegen.args;
  const i = args.indexOf("--model");
  assert.notEqual(i, -1, "--model is present");
  assert.equal(args[i + 1], "claude-sonnet-5");
});

test("no CODEGEN_MODEL leaves the codegen args without --model", () => {
  const config = withEnv({});
  assert.equal(config.codegen.args.includes("--model"), false);
});

test("CODEGEN_MODEL does not affect the chat args", () => {
  const config = withEnv({ CODEGEN_MODEL: "claude-sonnet-5" });
  assert.equal(config.chat.args.includes("--model"), false);
});
