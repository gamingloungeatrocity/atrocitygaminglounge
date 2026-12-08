import "dotenv/config";
import { getSupabaseAdmin } from "../config/supabase.js";
import { logEvent } from "../utils/logger.js";

/**
 * Creates the initial Admin user in Supabase Auth + `staff_profiles`
 * using credentials supplied via environment variables (never hardcoded!).
 *
 * Usage:
 *   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=StrongPassword123! ADMIN_FULL_NAME="Owner" npm run seed:admin
 */
async function main() {
  const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "";
  const fullName = (process.env.ADMIN_FULL_NAME || "Lounge Administrator").trim();

  if (!email || password.length < 8) {
    logEvent("error", "ADMIN_SEED_CONFIGURATION_INVALID");
    process.exit(1);
  }

  const supabase = getSupabaseAdmin();

  const { data: existingProfile } = await supabase
    .from("staff_profiles")
    .select("*")
    .eq("email", email)
    .maybeSingle();

  if (existingProfile) {
    logEvent("info", "ADMIN_SEED_PROFILE_EXISTS");
    process.exit(0);
  }

  const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName, role: "admin" },
  });

  if (authErr || !authData?.user) {
    logEvent("error", "ADMIN_SEED_AUTH_USER_CREATE_FAILED", {
      errorCode: authErr?.code,
      errorName: authErr?.name,
    });
    process.exit(1);
  }

  const { error: profErr } = await supabase.from("staff_profiles").insert({
    auth_user_id: authData.user.id,
    full_name: fullName,
    email,
    role: "admin",
    is_active: true,
  });

  if (profErr) {
    logEvent("error", "ADMIN_SEED_PROFILE_INSERT_FAILED", {
      errorCode: profErr.code,
      errorName: profErr.name,
    });
    await supabase.auth.admin.deleteUser(authData.user.id);
    process.exit(1);
  }

  logEvent("info", "ADMIN_SEED_COMPLETED");
}

main().catch((err) => {
  logEvent("error", "ADMIN_SEED_FAILED", {
    errorCode: err?.code,
    errorName: err?.name,
  });
  process.exit(1);
});
