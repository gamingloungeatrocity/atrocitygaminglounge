import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatRetryDuration } from "../src/utils/retryDuration.js";

describe("Rate-limit retry duration formatting", () => {
  it("formats seconds, whole minutes, and mixed durations", () => {
    assert.equal(formatRetryDuration(1), "1 second");
    assert.equal(formatRetryDuration(60), "1 minute");
    assert.equal(formatRetryDuration(61), "1 minute and 1 second");
    assert.equal(formatRetryDuration(900), "15 minutes");
  });
});
