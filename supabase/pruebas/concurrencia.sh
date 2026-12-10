#!/usr/bin/env bash
# Dos personas crean una orden en WIM al MISMO tiempo: la segunda espera y saca el siguiente código.
set -euo pipefail
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
SQL_A="set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
begin; select (crear_orden_corte('{\"sateliteId\":\"sat-wim\",\"referenciaCod\":\"SK\"}')).codigo_satelite; select pg_sleep(2); commit;"
SQL_B="set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select (crear_orden_corte('{\"sateliteId\":\"sat-wim\",\"referenciaCod\":\"SK\"}')).codigo_satelite;"
psql -X -q -t -A -d df_prueba -c "$SQL_A" > "$TMP/a.txt" &
sleep 0.5
psql -X -q -t -A -d df_prueba -c "$SQL_B" > "$TMP/b.txt"
wait
A=$(grep -E '^[A-Z]' "$TMP/a.txt"); B=$(grep -E '^[A-Z]' "$TMP/b.txt")
echo "Sesión A: $A   Sesión B: $B"
[ "$A" != "$B" ] || { echo "FALLA: códigos repetidos"; exit 1; }
DUP=$(psql -X -t -A -d df_prueba -c "select count(*) from (select numero from ordenes_corte group by numero having count(*)>1) x")
[ "$DUP" = "0" ] || { echo "FALLA: números globales repetidos"; exit 1; }
echo 'CONCURRENCIA OK'
