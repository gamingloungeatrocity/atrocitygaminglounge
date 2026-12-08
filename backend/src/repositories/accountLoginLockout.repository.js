import { getSupabaseAdmin } from "../config/supabase.js";

function firstRow(data) {
  return Array.isArray(data) ? data[0] || null : data || null;
}

export const accountLoginLockoutRepository = {
  async beginAttempt(accountHash, attemptToken, leaseSeconds) {
    const { data, error } = await getSupabaseAdmin().rpc("begin_account_login_attempt", {
      p_account_hash: accountHash,
      p_attempt_token: attemptToken,
      p_lease_seconds: leaseSeconds,
    });
    if (error) throw error;
    const result = firstRow(data);
    return {
      acquired: result?.attempt_acquired === true,
      lockedUntil: result?.locked_until || null,
      retryAfterSeconds: Number(result?.retry_after_seconds) || 1,
    };
  },

  async recordFailedAttempt(accountHash, attemptToken, maxFailedAttempts, cooldownSeconds) {
    const { data, error } = await getSupabaseAdmin().rpc("complete_account_login_failure", {
      p_account_hash: accountHash,
      p_attempt_token: attemptToken,
      p_max_failed_attempts: maxFailedAttempts,
      p_cooldown_seconds: cooldownSeconds,
    });
    if (error) throw error;
    return firstRow(data)?.locked_until || null;
  },

  async reset(accountHash, attemptToken) {
    const { error } = await getSupabaseAdmin().rpc("complete_account_login_success", {
      p_account_hash: accountHash,
      p_attempt_token: attemptToken,
    });
    if (error) throw error;
  },

  async releaseAttempt(accountHash, attemptToken) {
    const { error } = await getSupabaseAdmin().rpc("release_account_login_attempt", {
      p_account_hash: accountHash,
      p_attempt_token: attemptToken,
    });
    if (error) throw error;
  },
};
