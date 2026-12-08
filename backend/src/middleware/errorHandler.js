import { env } from "../config/supabase.js";
import { ApiError, mapDatabaseError } from "../utils/errors.js";
import { logEvent } from "../utils/logger.js";

export function notFoundHandler(req, _res, next) {
  logEvent("warn", "INVALID_ROUTE", { method: req.method });
  next(new ApiError(404, "ROUTE_NOT_FOUND", `Endpoint not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(err, _req, res, _next) {
  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({
      success: false,
      error: {
        code: "IMAGE_TOO_LARGE",
        message: "Cover images must be 10 MB or smaller.",
      },
    });
  }
  const mapped = err instanceof ApiError ? err : mapDatabaseError(err);
  if (mapped) {
    if (mapped.code === "BOOKING_CONFLICT") {
      logEvent("warn", "BOOKING_SLOT_CONFLICT", { dbCode: err?.code });
    } else if (mapped.code === "DUPLICATE_RECORD") {
      logEvent("warn", "DUPLICATE_BOOKING_PREVENTED", { dbCode: err?.code });
    } else if (!(err instanceof ApiError)) {
      logEvent("error", "DATABASE_OPERATION_FAILED", {
        statusCode: mapped.statusCode,
        errorCode: mapped.code,
        errorName: err?.name,
        dbCode: err?.code,
      });
    } else if (mapped.statusCode >= 500) {
      logEvent("error", "APPLICATION_OPERATION_FAILED", {
        statusCode: mapped.statusCode,
        errorCode: mapped.code,
        errorName: err?.name,
        dbCode: err?.code,
      });
    }
    return res.status(mapped.statusCode).json({
      success: false,
      error: {
        code: mapped.code,
        message: mapped.message,
        ...(mapped.details ? { details: mapped.details } : {}),
      },
    });
  }

  const status = err.statusCode || err.status || 500;
  logEvent(status >= 500 ? "error" : "warn", "REQUEST_FAILED", {
    statusCode: status,
    errorCode: err?.code,
    errorName: err?.name,
    dbCode: err?.code,
  });
  return res.status(status).json({
    success: false,
    error: {
      code: "INTERNAL_ERROR",
      message: env.nodeEnv === "production" ? "An unexpected server error occurred." : err.message || "Internal server error",
    },
  });
}
