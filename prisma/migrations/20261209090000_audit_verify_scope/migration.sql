-- Security audit F-05: audit_verify(chain) ran for any chain key. Inside a tenant context (every user request sets
-- app.org_id) it may now verify only that tenant's own chain. Without a tenant context (nightly worker job,
-- verify-db as owner) all chains remain verifiable. Body otherwise unchanged; CREATE OR REPLACE keeps the grants.
CREATE OR REPLACE FUNCTION audit_verify(p_chain text)
RETURNS TABLE (checked bigint, broken_seq bigint, last_hash text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r audit_log%ROWTYPE; v_prev text := repeat('0', 64); v_expected_seq bigint := 1; v_n bigint := 0;
BEGIN
  IF app_current_org() IS NOT NULL AND p_chain IS DISTINCT FROM app_current_org()::text THEN
    RAISE EXCEPTION 'audit_verify: chain does not belong to the tenant context' USING ERRCODE = '42501';
  END IF;
  FOR r IN SELECT * FROM audit_log WHERE chain_key = p_chain ORDER BY seq LOOP
    IF r.seq <> v_expected_seq OR r.prev_hash <> v_prev OR r.hash <> audit_hash(
         r.chain_key, r.seq, r.organization_id, r.at, r.actor_user_id, r.action, r.entity, r.entity_id,
         r.before, r.after, r.ip, r.user_agent, r.request_id, r.prev_hash) THEN
      RETURN QUERY SELECT v_n, r.seq, v_prev; RETURN;
    END IF;
    v_prev := r.hash; v_expected_seq := v_expected_seq + 1; v_n := v_n + 1;
  END LOOP;
  RETURN QUERY SELECT v_n, NULL::bigint, v_prev;
END $$;
