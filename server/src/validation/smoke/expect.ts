/**
 * The `expect` half of `forge-smoke-runner`. A tiny matcher set — just what the smoke-test
 * contract documents (toBe / toEqual / toContainEqual, plus a few obvious companions and `.not`).
 * A failed matcher throws SmokeAssertionError; the harness turns that into a validation Issue.
 */

export class SmokeAssertionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SmokeAssertionError";
  }
}

/** Structural equality over JSON-shaped values (primitives, arrays, plain objects). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => deepEqual(item, b[index]));
  }

  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

function describe(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** Matchers for one actual value; `not` inverts each. */
export interface Matchers {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toContainEqual(item: unknown): void;
  toBeNull(): void;
  toBeTruthy(): void;
  toBeFalsy(): void;
  not: Omit<Matchers, "not">;
}

export function expect(actual: unknown): Matchers {
  const matchers = (negate: boolean): Omit<Matchers, "not"> => {
    const assert = (pass: boolean, message: string): void => {
      if (pass === negate) throw new SmokeAssertionError(negate ? `expected not: ${message}` : message);
    };
    return {
      toBe: (expected) => assert(Object.is(actual, expected), `expected ${describe(actual)} to be ${describe(expected)}`),
      toEqual: (expected) => assert(deepEqual(actual, expected), `expected ${describe(actual)} to equal ${describe(expected)}`),
      toContainEqual: (item) =>
        assert(
          Array.isArray(actual) && actual.some((element) => deepEqual(element, item)),
          `expected ${describe(actual)} to contain ${describe(item)}`,
        ),
      toBeNull: () => assert(actual === null, `expected ${describe(actual)} to be null`),
      toBeTruthy: () => assert(Boolean(actual), `expected ${describe(actual)} to be truthy`),
      toBeFalsy: () => assert(!actual, `expected ${describe(actual)} to be falsy`),
    };
  };
  return { ...matchers(false), not: matchers(true) };
}
