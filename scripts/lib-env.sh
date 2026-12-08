# Shared helpers for ops scripts. Reads single values from .env without executing it.
envval() { grep -E "^$1=" .env 2>/dev/null | head -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
need() { command -v "$1" >/dev/null || { echo "Missing required tool: $1" >&2; exit 1; }; }
db_name() { sed -E 's#^.*/([^/?]+)(\?.*)?$#\1#' <<<"$1"; }
with_db() { sed -E "s#/[^/?]+(\?|$)#/$2\1#" <<<"$1"; }
record_run() { # url kind status started details_json
  psql "$1" -q -v ON_ERROR_STOP=1 -c "INSERT INTO ops_run (id, kind, status, started_at, finished_at, details) VALUES (gen_random_uuid(), '$2', '$3', '$4', now(), '$5'::jsonb)" >/dev/null
}
