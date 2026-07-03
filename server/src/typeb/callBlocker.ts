import type { Issue } from "../types";

/**
 * Call-blocker (Type B) intent and its enumeration budget. The config captures block patterns
 * where 'X' is a single varying digit (0-9); the server enforces that the patterns don't expand
 * to more concrete numbers than a platform can hold. Android matches patterns per-call and never
 * enumerates, but the budget is enforced as the cross-platform contract so the same intent stays
 * portable — the pattern→matcher compilation itself happens on-device (config.json is schema-
 * locked, so compiled fields can't ride in the bundle), and iOS list enumeration ships with iOS.
 */

export interface CallBlockerRule {
  pattern: string;
  label?: string;
}

export interface CallBlockerConfig {
  configVersion: number;
  rules: CallBlockerRule[];
}

/**
 * iOS Call Directory entry budget. PRD §6/§10 leave the exact number open, so this is a
 * conservative placeholder (UNVERIFIED): 10^5 = up to five wildcard digits, matching the PRD's
 * "a few varying digits is fine" while rejecting the pathological "10^8 numbers is impossible".
 */
export const MAX_ENUMERATED_NUMBERS = 100_000;

/** Concrete numbers one pattern expands to: 10^(count of 'X' wildcards). */
export function patternEnumeration(pattern: string): number {
  return Math.pow(10, countWildcards(pattern));
}

/** Concrete numbers the whole config expands to, summed across its rules. */
export function enumeratedCount(config: CallBlockerConfig): number {
  return config.rules.reduce((total, rule) => total + patternEnumeration(rule.pattern), 0);
}

/** The budget violation for a config, or null when it fits. */
export function overBudgetIssue(config: CallBlockerConfig): Issue | null {
  const total = enumeratedCount(config);
  if (total <= MAX_ENUMERATED_NUMBERS) return null;
  return {
    code: "enumeration_over_budget",
    message:
      `call-blocker patterns expand to ${total.toLocaleString()} numbers, ` +
      `over the ${MAX_ENUMERATED_NUMBERS.toLocaleString()} limit — use fewer wildcard (X) digits`,
    path: "config.json",
  };
}

function countWildcards(pattern: string): number {
  let count = 0;
  for (const character of pattern) if (character === "X") count += 1;
  return count;
}
