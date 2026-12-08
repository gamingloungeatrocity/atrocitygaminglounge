import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { logEvent } from "../src/utils/logger.js";

describe("Structured event logging", () => {
  it("omits credentials and unknown fields", () => {
    const originalInfo = console.info;
    let output;
    console.info = (message) => {
      output = message;
    };

    try {
      logEvent("info", "LOGIN_FAILED", {
        portal: "staff",
        failedAttempts: 3,
        password: "must-not-appear",
        accountHash: "must-not-appear",
        accessToken: "must-not-appear",
      });
    } finally {
      console.info = originalInfo;
    }

    const entry = JSON.parse(output);
    assert.equal(entry.event, "LOGIN_FAILED");
    assert.equal(entry.portal, "staff");
    assert.equal(entry.failedAttempts, 3);
    assert.equal("password" in entry, false);
    assert.equal("accountHash" in entry, false);
    assert.equal("accessToken" in entry, false);
  });

  it("filters identifying values even when supplied through an allowed field", () => {
    const originalWarn = console.warn;
    let output;
    console.warn = (message) => {
      output = message;
    };

    try {
      logEvent("warn", "CASHFREE_WEBHOOK_RECEIVED", {
        eventType: "a".repeat(64),
        errorCode: "a".repeat(64),
        requestId: 123456789012,
      });
    } finally {
      console.warn = originalWarn;
    }

    const entry = JSON.parse(output);
    assert.equal("eventType" in entry, false);
    assert.equal("errorCode" in entry, false);
    assert.equal("requestId" in entry, false);
  });

  it("does not propagate output sink failures", () => {
    const originalInfo = console.info;
    const originalStderrWrite = process.stderr.write;
    console.info = () => {
      throw new Error("primary sink unavailable");
    };
    process.stderr.write = () => {
      throw new Error("fallback sink unavailable");
    };

    try {
      assert.doesNotThrow(() => logEvent("info", "LOGIN_FAILED", { portal: "staff" }));
    } finally {
      console.info = originalInfo;
      process.stderr.write = originalStderrWrite;
    }
  });
});
