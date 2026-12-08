# shellcheck shell=bash
# Shared helpers for ops scripts. Reads single values from .env without executing it.
envval() { grep -E "^$1=" .env 2>/dev/null | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
need() { command -v "$1" >/dev/null || { echo "Missing required tool: $1" >&2; exit 1; }; }
db_name() { sed -E 's#^.*/([^/?]+)(\?.*)?$#\1#' <<<"$1"; }
with_db() { sed -E "s#/[^/?]+(\?|$)#/$2\1#" <<<"$1"; }
record_run() { # url kind status started details_json
  psql "$1" -q -v ON_ERROR_STOP=1 -c "INSERT INTO ops_run (id, kind, status, started_at, finished_at, details) VALUES (gen_random_uuid(), '$2', '$3', '$4', now(), '$5'::jsonb)" >/dev/null
}

# ── Infrastructure isolation guards (docs/runbooks/infrastructure-isolation.md) ──
# Refuse any database that is not SiteLedger's; optionally require an exact name.
assert_siteledger_db() { # url [exact-name]
  local n; n=$(db_name "$1")
  [[ "$n" =~ ^siteledger(_[a-z0-9_]+)?$ ]] || { echo "Refusing: database '$n' is not a SiteLedger database" >&2; exit 1; }
  [[ -z "${2:-}" || "$n" == "$2" ]] || { echo "Refusing: expected database '$2', got '$n'" >&2; exit 1; }
}
# Development/test scripts may only touch a database on this machine.
assert_local_db() { # url
  local h; h=$(sed -E 's#^[a-z]+://([^@]*@)?(\[[^]]+\]|[^:/?]+).*#\2#' <<<"$1")
  [[ "$h" =~ ^(localhost|127\.0\.0\.1|::1|\[::1\])$ ]] || { echo "Refusing: '$h' is not a local database host" >&2; exit 1; }
}
# Destructive operations need the database name typed back, or SITELEDGER_CONFIRM=<name> when non-interactive.
confirm_destructive() { # description db-name
  [[ "${SITELEDGER_CONFIRM:-}" == "$2" ]] && return 0
  if [[ -t 0 ]]; then
    local a; read -r -p "$1 '$2'. Type the database name to continue: " a
    [[ "$a" == "$2" ]] && return 0
  fi
  echo "Refusing: destructive operation on '$2' not confirmed (non-interactive: SITELEDGER_CONFIRM=$2)" >&2; exit 1
}
