export const LOGIN_ATTEMPT_LEASE_SECONDS = 300;
export const SUPABASE_AUTH_REQUEST_TIMEOUT_MS = 30_000;

if (SUPABASE_AUTH_REQUEST_TIMEOUT_MS >= LOGIN_ATTEMPT_LEASE_SECONDS * 1000) {
  throw new Error("Supabase Auth request timeout must be shorter than the account login attempt lease.");
}
