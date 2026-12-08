import { getSupabaseAdmin } from "../config/supabase.js";
import { logEvent } from "../utils/logger.js";

function firstRow(data) {
  return Array.isArray(data) ? data[0] || null : data || null;
}

async function callLockoutRpc(rpcName, args) {
  try {
    const { data, error } = await getSupabaseAdmin().rpc(rpcName, args);
    if (error) throw error;
    return data;
  } catch (error) {
    logEvent("error", "SUPABASE_RPC_FAILED", {
      rpcName,
      errorCode: error?.code,
      errorName: error?.name,
    });
    throw error;
  }
}

export const accountLoginLockoutRepository = {
  async beginAttempt(accountHash, attemptToken, leaseSeconds) {
    const data = await callLockoutRpc("begin_account_login_attempt", {
      p_account_hash: accountHash,
      p_attempt_token: attemptToken,
      p_lease_seconds: leaseSeconds,
    });
    const result = firstRow(data);
    return {
      acquired: result?.attempt_acquired === true,
      lockedUntil: result?.locked_until || null,
      retryAfterSeconds: Number(result?.retry_after_seconds) || 1,
    };
  },

  async recordFailedAttempt(accountHash, attemptToken, maxFailedAttempts, cooldownSeconds) {
    const data = await callLockoutRpc("complete_account_login_failure", {
      p_account_hash: accountHash,
      p_attempt_token: attemptToken,
      p_max_failed_attempts: maxFailedAttempts,
      p_cooldown_seconds: cooldownSeconds,
    });
    return firstRow(data)?.locked_until || null;
  },

  async reset(accountHash, attemptToken) {
    await callLockoutRpc("complete_account_login_success", {
      p_account_hash: accountHash,
      p_attempt_token: attemptToken,
    });
  },

  async releaseAttempt(accountHash, attemptToken) {
    await callLockoutRpc("release_account_login_attempt", {
      p_account_hash: accountHash,
      p_attempt_token: attemptToken,
    });
  },
};
