-- ════════════════════════════════════════════════════════════════════════════
-- Security foundation: tenant context, grants, row-level security,
-- append-only hash-chained audit log, locked-policy protection.
-- Requires roles from scripts/db/bootstrap-roles.sql.
-- ════════════════════════════════════════════════════════════════════════════

-- ── Tenant context (set per transaction by the application: set_config(..., true)) ──
CREATE FUNCTION app_current_org() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.org_id', true), '')::uuid $$;
CREATE FUNCTION app_current_user() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

-- ── Grants for the application role ──
GRANT USAGE ON SCHEMA public TO siteledger_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO siteledger_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO siteledger_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO siteledger_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO siteledger_app;
REVOKE ALL ON TABLE _prisma_migrations FROM siteledger_app;
GRANT SELECT ON TABLE _prisma_migrations TO siteledger_app; -- read-only, for health/verify

-- ── Row-level security: tenant tables ──
ALTER TABLE organization ENABLE ROW LEVEL SECURITY;
CREATE POLICY org_select ON organization FOR SELECT
  USING (id = app_current_org()
         OR id IN (SELECT m.organization_id FROM membership m WHERE m.user_id = app_current_user()));
CREATE POLICY org_update ON organization FOR UPDATE
  USING (id = app_current_org()) WITH CHECK (id = app_current_org());

ALTER TABLE membership ENABLE ROW LEVEL SECURITY;
CREATE POLICY membership_select ON membership FOR SELECT
  USING (organization_id = app_current_org() OR user_id = app_current_user());
CREATE POLICY membership_write ON membership FOR ALL
  USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org());

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['role','role_permission','membership_role','site','membership_site','policy_setting','attachment']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I FOR ALL USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org())', t);
  END LOOP;
END $$;

-- Child rows must belong to the same organization as their parents.
CREATE FUNCTION assert_same_org() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_org uuid;
BEGIN
  IF TG_TABLE_NAME = 'role_permission' THEN
    SELECT organization_id INTO v_org FROM role WHERE id = NEW.role_id;
  ELSIF TG_TABLE_NAME = 'membership_role' THEN
    IF (SELECT organization_id FROM role WHERE id = NEW.role_id) IS DISTINCT FROM NEW.organization_id THEN
      RAISE EXCEPTION 'cross-organization reference' USING ERRCODE = '42501';
    END IF;
    SELECT organization_id INTO v_org FROM membership WHERE id = NEW.membership_id;
  ELSIF TG_TABLE_NAME = 'membership_site' THEN
    IF (SELECT organization_id FROM site WHERE id = NEW.site_id) IS DISTINCT FROM NEW.organization_id THEN
      RAISE EXCEPTION 'cross-organization reference' USING ERRCODE = '42501';
    END IF;
    SELECT organization_id INTO v_org FROM membership WHERE id = NEW.membership_id;
  END IF;
  IF v_org IS DISTINCT FROM NEW.organization_id THEN
    RAISE EXCEPTION 'cross-organization reference' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER role_permission_same_org BEFORE INSERT OR UPDATE ON role_permission
  FOR EACH ROW EXECUTE FUNCTION assert_same_org();
CREATE TRIGGER membership_role_same_org BEFORE INSERT OR UPDATE ON membership_role
  FOR EACH ROW EXECUTE FUNCTION assert_same_org();
CREATE TRIGGER membership_site_same_org BEFORE INSERT OR UPDATE ON membership_site
  FOR EACH ROW EXECUTE FUNCTION assert_same_org();

-- ── Locked policies cannot be changed or removed ──
CREATE FUNCTION policy_setting_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.locked_at IS NOT NULL THEN
    RAISE EXCEPTION 'policy % is locked since %', OLD.key, OLD.locked_at USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER policy_setting_locked BEFORE UPDATE OR DELETE ON policy_setting
  FOR EACH ROW EXECUTE FUNCTION policy_setting_guard();

-- ── Audit log: append-only, hash-chained per organization ('platform' chain for no-org events) ──
REVOKE ALL ON TABLE audit_log FROM siteledger_app;
REVOKE ALL ON SEQUENCE audit_log_id_seq FROM siteledger_app;
GRANT SELECT ON TABLE audit_log TO siteledger_app;

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_select ON audit_log FOR SELECT USING (organization_id = app_current_org());

CREATE FUNCTION audit_hash(
  p_chain text, p_seq bigint, p_org uuid, p_at timestamptz, p_actor uuid, p_action text,
  p_entity text, p_entity_id text, p_before jsonb, p_after jsonb, p_ip text, p_ua text,
  p_request_id text, p_prev text
) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT encode(sha256(convert_to(concat_ws(chr(31),
    p_chain, p_seq::text, coalesce(p_org::text, ''),
    (extract(epoch FROM p_at) * 1000000)::bigint::text,
    coalesce(p_actor::text, ''), p_action, p_entity, coalesce(p_entity_id, ''),
    coalesce(p_before::text, ''), coalesce(p_after::text, ''),
    coalesce(p_ip, ''), coalesce(p_ua, ''), coalesce(p_request_id, ''), p_prev
  ), 'UTF8')), 'hex')
$$;

CREATE FUNCTION audit_append(
  p_org uuid, p_actor uuid, p_action text, p_entity text, p_entity_id text,
  p_before jsonb, p_after jsonb, p_ip text, p_user_agent text, p_request_id text
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_chain text := coalesce(p_org::text, 'platform');
  v_seq bigint; v_prev text; v_hash text; v_id bigint;
  v_at timestamptz := date_trunc('microseconds', clock_timestamp());
BEGIN
  IF p_org IS NOT NULL AND p_org IS DISTINCT FROM app_current_org() THEN
    RAISE EXCEPTION 'audit_append: organization does not match tenant context' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('audit:' || v_chain, 0));
  SELECT seq, hash INTO v_seq, v_prev FROM audit_log WHERE chain_key = v_chain ORDER BY seq DESC LIMIT 1;
  v_seq := coalesce(v_seq, 0) + 1;
  v_prev := coalesce(v_prev, repeat('0', 64));
  v_hash := audit_hash(v_chain, v_seq, p_org, v_at, p_actor, p_action, p_entity, p_entity_id,
                       p_before, p_after, p_ip, p_user_agent, p_request_id, v_prev);
  INSERT INTO audit_log (chain_key, seq, organization_id, at, actor_user_id, action, entity, entity_id,
                         before, after, ip, user_agent, request_id, prev_hash, hash)
  VALUES (v_chain, v_seq, p_org, v_at, p_actor, p_action, p_entity, p_entity_id,
          p_before, p_after, p_ip, p_user_agent, p_request_id, v_prev, v_hash)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION audit_append(uuid, uuid, text, text, text, jsonb, jsonb, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit_append(uuid, uuid, text, text, text, jsonb, jsonb, text, text, text) TO siteledger_app;

-- Verifies one chain. Returns the first broken sequence number (NULL when intact).
CREATE FUNCTION audit_verify(p_chain text)
RETURNS TABLE (checked bigint, broken_seq bigint, last_hash text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r audit_log%ROWTYPE; v_prev text := repeat('0', 64); v_expected_seq bigint := 1; v_n bigint := 0;
BEGIN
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
REVOKE ALL ON FUNCTION audit_verify(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit_verify(text) TO siteledger_app;

-- Lists chain keys (for the nightly verification job), without exposing rows.
CREATE FUNCTION audit_chain_keys() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT DISTINCT chain_key FROM audit_log
$$;
REVOKE ALL ON FUNCTION audit_chain_keys() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit_chain_keys() TO siteledger_app;

CREATE FUNCTION audit_log_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER audit_log_no_update_delete BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_immutable();
