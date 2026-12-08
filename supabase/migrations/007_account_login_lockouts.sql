CREATE TABLE IF NOT EXISTS public.account_login_lockouts (
  account_hash text PRIMARY KEY CHECK (account_hash ~ '^[0-9a-f]{64}$'),
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.account_login_lockouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.account_login_lockouts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.account_login_lockouts TO service_role;

CREATE OR REPLACE FUNCTION public.check_account_login_lockout(p_account_hash text)
RETURNS TABLE (locked_until timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_account_hash IS NULL OR p_account_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid account hash' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  SELECT lockout.locked_until
  FROM public.account_login_lockouts AS lockout
  WHERE lockout.account_hash = p_account_hash
    AND lockout.locked_until > pg_catalog.clock_timestamp();
END;
$$;

CREATE OR REPLACE FUNCTION public.record_account_login_failure(
  p_account_hash text,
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
BEGIN
  IF p_account_hash IS NULL OR p_account_hash !~ '^[0-9a-f]{64}$'
     OR p_max_failed_attempts < 1 OR p_max_failed_attempts > 20
     OR p_cooldown_seconds < 1 OR p_cooldown_seconds > 86400 THEN
    RAISE EXCEPTION 'Invalid account lockout parameters' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.account_login_lockouts AS current_state (
    account_hash,
    failed_attempts,
    locked_until,
    updated_at
  )
  VALUES (p_account_hash, 1, NULL, pg_catalog.clock_timestamp())
  ON CONFLICT (account_hash) DO UPDATE
  SET failed_attempts = CASE
        WHEN current_state.locked_until IS NOT NULL
             AND current_state.locked_until <= pg_catalog.clock_timestamp() THEN 1
        WHEN current_state.locked_until IS NOT NULL THEN current_state.failed_attempts
        ELSE current_state.failed_attempts + 1
      END,
      locked_until = CASE
        WHEN current_state.locked_until > pg_catalog.clock_timestamp() THEN current_state.locked_until
        WHEN current_state.locked_until IS NOT NULL
             AND current_state.locked_until <= pg_catalog.clock_timestamp() THEN NULL
        WHEN current_state.failed_attempts + 1 >= p_max_failed_attempts
          THEN pg_catalog.clock_timestamp() + pg_catalog.make_interval(secs => p_cooldown_seconds)
        ELSE NULL
      END,
      updated_at = pg_catalog.clock_timestamp()
  RETURNING current_state.locked_until INTO v_locked_until;

  RETURN QUERY SELECT v_locked_until;
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_account_login_failures(p_account_hash text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_account_hash IS NULL OR p_account_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid account hash' USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.account_login_lockouts
  WHERE account_hash = p_account_hash;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.check_account_login_lockout(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_account_login_failure(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reset_account_login_failures(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_account_login_lockout(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_account_login_failure(text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.reset_account_login_failures(text) TO service_role;
