import rateLimit from "express-rate-limit";
import { formatRetryDuration } from "../utils/retryDuration.js";

const RATE_LIMIT_ERROR = {
  success: false,
  error: {
    code: "RATE_LIMIT",
    message: "Too many requests. Please retry after the indicated time.",
  },
};

export function createRateLimiter({ windowMs, max, skip } = {}) {
  return rateLimit({
    windowMs,
    max,
    skip,
    standardHeaders: true,
    legacyHeaders: false,
    handler(req, res) {
      const resetTime = req.rateLimit?.resetTime;
      let message = RATE_LIMIT_ERROR.error.message;
      if (resetTime instanceof Date) {
        const retryAfterSeconds = Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000));
        res.setHeader("Retry-After", String(retryAfterSeconds));
        message = `Too many requests. Please try again in ${formatRetryDuration(retryAfterSeconds)}.`;
      }
      return res.status(429).json({
        ...RATE_LIMIT_ERROR,
        error: { ...RATE_LIMIT_ERROR.error, message },
      });
    },
  });
}
