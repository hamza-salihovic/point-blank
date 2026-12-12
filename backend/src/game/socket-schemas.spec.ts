import { durationMsSchema, turnNumberSchema } from "@pointblank/shared";
import { describe, expect, it } from "vitest";

// The two number shapes the #78 turn clock puts on the wire
describe("turnNumberSchema", () => {
  it.each([1, 2, 1_000])("accepts turn %d", (turn) => {
    expect(turnNumberSchema.safeParse(turn).success).toBe(true);
  });

  it.each([0, -1, 1.5])("refuses turn %d: turns count from 1", (turn) => {
    expect(turnNumberSchema.safeParse(turn).success).toBe(false);
  });
});

describe("durationMsSchema", () => {
  it.each([0, 1, 45_000])("accepts %d ms", (ms) => {
    expect(durationMsSchema.safeParse(ms).success).toBe(true);
  });

  it.each([-1, 0.5])("refuses %d ms: whole milliseconds, never negative", (ms) => {
    expect(durationMsSchema.safeParse(ms).success).toBe(false);
  });
});
