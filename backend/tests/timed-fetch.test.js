import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LOGIN_ATTEMPT_LEASE_SECONDS,
  SUPABASE_AUTH_REQUEST_TIMEOUT_MS,
} from "../src/config/authTiming.js";
import { createTimedFetch } from "../src/utils/timedFetch.js";

describe("Supabase Auth fetch timeout", () => {
  it("expires before the account login lease", () => {
    assert.ok(SUPABASE_AUTH_REQUEST_TIMEOUT_MS < LOGIN_ATTEMPT_LEASE_SECONDS * 1000);
  });

  it("aborts a request that outlives the configured timeout", async () => {
    const timedFetch = createTimedFetch(
      (_input, { signal }) =>
        new Promise((resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        }),
      5,
    );

    await assert.rejects(timedFetch("https://supabase.example/auth"), /timed out/);
  });

  it("preserves caller cancellation", async () => {
    const caller = new AbortController();
    const timedFetch = createTimedFetch(
      (_input, { signal }) =>
        new Promise((resolve, reject) => {
          if (signal.aborted) {
            reject(signal.reason);
            return;
          }
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        }),
      1000,
    );

    const request = timedFetch("https://supabase.example/auth", { signal: caller.signal });
    caller.abort(new Error("Caller cancelled."));
    await assert.rejects(request, /Caller cancelled/);
  });

  it("does not report a timeout after a successful response", async () => {
    const originalWarn = console.warn;
    const warnings = [];
    console.warn = (message) => warnings.push(message);

    try {
      const timedFetch = createTimedFetch(async () => new Response(null, { status: 204 }), 5);
      const response = await timedFetch("https://supabase.example/auth");
      assert.equal(response.status, 204);
      await new Promise((resolve) => setTimeout(resolve, 15));
      assert.deepEqual(warnings, []);
    } finally {
      console.warn = originalWarn;
    }
  });
});
