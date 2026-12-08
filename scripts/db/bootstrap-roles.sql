-- Creates the two database roles. Run as a PostgreSQL superuser (once per server).
--   siteledger_owner : owns the schema; used by migrations, seed, backups. Bypasses RLS as owner.
--   siteledger_app   : used by the running application. DML only, subject to row-level security.
SELECT format('CREATE ROLE siteledger_owner LOGIN PASSWORD %L', :'owner_pw')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siteledger_owner') \gexec
SELECT format('ALTER ROLE siteledger_owner LOGIN PASSWORD %L', :'owner_pw') \gexec
SELECT format('CREATE ROLE siteledger_app LOGIN PASSWORD %L NOBYPASSRLS', :'app_pw')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'siteledger_app') \gexec
SELECT format('ALTER ROLE siteledger_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS', :'app_pw') \gexec
