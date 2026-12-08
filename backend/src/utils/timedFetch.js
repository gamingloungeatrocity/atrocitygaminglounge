import { logEvent } from "./logger.js";

export function createTimedFetch(fetchImpl = globalThis.fetch, timeoutMs = 30_000) {
  return (input, init = {}) => {
    const controller = new AbortController();
    const callerSignal = init.signal;
    const abortFromCaller = () => controller.abort(callerSignal.reason);
    const timeout = setTimeout(() => {
      logEvent("warn", "AUTH_TIMEOUT", { timeoutMs });
      controller.abort(new Error("Supabase Auth request timed out."));
      callerSignal?.removeEventListener("abort", abortFromCaller);
    }, timeoutMs);

    if (callerSignal?.aborted) {
      abortFromCaller();
    } else {
      callerSignal?.addEventListener("abort", abortFromCaller, { once: true });
    }

    const cleanup = () => {
      clearTimeout(timeout);
      callerSignal?.removeEventListener("abort", abortFromCaller);
    };

    return Promise.resolve()
      .then(() => fetchImpl(input, { ...init, signal: controller.signal }))
      .catch((error) => {
        cleanup();
        throw error;
      })
      .finally(cleanup);
  };
}
