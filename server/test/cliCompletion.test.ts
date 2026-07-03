import assert from "node:assert/strict";
import { test } from "node:test";
import { extractReply } from "../src/chat/cliCompletion";

test("returns result text on a successful CLI envelope", () => {
  assert.equal(extractReply('{"is_error":false,"result":"hello"}'), "hello");
});

test("throws with the real reason when the CLI reports is_error", () => {
  const raw = '{"is_error":true,"api_error_status":429,"result":"Usage limit reached. Resets at 5am."}';
  assert.throws(() => extractReply(raw), /LLM CLI error \[status 429\]: Usage limit reached/);
});

test("throws even when is_error has no result message", () => {
  assert.throws(
    () => extractReply('{"is_error":true,"subtype":"error_during_execution"}'),
    /error_during_execution/,
  );
});

test("falls back to raw text when not the CLI envelope", () => {
  assert.equal(extractReply("plain text reply"), "plain text reply");
});
