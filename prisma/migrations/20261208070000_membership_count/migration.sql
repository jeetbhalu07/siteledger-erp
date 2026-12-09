-- Number of organizations a user belongs to (any status), without exposing which ones.
-- Used to block tenant admins from resetting passwords of accounts shared with other organizations.
CREATE FUNCTION user_membership_count(p_user uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(*)::integer FROM membership WHERE user_id = p_user
$$;
REVOKE ALL ON FUNCTION user_membership_count(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION user_membership_count(uuid) TO siteledger_app;
