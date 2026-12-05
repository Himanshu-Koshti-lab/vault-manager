#!/usr/bin/env bash
# One-time move of an existing kind install (1.5.0, its own Postgres StatefulSet) to the PGaas database.
#   make move-to-pgaas
#
# 1. Starts pgaas-agent, which gets vault-manager-dev-host-request-db from PGaas (Secret vault-manager-db).
# 2. Refuses if that database already has tables, so it never overwrites data.
# 3. Stops Vault Manager (scale to 0), so nothing changes while copying.
# 4. Copies everything with pg_dump | psql, run inside the old Postgres pod, in one transaction.
# 5. Compares row counts and a checksum of every table on both sides; stops if anything differs.
# 6. Starts Vault Manager on PGaas. VAULT_MASTER_KEY is unchanged, so every secret still decrypts.
#
# The old Postgres (StatefulSet postgres, PVC data-postgres-0) is left as it was, as a fallback. Delete it once
# you are happy: kubectl -n vault-manager delete statefulset postgres service postgres pvc data-postgres-0
# Passwords are read from Secrets into variables and passed on stdin; they are never printed.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
NS=vault-manager

say() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mmove-to-pgaas:\033[0m %s\n' "$*" >&2; exit 1; }

kubectl -n $NS get statefulset postgres >/dev/null 2>&1 || die "no old Postgres (StatefulSet postgres) in $NS: nothing to move. Use make deploy."
kubectl -n $NS get secret vault-manager-pgaas-token >/dev/null 2>&1 || die "no PGaas app token yet: make pgaas-token"
old_q() { kubectl -n $NS exec postgres-0 -- psql -U vault -d vault -v ON_ERROR_STOP=1 -Atc "$1"; }

say "Starting pgaas-agent and waiting for the database from PGaas"
kubectl apply -f deploy/30-pgaas-agent.yaml >/dev/null
kubectl -n $NS rollout status deploy/vault-manager-pgaas-agent --timeout=120s >/dev/null
for _ in $(seq 1 60); do
  kubectl -n $NS get secret vault-manager-db >/dev/null 2>&1 && break
  sleep 2
done
kubectl -n $NS get secret vault-manager-db >/dev/null 2>&1 ||
  die "PGaas has not delivered the database yet: kubectl -n $NS logs deploy/vault-manager-pgaas-agent"
get() { kubectl -n $NS get secret vault-manager-db -o jsonpath="{.data.$1}" | base64 -d; }
HOST=$(get PGHOST) PORT=$(get PGPORT) DB=$(get PGDATABASE) USER_=$(get PGUSER) PW=$(get PGPASSWORD)
# psql to the PGaas database, from inside the old Postgres pod; the password goes in on stdin.
new_q() {   # new_q '<sql>'
  printf '%s\n' "$PW" | kubectl -n $NS exec -i postgres-0 -- sh -c \
    'read -r PGPASSWORD; export PGPASSWORD; psql -h "$0" -p "$1" -U "$2" -d "$3" -v ON_ERROR_STOP=1 -Atc "$4"' \
    "$HOST" "$PORT" "$USER_" "$DB" "$1"
}
say "Target: $DB on $HOST:$PORT"

existing=$(new_q "select count(*) from pg_tables where schemaname = 'public'")
[ "$existing" = 0 ] || die "$DB already has $existing tables. Not overwriting it. (Already moved? Then use make deploy.)"

say "Stopping Vault Manager while copying"
kubectl -n $NS scale deploy/vault-manager --replicas=0 >/dev/null
# Any failure from here until the switch: bring Vault Manager back on the OLD database (its spec is unchanged).
trap 'echo "move-to-pgaas: failed; restarting Vault Manager on the old database" >&2
      kubectl -n $NS scale deploy/vault-manager --replicas=2 >/dev/null' ERR
kubectl -n $NS wait --for=delete pod -l app.kubernetes.io/name=vault-manager --timeout=120s >/dev/null 2>&1 || true

say "Copying the data (pg_dump | psql, one transaction)"
printf '%s\n' "$PW" | kubectl -n $NS exec -i postgres-0 -- sh -c \
  'read -r PGPASSWORD; export PGPASSWORD
   pg_dump -U vault -d vault --no-owner --no-privileges |
     psql -h "$0" -p "$1" -U "$2" -d "$3" -v ON_ERROR_STOP=1 -q --single-transaction >/dev/null' \
  "$HOST" "$PORT" "$USER_" "$DB"

say "Comparing every table"
checksum() { echo "select count(*) || ':' || md5(coalesce(string_agg(t::text, '|' order by t::text), '')) from \"$1\" t"; }
same=1
for table in $(old_q "select tablename from pg_tables where schemaname = 'public' order by 1"); do
  a=$(old_q "$(checksum "$table")") b=$(new_q "$(checksum "$table")")
  if [ "$a" = "$b" ]; then printf '   %-24s %s rows  ✓\n' "$table" "${a%%:*}"
  else printf '   %-24s old %s / new %s  ✗\n' "$table" "${a%%:*}" "${b%%:*}"; same=0; fi
done
if [ $same = 0 ]; then
  kubectl -n $NS scale deploy/vault-manager --replicas=2 >/dev/null
  die "the copy differs from the original. Vault Manager was restarted on the OLD database; nothing else changed.
     The PGaas database now holds the partial copy: wipe it in PGaas before trying again."
fi
trap - ERR
kubectl label namespace $NS pgaas/database=moved --overwrite >/dev/null

say "Starting Vault Manager on PGaas"
kubectl apply -f deploy/ >/dev/null
kubectl -n $NS rollout status deploy/vault-manager --timeout=300s >/dev/null
say "Done: Vault Manager runs on $DB. The old Postgres is untouched; delete it when you are happy:"
echo "    kubectl -n $NS delete statefulset postgres service postgres pvc data-postgres-0"
