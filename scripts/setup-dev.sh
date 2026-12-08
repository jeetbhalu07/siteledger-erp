#!/usr/bin/env bash
# One-time local development setup on a machine with a local PostgreSQL superuser
# (e.g. Homebrew postgresql@16). Creates roles + databases and a .env with random secrets.
# Safe to re-run: existing .env and roles are kept.
set -euo pipefail
cd "$(dirname "$0")/.."

PSQL_SUPER=${PSQL_SUPER:-psql}
rand() { openssl rand -base64 "$1" | tr -d '\n'; }
randpw() { openssl rand -hex 24; }

if [[ ! -f .env ]]; then
  OWNER_PW=$(randpw); APP_PW=$(randpw)
  sed -e "s#siteledger_app:CHANGE_ME#siteledger_app:${APP_PW}#g" \
      -e "s#siteledger_owner:CHANGE_ME#siteledger_owner:${OWNER_PW}#g" \
      -e "s#^AUTH_SECRET=.*#AUTH_SECRET=$(rand 32)#" \
      -e "s#^ENCRYPTION_KEY=.*#ENCRYPTION_KEY=$(rand 32)#" \
      .env.example > .env
  chmod 600 .env
  echo "Created .env with random secrets."
else
  echo ".env exists — keeping it."
fi

envval() { grep -E "^$1=" .env | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
MIGRATION_DATABASE_URL=$(envval MIGRATION_DATABASE_URL)
DATABASE_URL=$(envval DATABASE_URL)
OWNER_PW=$(sed -E 's#.*siteledger_owner:([^@]+)@.*#\1#' <<<"$MIGRATION_DATABASE_URL")
APP_PW=$(sed -E 's#.*siteledger_app:([^@]+)@.*#\1#' <<<"$DATABASE_URL")

$PSQL_SUPER -v ON_ERROR_STOP=1 -d postgres \
  -v owner_pw="$OWNER_PW" -v app_pw="$APP_PW" -f scripts/db/bootstrap-roles.sql

for db in siteledger siteledger_test; do
  if [[ "$($PSQL_SUPER -d postgres -tAc "select 1 from pg_database where datname='$db'")" != "1" ]]; then
    $PSQL_SUPER -d postgres -c "CREATE DATABASE $db OWNER siteledger_owner ENCODING 'UTF8' TEMPLATE template0"
  fi
  $PSQL_SUPER -d "$db" -c "REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT USAGE ON SCHEMA public TO siteledger_app;" >/dev/null
done
# Dev only: the owner may create the shadow database used by `prisma migrate dev`.
$PSQL_SUPER -d postgres -c "ALTER ROLE siteledger_owner CREATEDB" >/dev/null
mkdir -p storage backups .secrets && chmod 700 storage backups .secrets
echo "Roles and databases ready. Next: npm run db:migrate && npm run db:seed"

# Dev-only backup key pair. In production the private key is kept OFF the server (runbook §1).
if command -v age-keygen >/dev/null && [[ ! -f .secrets/backup-identity.txt ]]; then
  age-keygen -o .secrets/backup-identity.txt 2>/dev/null
  age-keygen -y .secrets/backup-identity.txt > .secrets/backup-recipients.txt
  chmod 600 .secrets/backup-identity.txt
  echo "Created a development backup key pair in .secrets/."
fi
