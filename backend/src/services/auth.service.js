import { createHmac, randomUUID } from "node:crypto";
import { env, getSupabaseAdmin, getSupabaseAuth } from "../config/supabase.js";
import { LOGIN_ATTEMPT_LEASE_SECONDS } from "../config/authTiming.js";
import { settingsRepository } from "../repositories/settings.repository.js";
import { staffRepository } from "../repositories/staff.repository.js";
import { accountLoginLockoutRepository } from "../repositories/accountLoginLockout.repository.js";
import { recordAuditLog } from "../utils/audit.js";
import { ApiError } from "../utils/errors.js";
import { formatRetryDuration } from "../utils/retryDuration.js";

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOGIN_COOLDOWN_SECONDS = 15 * 60;

function createLoginCooldownError(lockedUntil) {
  const retryAfterSeconds = Math.ceil((Date.parse(lockedUntil) - Date.now()) / 1000);
  if (!Number.isFinite(retryAfterSeconds)) {
    throw new Error("Invalid account login cooldown timestamp returned by the database.");
  }

  const error = new ApiError(
    429,
    "ACCOUNT_LOGIN_COOLDOWN",
    `Too many failed sign-in attempts. Try again in ${formatRetryDuration(retryAfterSeconds)}.`,
  );
  error.retryAfterSeconds = Math.max(1, retryAfterSeconds);
  return error;
}

function createLoginInProgressError(retryAfterSeconds) {
  const error = new ApiError(
    429,
    "ACCOUNT_LOGIN_IN_PROGRESS",
    `A sign-in attempt for this account is already being processed. Try again in ${formatRetryDuration(retryAfterSeconds)}.`,
  );
  error.retryAfterSeconds = Math.max(1, retryAfterSeconds || 1);
  return error;
}

export function createLoginService({
  getSupabaseAuthClient = getSupabaseAuth,
  lockoutRepository = accountLoginLockoutRepository,
  findStaffProfile = staffRepository.findByAuthUserId,
  getLoungeSettings = settingsRepository.get,
  writeAuditLog = recordAuditLog,
  accountHashSecret,
} = {}) {
  const hashSecret = accountHashSecret ?? env.supabaseSecretKey;

  return async function login({ email, password, portal, ipAddress }) {
    if (!hashSecret) {
      throw new ApiError(503, "AUTH_LOCKOUT_NOT_CONFIGURED", "Account login protection is not configured.");
    }

    const normalizedEmail = email.trim().toLowerCase();
    const accountHash = createHmac("sha256", hashSecret).update(normalizedEmail).digest("hex");
    const attemptToken = randomUUID();
    const attempt = await lockoutRepository.beginAttempt(
      accountHash,
      attemptToken,
      LOGIN_ATTEMPT_LEASE_SECONDS,
    );
    if (attempt.lockedUntil) throw createLoginCooldownError(attempt.lockedUntil);
    if (!attempt.acquired) throw createLoginInProgressError(attempt.retryAfterSeconds);

    let attemptCompleted = false;
    let data;
    let error;
    try {
      const supabaseAuth = getSupabaseAuthClient();
      ({ data, error } = await supabaseAuth.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      }));

      if (error || !data?.user || !data?.session) {
        const invalidCredentials =
          (!error && (!data?.user || !data?.session)) ||
          (error?.status === 400 && error?.code === "invalid_credentials");
        if (invalidCredentials) {
          await lockoutRepository.recordFailedAttempt(
            accountHash,
            attemptToken,
            MAX_FAILED_LOGIN_ATTEMPTS,
            LOGIN_COOLDOWN_SECONDS,
          );
        } else {
          await lockoutRepository.releaseAttempt(accountHash, attemptToken);
        }
        attemptCompleted = true;
        throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
      }

      await lockoutRepository.reset(accountHash, attemptToken);
      attemptCompleted = true;
    } catch (loginError) {
      if (!attemptCompleted) {
        await lockoutRepository.releaseAttempt(accountHash, attemptToken);
      }
      throw loginError;
    }

    const profile = await findStaffProfile(data.user.id);
    if (!profile) {
      throw new ApiError(403, "NO_STAFF_PROFILE", "This account does not have dashboard access.");
    }
    if (!profile.is_active) {
      throw new ApiError(403, "ACCOUNT_DEACTIVATED", "Your account has been deactivated. Contact an administrator.");
    }

    if (portal === "admin" && profile.role !== "admin") {
      throw new ApiError(403, "ADMIN_ONLY", "Access denied. Only administrators can access the Admin Dashboard.");
    }

    const settings = await getLoungeSettings();

    await writeAuditLog({
      actorId: profile.id,
      actorEmail: profile.email,
      actorRole: profile.role,
      action: "LOGIN",
      entityType: "auth",
      entityId: profile.id,
      details: { portal: portal || profile.role },
      ipAddress,
    });

    return {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at,
      user: {
        id: data.user.id,
        email: data.user.email,
      },
      profile,
      permissions: buildEffectivePermissions(profile, settings),
    };
  };
}

export const authService = {
  login: createLoginService(),

  async logout({ token, profile, ipAddress }) {
    if (token) {
      try {
        await getSupabaseAdmin().auth.admin.signOut(token);
      } catch {
        // Token may already be expired; proceed cleanly
      }
    }
    if (profile) {
      await recordAuditLog({
        actorId: profile.id,
        actorEmail: profile.email,
        actorRole: profile.role,
        action: "LOGOUT",
        entityType: "auth",
        entityId: profile.id,
        ipAddress,
      });
    }
    return { loggedOut: true };
  },

  async me({ user, profile, settings }) {
    return {
      user: { id: user.id, email: user.email },
      profile,
      permissions: buildEffectivePermissions(profile, settings),
    };
  },
};

export function buildEffectivePermissions(profile, settings = {}) {
  const isAdmin = profile.role === "admin";
  return {
    canAccessAdmin: isAdmin,
    canAccessStaff: isAdmin || profile.role === "staff",
    canApproveGroupBookings: isAdmin || Boolean(settings.staff_can_approve_group_bookings),
    canCancelBookings: isAdmin || Boolean(settings.staff_can_cancel_bookings),
    canUpdateConsoleStatus: isAdmin || Boolean(settings.staff_can_update_console_status),
    canManageTournaments: isAdmin || Boolean(settings.staff_can_manage_tournaments),
    canManagePricing: isAdmin,
    canManageStaff: isAdmin,
    canModifySettings: isAdmin,
  };
}
