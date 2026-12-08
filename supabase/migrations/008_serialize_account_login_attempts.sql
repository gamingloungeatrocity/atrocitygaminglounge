ALTER TABLE public.account_login_lockouts
  ADD COLUMN IF NOT EXISTS attempt_token uuid,
  ADD COLUMN IF NOT EXISTS attempt_started_at timestamptz;

CREATE OR REPLACE FUNCTION public.begin_account_login_attempt(
  p_account_hash text,
  p_attempt_token uuid,
  p_lease_seconds integer
)
RETURNS TABLE (
  attempt_acquired boolean,
  locked_until timestamptz,
  retry_after_seconds integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_state public.account_login_lockouts%ROWTYPE;
  v_now timestamptz;
  v_lease_until timestamptz;
BEGIN
  IF p_account_hash IS NULL OR p_account_hash !~ '^[0-9a-f]{64}$'
     OR p_attempt_token IS NULL OR p_lease_seconds < 1 OR p_lease_seconds > 900 THEN
    RAISE EXCEPTION 'Invalid account login attempt parameters' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.account_login_lockouts (account_hash)
  VALUES (p_account_hash)
  ON CONFLICT (account_hash) DO NOTHING;

  SELECT lockout.*
  INTO v_state
  FROM public.account_login_lockouts AS lockout
  WHERE lockout.account_hash = p_account_hash
  FOR UPDATE;

  v_now := pg_catalog.clock_timestamp();

  IF v_state.locked_until > v_now THEN
    RETURN QUERY SELECT
      false,
      v_state.locked_until,
      GREATEST(1, pg_catalog.ceil(pg_catalog.date_part('epoch', v_state.locked_until - v_now))::integer);
    RETURN;
  END IF;

  IF v_state.attempt_token IS NOT NULL AND v_state.attempt_started_at IS NOT NULL THEN
    v_lease_until := v_state.attempt_started_at
      + pg_catalog.make_interval(secs => p_lease_seconds);
    IF v_lease_until > v_now THEN
      RETURN QUERY SELECT
        false,
        NULL::timestamptz,
        GREATEST(1, pg_catalog.ceil(pg_catalog.date_part('epoch', v_lease_until - v_now))::integer);
      RETURN;
    END IF;
  END IF;

  UPDATE public.account_login_lockouts AS lockout
  SET failed_attempts = CASE
        WHEN lockout.locked_until IS NOT NULL AND lockout.locked_until <= v_now THEN 0
        ELSE lockout.failed_attempts
      END,
      locked_until = NULL,
      attempt_token = p_attempt_token,
      attempt_started_at = v_now,
      updated_at = v_now
  WHERE lockout.account_hash = p_account_hash;

  RETURN QUERY SELECT true, NULL::timestamptz, 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_account_login_failure(
  p_account_hash text,
  p_attempt_token uuid,
  p_max_failed_attempts integer,
  p_cooldown_seconds integer
)
RETURNS TABLE (locked_until timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_locked_until timestamptz;
  v_now timestamptz;
BEGIN
  IF p_account_hash IS NULL OR p_account_hash !~ '^[0-9a-f]{64}$'
     OR p_attempt_token IS NULL
     OR p_max_failed_attempts < 1 OR p_max_failed_attempts > 20
     OR p_cooldown_seconds < 1 OR p_cooldown_seconds > 86400 THEN
    RAISE EXCEPTION 'Invalid account lockout parameters' USING ERRCODE = '22023';
  END IF;

  v_now := pg_catalog.clock_timestamp();

  UPDATE public.account_login_lockouts AS lockout
  SET failed_attempts = failed_attempts + 1,
      locked_until = CASE
        WHEN failed_attempts + 1 >= p_max_failed_attempts
          THEN v_now + pg_catalog.make_interval(secs => p_cooldown_seconds)
        ELSE NULL
      END,
      attempt_token = NULL,
      attempt_started_at = NULL,
      updated_at = v_now
  WHERE lockout.account_hash = p_account_hash
    AND lockout.attempt_token = p_attempt_token
  RETURNING lockout.locked_until INTO v_locked_until;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account login attempt lease expired' USING ERRCODE = '40001';
  END IF;

  RETURN QUERY SELECT v_locked_until;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_account_login_success(
  p_account_hash text,
  p_attempt_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_account_hash IS NULL OR p_account_hash !~ '^[0-9a-f]{64}$'
     OR p_attempt_token IS NULL THEN
    RAISE EXCEPTION 'Invalid account login attempt parameters' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.account_login_lockouts
  WHERE account_hash = p_account_hash
    AND attempt_token = p_attempt_token;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Account login attempt lease expired' USING ERRCODE = '40001';
  END IF;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_account_login_attempt(
  p_account_hash text,
  p_attempt_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_account_hash IS NULL OR p_account_hash !~ '^[0-9a-f]{64}$'
     OR p_attempt_token IS NULL THEN
    RAISE EXCEPTION 'Invalid account login attempt parameters' USING ERRCODE = '22023';
  END IF;

  UPDATE public.account_login_lockouts
  SET attempt_token = NULL,
      attempt_started_at = NULL,
      updated_at = pg_catalog.clock_timestamp()
  WHERE account_hash = p_account_hash
    AND attempt_token = p_attempt_token;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.begin_account_login_attempt(text, uuid, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_account_login_failure(text, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_account_login_success(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_account_login_attempt(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_account_login_attempt(text, uuid, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_account_login_failure(text, uuid, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_account_login_success(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_account_login_attempt(text, uuid) TO service_role;
