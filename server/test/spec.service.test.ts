import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import type { ChatMessage } from "../src/chat/ChatProvider";
import { SpecService, extractJsonObject } from "../src/spec/SpecService";
import type { SpecSynthesizer } from "../src/spec/SpecSynthesizer";
import type { Issue } from "../src/types";
import { SchemaSet } from "../src/validation/SchemaSet";

const schemas = SchemaSet.load(path.resolve(__dirname, "../../contract"));
const MAX_REPAIR = 2; // 3 attempts total
const conversation: ChatMessage[] = [{ role: "user", content: "a water tracker" }];

const VALID_SPEC =
  '{"specVersion":1,"id":"water-tracker","name":"Water Tracker","type":"A","summary":"Count glasses of water per day.","requiredOutlets":["storage"]}';

/** A synthesizer that replays a fixed list of responses and records the repair errors it was fed. */
class QueuedSynthesizer implements SpecSynthesizer {
  readonly name = "queued";
  readonly priorErrorsSeen: (Issue[] | undefined)[] = [];
  private index = 0;

  constructor(private readonly responses: string[]) {}

  async synthesize(_messages: ChatMessage[], priorErrors?: Issue[]): Promise<string> {
    this.priorErrorsSeen.push(priorErrors);
    const response = this.responses[Math.min(this.index, this.responses.length - 1)]!;
    this.index++;
    return response;
  }
}

function service(...responses: string[]): { svc: SpecService; synth: QueuedSynthesizer } {
  const synth = new QueuedSynthesizer(responses);
  return { svc: new SpecService(synth, schemas, MAX_REPAIR), synth };
}

test("returns a valid spec on the first try", async () => {
  const { svc } = service(VALID_SPEC);
  const outcome = await svc.synthesize(conversation);
  assert.ok(outcome.ok);
  assert.equal(outcome.attempts, 1);
  assert.equal(outcome.spec.id, "water-tracker");
  assert.deepEqual(outcome.spec.requiredOutlets, ["storage"]);
});

test("extracts JSON from a ```json fence", async () => {
  const { svc } = service("```json\n" + VALID_SPEC + "\n```");
  const outcome = await svc.synthesize(conversation);
  assert.ok(outcome.ok);
});

test("extracts JSON embedded in prose", async () => {
  const { svc } = service(`Sure! Here is the spec: ${VALID_SPEC} Hope it helps.`);
  const outcome = await svc.synthesize(conversation);
  assert.ok(outcome.ok);
});

test("repairs an invalid first attempt and feeds errors back", async () => {
  const { svc, synth } = service("{}", VALID_SPEC);
  const outcome = await svc.synthesize(conversation);
  assert.ok(outcome.ok);
  assert.equal(outcome.attempts, 2);
  assert.equal(synth.priorErrorsSeen[0], undefined, "first attempt sees no prior errors");
  assert.ok((synth.priorErrorsSeen[1]?.length ?? 0) > 0, "repair attempt is told what was wrong");
});

test("gives up after the attempt budget when never valid", async () => {
  const { svc } = service("{}");
  const outcome = await svc.synthesize(conversation);
  assert.equal(outcome.ok, false);
  if (!outcome.ok) {
    assert.equal(outcome.attempts, MAX_REPAIR + 1);
    assert.ok(outcome.errors.length > 0);
  }
});

test("reports non-JSON output as a spec_not_json error", async () => {
  const { svc } = service("I could not produce a spec.");
  const outcome = await svc.synthesize(conversation);
  assert.equal(outcome.ok, false);
  if (!outcome.ok) assert.ok(outcome.errors.some((e) => e.code === "spec_not_json"));
});

test("stops immediately with the model's reason when it declares the app unbuildable", async () => {
  const { svc, synth } = service('{"unbuildable":"Describe the app you want first."}', VALID_SPEC);
  const outcome = await svc.synthesize(conversation);
  assert.equal(outcome.ok, false);
  if (!outcome.ok) {
    assert.equal(outcome.attempts, 1, "no repair attempts after a deliberate refusal");
    assert.deepEqual(outcome.errors, [
      { code: "spec_unbuildable", message: "Describe the app you want first." },
    ]);
  }
  assert.equal(synth.priorErrorsSeen.length, 1, "synthesizer called exactly once");
});

test("extracts JSON from prose containing an incidental brace before it", async () => {
  const { svc } = service(`Here's the spec {note: as approved}: ${VALID_SPEC}`);
  const outcome = await svc.synthesize(conversation);
  assert.ok(outcome.ok);
});

test("extractJsonObject rejects arrays and non-objects", () => {
  assert.equal(extractJsonObject("[1,2,3]"), null);
  assert.equal(extractJsonObject("42"), null);
  assert.deepEqual(extractJsonObject('{"a":1}'), { a: 1 });
});
