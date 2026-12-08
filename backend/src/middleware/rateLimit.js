import rateLimit from "express-rate-limit";
import { formatRetryDuration } from "../utils/retryDuration.js";
import { logEvent } from "../utils/logger.js";

const RATE_LIMIT_ERROR = {
  success: false,
  error: {
    code: "RATE_LIMIT",
    message: "Too many requests. Please retry after the indicated time.",
  },
};

const RATE_LIMIT_EVENTS = {
  "general-api": "API_RATE_LIMITED",
  "console-bookings": "CONSOLE_BOOKING_RATE_LIMITED",
  "group-bookings": "GROUP_BOOKING_RATE_LIMITED",
  "cashfree-order": "CASHFREE_ORDER_RATE_LIMITED",
  "cashfree-verification": "CASHFREE_VERIFICATION_RATE_LIMITED",
  "tournament-registration": "TOURNAMENT_REGISTRATION_RATE_LIMITED",
};

export function createRateLimiter({ name = "api", windowMs, max, skip } = {}) {
  return rateLimit({
    windowMs,
    max,
    skip,
    standardHeaders: true,
    legacyHeaders: false,
    handler(req, res) {
      const resetTime = req.rateLimit?.resetTime;
      let message = RATE_LIMIT_ERROR.error.message;
      let retryAfterSeconds;
      if (resetTime instanceof Date) {
        retryAfterSeconds = Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000));
        res.setHeader("Retry-After", String(retryAfterSeconds));
        message = `Too many requests. Please try again in ${formatRetryDuration(retryAfterSeconds)}.`;
      }
      const event =
        name === "login"
          ? "LOGIN_RATE_LIMITED"
          : Object.prototype.hasOwnProperty.call(RATE_LIMIT_EVENTS, name)
            ? RATE_LIMIT_EVENTS[name]
            : "RATE_LIMIT_EXCEEDED";
      logEvent("warn", event, {
        limiter: name,
        max,
        windowMs,
        retryAfterSeconds,
        statusCode: 429,
      });
      return res.status(429).json({
        ...RATE_LIMIT_ERROR,
        error: { ...RATE_LIMIT_ERROR.error, message },
      });
    },
  });
}
