const SAFE_FIELDS = new Set([
  "apiVersion",
  "bookingStatus",
  "bookingType",
  "cashfreeConfigured",
  "client",
  "dbCode",
  "environment",
  "endpoint",
  "errorCode",
  "errorName",
  "eventType",
  "failedAttempts",
  "limiter",
  "max",
  "method",
  "nodeEnv",
  "operation",
  "paymentStatus",
  "port",
  "portal",
  "requestId",
  "reason",
  "retryAfterSeconds",
  "rpcName",
  "service",
  "statusCode",
  "supabaseConfigured",
  "timeoutMs",
  "windowMs",
]);

const SAFE_BOOLEAN_FIELDS = new Set(["cashfreeConfigured", "supabaseConfigured"]);
const SAFE_NUMBER_FIELDS = new Set([
  "failedAttempts",
  "max",
  "port",
  "retryAfterSeconds",
  "statusCode",
  "timeoutMs",
  "windowMs",
]);
const SAFE_WEBHOOK_EVENT_TYPES = new Set(["PAYMENT_SUCCESS_WEBHOOK", "PAYMENT_FAILED_WEBHOOK"]);

function safeValue(key, value) {
  if (typeof value === "boolean" && SAFE_BOOLEAN_FIELDS.has(key)) {
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value) && SAFE_NUMBER_FIELDS.has(key)) {
    return value;
  }
  if (typeof value !== "string" || !/^[a-zA-Z0-9_.:/ -]{1,100}$/.test(value)) {
    return undefined;
  }
  if (
    /^[a-f0-9]{32,64}$/i.test(value) ||
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(value) ||
    /\b\d{10,15}\b/.test(value) ||
    /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\./.test(value)
  ) {
    return undefined;
  }
  if (key === "eventType" && !SAFE_WEBHOOK_EVENT_TYPES.has(value)) return undefined;
  if (key === "errorCode" && !/^[a-z][a-z0-9_-]{0,49}$/i.test(value)) return undefined;
  if (key === "requestId" && !/^[a-zA-Z0-9_-]{1,100}$/.test(value)) return undefined;
  return value;
}

export function logEvent(level, event, details = {}) {
  if (!["info", "warn", "error", "debug"].includes(level) || !/^[A-Z0-9_]{1,64}$/.test(event)) {
    throw new TypeError("Invalid structured log level or event name.");
  }

  const entry = {
    timestamp: new Date().toISOString(),
    level: level.toUpperCase(),
    event,
  };

  for (const [key, value] of Object.entries(details)) {
    if (SAFE_FIELDS.has(key)) {
      const safe = safeValue(key, value);
      if (safe !== undefined) entry[key] = safe;
    }
  }

  const serialized = JSON.stringify(entry);
  try {
    console[level](serialized);
  } catch {
    try {
      process.stderr.write(`${serialized}\n`);
    } catch {
      // Logging is best-effort and must not interrupt application operations.
    }
  }
}
