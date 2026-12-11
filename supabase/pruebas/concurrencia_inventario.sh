#!/usr/bin/env bash
# Dos personas a la vez: (1) registran rollos y (2) asignan códigos de barras. Nadie saca el mismo número.
set -euo pipefail
DB=${DB:-df_prueba}
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
BODEGA="set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';"
ADMIN="set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';"

# ---------- 1. Rollos ----------
SQL_A="$BODEGA begin;
select codigo from registrar_rollos('[{\"telaId\":\"tela-oslo\",\"metros\":50,\"anchoM\":1.5},{\"telaId\":\"tela-oslo\",\"metros\":40,\"anchoM\":1.5}]');
select pg_sleep(2); commit;"
SQL_B="$ADMIN select codigo from registrar_rollos('[{\"telaId\":\"tela-london-azul\",\"metros\":30,\"anchoM\":1.49}]');"
psql -X -q -t -A -d "$DB" -c "$SQL_A" > "$TMP/a.txt" &
sleep 0.5
psql -X -q -t -A -d "$DB" -c "$SQL_B" > "$TMP/b.txt"
wait
A=$(grep -E '^R[0-9]' "$TMP/a.txt" | tr '\n' ' '); B=$(grep -E '^R[0-9]' "$TMP/b.txt" | tr '\n' ' ')
echo "Rollos  sesión A: $A  sesión B: $B"
[ "$A" = "R0004 R0005 " ] || { echo "FALLA: A esperaba R0004 R0005"; exit 1; }
[ "$B" = "R0006 " ] || { echo "FALLA: B debía esperar y sacar R0006"; exit 1; }
DUP=$(psql -X -t -A -d "$DB" -c "select (select count(*) from (select numero from movimientos_material group by numero having count(*)>1) x)
  + (select count(*) from (select codigo from rollos_tela group by codigo having count(*)>1) y)")
[ "$DUP" = "0" ] || { echo "FALLA: números repetidos en rollos o kardex"; exit 1; }

# ---------- 2. Códigos de barras ----------
SQL_A="$BODEGA begin;
select sku || '=' || codigo from asignar_codigos_barras(array['PT-SK-20-ZA','PT-SK-20-ZB']);
select pg_sleep(2); commit;"
SQL_B="$ADMIN select sku || '=' || codigo from asignar_codigos_barras(array['PT-SK-20-ZB','PT-SK-20-ZC']);"
psql -X -q -t -A -d "$DB" -c "$SQL_A" > "$TMP/a.txt" &
sleep 0.5
psql -X -q -t -A -d "$DB" -c "$SQL_B" > "$TMP/b.txt"
wait
A=$(grep -E '^PT-' "$TMP/a.txt" | tr '\n' ' '); B=$(grep -E '^PT-' "$TMP/b.txt" | tr '\n' ' ')
echo "Códigos sesión A: $A  sesión B: $B"
[ "$A" = "PT-SK-20-ZA=77000001060 PT-SK-20-ZB=77000001061 " ] || { echo "FALLA: A"; exit 1; }
# B espera a A: ZB ya existe (mismo código, no se duplica) y ZC toma el siguiente.
[ "$B" = "PT-SK-20-ZB=77000001061 PT-SK-20-ZC=77000001062 " ] || { echo "FALLA: B"; exit 1; }
echo 'CONCURRENCIA INVENTARIO OK'
