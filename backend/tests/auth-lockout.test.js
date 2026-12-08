import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { authController } from "../src/controllers/auth.controller.js";
import { authService, createLoginService } from "../src/services/auth.service.js";

const profile = {
  id: "staff-profile-id",
  email: "staff@example.com",
  role: "staff",
  is_active: true,
};

function createHarness(signInWithPassword) {
  let failedAttempts = 0;
  let lockedUntil = null;
  let activeAttemptToken = null;
  let authCalls = 0;
  let resetCount = 0;
  const hashes = [];

  const lockoutRepository = {
    async beginAttempt(accountHash, attemptToken) {
      hashes.push(accountHash);
      if (lockedUntil) {
        if (Date.parse(lockedUntil) > Date.now()) {
          return { acquired: false, lockedUntil, retryAfterSeconds: 900 };
        }
        lockedUntil = null;
        failedAttempts = 0;
      }
      if (activeAttemptToken) {
        return { acquired: false, lockedUntil: null, retryAfterSeconds: 1 };
      }
      activeAttemptToken = attemptToken;
      return { acquired: true, lockedUntil: null, retryAfterSeconds: 0 };
    },
    async recordFailedAttempt(accountHash, attemptToken, maxAttempts, cooldownSeconds) {
      hashes.push(accountHash);
      assert.equal(activeAttemptToken, attemptToken);
      failedAttempts += 1;
      if (failedAttempts >= maxAttempts) {
        lockedUntil = new Date(Date.now() + cooldownSeconds * 1000).toISOString();
      }
      activeAttemptToken = null;
    },
    async reset(accountHash, attemptToken) {
      hashes.push(accountHash);
      assert.equal(activeAttemptToken, attemptToken);
      failedAttempts = 0;
      lockedUntil = null;
      activeAttemptToken = null;
      resetCount += 1;
    },
    async releaseAttempt(accountHash, attemptToken) {
      hashes.push(accountHash);
      if (activeAttemptToken === attemptToken) activeAttemptToken = null;
    },
  };

  const login = createLoginService({
    getSupabaseAuthClient: () => ({
      auth: {
        async signInWithPassword(credentials) {
          authCalls += 1;
          return signInWithPassword(credentials);
        },
      },
    }),
    lockoutRepository,
    findStaffProfile: async () => profile,
    getLoungeSettings: async () => ({}),
    writeAuditLog: async () => {},
    accountHashSecret: "test-account-hash-secret",
  });

  return {
    login,
    get authCalls() {
      return authCalls;
    },
    get hashes() {
      return hashes;
    },
    expireLockout() {
      lockedUntil = new Date(Date.now() - 1000).toISOString();
    },
    get resetCount() {
      return resetCount;
    },
  };
}

describe("Account-based login cooldown", () => {
  it("locks an account after five invalid-credential failures", async () => {
    const harness = createHarness(async () => ({
      data: { user: null, session: null },
      error: { status: 400, code: "invalid_credentials" },
    }));

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await assert.rejects(
        harness.login({ email: " Staff@Example.com ", password: "wrongpass" }),
        (error) => error.statusCode === 401 && error.code === "INVALID_CREDENTIALS",
      );
    }

    await assert.rejects(
      harness.login({ email: "staff@example.com", password: "wrongpass" }),
      (error) =>
        error.statusCode === 429 &&
        error.code === "ACCOUNT_LOGIN_COOLDOWN" &&
        error.retryAfterSeconds > 0 &&
        /Try again in \d+ minute/.test(error.message),
    );

    assert.equal(harness.authCalls, 5);
    assert.ok(harness.hashes.every((hash) => /^[0-9a-f]{64}$/.test(hash)));
    assert.equal(new Set(harness.hashes).size, 1);
  });

  it("starts a fresh failure count after the cooldown expires", async () => {
    const harness = createHarness(async () => ({
      data: { user: null, session: null },
      error: { status: 400, code: "invalid_credentials" },
    }));

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await assert.rejects(
        harness.login({ email: profile.email, password: "wrongpass" }),
        (error) => error.statusCode === 401,
      );
    }

    harness.expireLockout();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await assert.rejects(
        harness.login({ email: profile.email, password: "wrongpass" }),
        (error) => error.statusCode === 401,
      );
    }

    await assert.rejects(
      harness.login({ email: profile.email, password: "wrongpass" }),
      (error) => error.statusCode === 429 && error.code === "ACCOUNT_LOGIN_COOLDOWN",
    );
    assert.equal(harness.authCalls, 10);
  });

  it("resets the account failure counter after valid credentials", async () => {
    let invalid = true;
    const harness = createHarness(async () => {
      if (invalid) {
        return {
          data: { user: null, session: null },
          error: { status: 400, code: "invalid_credentials" },
        };
      }
      return {
        data: {
          user: { id: "auth-user-id", email: profile.email },
          session: { access_token: "access", refresh_token: "refresh", expires_at: 123 },
        },
        error: null,
      };
    });

    await assert.rejects(
      harness.login({ email: profile.email, password: "wrongpass" }),
      (error) => error.statusCode === 401,
    );

    invalid = false;
    const result = await harness.login({ email: profile.email, password: "correctpass" });
    assert.equal(result.user.id, "auth-user-id");
    assert.equal(harness.resetCount, 1);
  });

  it("does not count non-credential Supabase errors as failed passwords", async () => {
    const harness = createHarness(async () => ({
      data: { user: null, session: null },
      error: { status: 429, code: "over_request_rate_limit" },
    }));

    await assert.rejects(
      harness.login({ email: profile.email, password: "correctpass" }),
      (error) => error.statusCode === 401,
    );

    assert.equal(harness.authCalls, 1);
    assert.equal(harness.hashes.length, 2);
  });

  it("rejects overlapping account attempts until the active attempt completes", async () => {
    let resolveAuth;
    const harness = createHarness(() => new Promise((resolve) => {
      resolveAuth = resolve;
    }));

    const firstAttempt = harness.login({ email: profile.email, password: "wrongpass" });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(harness.authCalls, 1);

    await assert.rejects(
      harness.login({ email: profile.email, password: "another-wrong-pass" }),
      (error) =>
        error.statusCode === 429 &&
        error.code === "ACCOUNT_LOGIN_IN_PROGRESS" &&
        error.retryAfterSeconds > 0,
    );
    assert.equal(harness.authCalls, 1);

    resolveAuth({
      data: { user: null, session: null },
      error: { status: 400, code: "invalid_credentials" },
    });
    await assert.rejects(
      firstAttempt,
      (error) => error.statusCode === 401 && error.code === "INVALID_CREDENTIALS",
    );
  });

  it("returns Retry-After for an account cooldown response", async () => {
    const originalLogin = authService.login;
    let capturedError;
    const responseHeaders = {};
    authService.login = async () => {
      const error = new Error("Account cooldown");
      error.code = "ACCOUNT_LOGIN_COOLDOWN";
      error.retryAfterSeconds = 600;
      throw error;
    };

    try {
      await authController.login(
        { validatedBody: {}, ip: "203.0.113.10" },
        {
          set(name, value) {
            responseHeaders[name] = value;
            return this;
          },
        },
        (error) => {
          capturedError = error;
        },
      );

      assert.equal(capturedError.code, "ACCOUNT_LOGIN_COOLDOWN");
      assert.equal(responseHeaders["Retry-After"], "600");
    } finally {
      authService.login = originalLogin;
    }
  });
});
