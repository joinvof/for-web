import { describe, expect, it } from "vitest";

import { MAX_REASON, withReason } from "./auditReason";

const sent = (reason: string) =>
  withReason(reason).headers?.["X-Audit-Log-Reason"];

describe("withReason", () => {
  it("makes what phones type safe for a header", () => {
    expect(sent("Didn’t stop — “DM me”…\nJosé 😡")).toBe(
      `Didn't stop - "DM me"... Jose`,
    );
    expect(() => new Headers(withReason("Ünï 😀 ok").headers)).not.toThrow();
  });

  it("is short enough, and left out when empty", () => {
    expect(sent("x".repeat(900))).toHaveLength(MAX_REASON);
    expect(withReason(" 😀 ")).toEqual({});
  });
});
