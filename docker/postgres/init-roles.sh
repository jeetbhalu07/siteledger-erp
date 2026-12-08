#!/bin/sh
# Runs once, on first start of an empty data volume (docker-entrypoint-initdb.d).
# Creates the owner and app roles and the application database.
set -eu
: "${OWNER_DB_PASSWORD:?}" "${APP_DB_PASSWORD:?}" "${APP_DB_NAME:=siteledger}"
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres \
  -v owner_pw="$OWNER_DB_PASSWORD" -v app_pw="$APP_DB_PASSWORD" -f /bootstrap/bootstrap-roles.sql
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres \
  -c "CREATE DATABASE \"$APP_DB_NAME\" OWNER siteledger_owner ENCODING 'UTF8' TEMPLATE template0"
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$APP_DB_NAME" \
  -c "REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO siteledger_app;"
