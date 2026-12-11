#!/usr/bin/env bash
# Mientras bodega guarda una inspección con 2 arreglos (y se demora), producción registra una remisión normal.
# Nadie saca el mismo número de remisión y los 2 arreglos de la inspección quedan con números seguidos.
set -euo pipefail
DB=${DB:-df_prueba}
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
BODEGA="set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';"
PRODUCCION="set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';"
LOTE="(select id from ordenes_corte where satelite_id = 'sat-wig' and curva = '{\"06\":10,\"08\":5}'::jsonb order by numero desc limit 1)"
OTRO="(select id from ordenes_corte where codigo_satelite = 'WA001')"

SQL_A="$BODEGA begin;
select (registrar_inspeccion(jsonb_build_object('ordenCorteId', $LOTE, 'fecha', '2026-12-28', 'revisadoPor', 'Bodega',
  'lineas', '[{\"talla\":\"06\",\"tono\":\"MO\",\"revisado\":2,\"primera\":0,\"segunda\":0,\"arreglo\":2}]'::jsonb,
  'destinos', '[{\"tipo\":\"ARREGLO\",\"terceroId\":\"sat-wig\",\"proceso\":\"CONFECCION\",\"lineas\":[{\"talla\":\"06\",\"tono\":\"MO\",\"cantidad\":1}]},
                {\"tipo\":\"ARREGLO\",\"terceroId\":\"tin-california\",\"proceso\":\"TINTORERIA\",\"lineas\":[{\"talla\":\"06\",\"tono\":\"MO\",\"cantidad\":1}]}]'::jsonb))).id;
select pg_sleep(2); commit;"
SQL_B="$PRODUCCION select 'N' || (registrar_remision(jsonb_build_object('ordenCorteId', $OTRO, 'tipo', 'RECIBO', 'proceso', 'CONFECCION',
  'terceroId', 'sat-wa', 'lineas', '[{\"talla\":\"06\",\"cantidad\":1}]'::jsonb))).numero;"

psql -X -q -t -A -v ON_ERROR_STOP=1 -d "$DB" -c "$SQL_A" > "$TMP/a.txt" &
sleep 0.5
psql -X -q -t -A -v ON_ERROR_STOP=1 -d "$DB" -c "$SQL_B" > "$TMP/b.txt"
wait
INSP=$(grep -vE '^(N[0-9]+)?$' "$TMP/a.txt" | head -1)
A=$(psql -X -q -t -A -d "$DB" -c "select string_agg(numero::text, ' ' order by numero) from remisiones where inspeccion_id = '$INSP'")
B=$(grep -E '^N[0-9]' "$TMP/b.txt" | tr -d 'N')
echo "Arreglos sesión A: $A   remisión sesión B: $B"
set -- $A
[ "$#" = "2" ] && [ "$2" = "$(( $1 + 1 ))" ] || { echo "FALLA: los 2 arreglos debían tener números seguidos"; exit 1; }
[ "$B" = "$(( $2 + 1 ))" ] || { echo "FALLA: la remisión de B debía esperar y sacar el siguiente"; exit 1; }
DUP=$(psql -X -t -A -d "$DB" -c "select count(*) from (select numero from remisiones group by numero having count(*)>1) x")
[ "$DUP" = "0" ] || { echo "FALLA: números de remisión repetidos"; exit 1; }
echo 'CONCURRENCIA ARREGLOS OK'
