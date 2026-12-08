import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import express from "express";
import { createApp } from "../src/server.js";
import { formatRetryDuration } from "../src/utils/retryDuration.js";

let app;
let server;
let baseUrl;

function listen(expressApp) {
  return new Promise((resolve) => {
    const listener = expressApp.listen(0, () => {
      const { port } = listener.address();
      resolve({ listener, url: `http://127.0.0.1:${port}` });
    });
  });
}

function close(listener) {
  return new Promise((resolve, reject) => {
    listener.close((error) => (error ? reject(error) : resolve()));
  });
}

async function post(path, body = {}) {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function assertLimit(path, max) {
  for (let count = 0; count < max; count += 1) {
    const response = await post(path);
    assert.notEqual(response.status, 429, `${path} request ${count + 1} should be within the limit`);
    await response.arrayBuffer();
  }
  const limited = await post(path);
  assert.equal(limited.status, 429, `${path} should be rate limited after ${max} requests`);
  const retryAfter = Number(limited.headers.get("retry-after"));
  assert.ok(retryAfter > 0, "429 responses should include Retry-After");
  assert.deepEqual(await limited.json(), {
    success: false,
    error: {
      code: "RATE_LIMIT",
      message: `Too many requests. Please try again in ${formatRetryDuration(retryAfter)}.`,
    },
  });
}

describe("API rate limits", () => {
  before(async () => {
    app = createApp();
    app.get("/__test/client-ip", (req, res) => res.json({ ip: req.ip }));
    const started = await listen(app);
    server = started.listener;
    baseUrl = started.url;
  });

  after(async () => {
    await close(server);
  });

  it("uses three trusted proxy hops and ignores spoofed addresses before the forwarded client IP", async () => {
    assert.equal(app.get("trust proxy"), 3);
    const proxyApp = express();
    proxyApp.set("trust proxy", 3);
    proxyApp.get("/", (req, res) => res.json({ ip: req.ip, ips: req.ips }));
    const started = await listen(proxyApp);
    try {
      const normalResponse = await fetch(started.url, {
        headers: {
          "X-Forwarded-For": "223.237.190.116, 172.68.175.120, 10.28.242.133",
        },
      });
      assert.equal(normalResponse.status, 200);
      assert.deepEqual(await normalResponse.json(), {
        ip: "223.237.190.116",
        ips: ["223.237.190.116", "172.68.175.120", "10.28.242.133"],
      });

      const spoofedResponse = await fetch(started.url, {
        headers: {
          "X-Forwarded-For": "198.51.100.99, 223.237.190.116, 172.68.175.120, 10.28.242.133",
        },
      });
      assert.equal(spoofedResponse.status, 200);
      assert.deepEqual(await spoofedResponse.json(), {
        ip: "223.237.190.116",
        ips: ["223.237.190.116", "172.68.175.120", "10.28.242.133"],
      });
    } finally {
      await close(started.listener);
    }
  });

  it("applies the route limits and keeps Cashfree order and verification counters independent", async () => {
    for (let count = 0; count < 5; count += 1) {
      const response = await post("/api/payments/cashfree/order");
      assert.equal(response.status, 400);
      await response.arrayBuffer();
    }

    for (let count = 0; count < 20; count += 1) {
      const response = await post("/api/payments/cashfree/verify");
      assert.equal(response.status, 400);
      await response.arrayBuffer();
    }

    for (const [path, limit] of [
      ["/api/payments/cashfree/order", 5],
      ["/api/payments/cashfree/verify", 20],
    ]) {
      const limited = await post(path);
      assert.equal(limited.status, 429, `${path} should have its independent ${limit}-request limit`);
      const retryAfter = Number(limited.headers.get("retry-after"));
      assert.ok(retryAfter > 0);
      assert.deepEqual(await limited.json(), {
        success: false,
        error: {
          code: "RATE_LIMIT",
          message: `Too many requests. Please try again in ${formatRetryDuration(retryAfter)}.`,
        },
      });
    }

    await assertLimit("/api/bookings", 10);
    await assertLimit("/api/group-bookings", 5);
    await assertLimit("/api/auth/login", 20);
    await assertLimit("/api/tournaments/2d7f0f8e-b581-4efb-9dad-c1b31e4d27a3/register", 5);
  });

  it("does not apply the API or payment route limits to Cashfree webhook processing", async () => {
    let response;
    for (let count = 0; count < 301; count += 1) {
      response = await post("/api/payments/cashfree/webhook");
      assert.notEqual(response.status, 429, `webhook request ${count + 1} must not be rate limited`);
      await response.arrayBuffer();
    }
    assert.ok([400, 503].includes(response.status), "an unsigned local webhook should still be rejected by signature/config validation");
  });

  it("limits general API requests to 300 per 15 minutes", async () => {
    const started = await listen(createApp());
    try {
      for (let count = 0; count < 300; count += 1) {
        const response = await fetch(`${started.url}/api/health`);
        assert.equal(response.status, 200);
        await response.arrayBuffer();
      }
      const limited = await fetch(`${started.url}/api/health`);
      assert.equal(limited.status, 429);
      const retryAfter = Number(limited.headers.get("retry-after"));
      assert.ok(retryAfter > 0);
      assert.deepEqual(await limited.json(), {
        success: false,
        error: {
          code: "RATE_LIMIT",
          message: `Too many requests. Please try again in ${formatRetryDuration(retryAfter)}.`,
        },
      });
    } finally {
      await close(started.listener);
    }
  });
});
