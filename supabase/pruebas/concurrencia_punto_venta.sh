#!/usr/bin/env bash
# Punto de venta a la vez (corre después de pruebas_punto_venta.sql sobre df_prueba):
#  1. Dos cajas le fían al mismo cliente al tiempo: entre las dos se pasarían del cupo → una espera y se rechaza.
#  2. Dos celulares reciben el mismo traslado al tiempo → el segundo espera y se rechaza; las entradas no se duplican.
#  3. La cola reenvía la misma venta mientras la primera todavía no termina → no se duplica, devuelve la misma.
set -euo pipefail
DB=${DB:-df_prueba}
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
ADMIN="set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';"
VENDEDOR="set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';"
BODEGA="set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';"
Q="psql -X -q -t -A -d $DB"

venta() { # id consecutivo caja bodega pagos cliente
  echo "jsonb_build_object('id','$1','codigo','$3-'||lpad('$2',4,'0'),'cajaPrefijo','$3','consecutivo',$2,'bodega','$4',
    'fecha','2026-12-12','clienteId','$6','tipoPrecio','MAYOR','vendedor','Andrea',
    'lineas','[{\"sku\":\"PT-SK-10-NG\",\"referenciaCod\":\"SK\",\"talla\":\"10\",\"tono\":\"NG\",\"calidad\":\"PRIMERA\",\"cantidad\":5,\"precioLista\":40000,\"precio\":40000}]'::jsonb,
    'pagos','$5'::jsonb,'total',200000)"
}

# ---------- 1. Crédito: cupo 300.000, dos ventas de 200.000 a crédito desde M1 y M2 al tiempo ----------
CLI='c0000000-0000-4000-8000-0000000000c1'
$Q -v ON_ERROR_STOP=1 -c "$ADMIN select guardar_cliente('{\"id\":\"$CLI\",\"nombre\":\"Mayorista Concurrente\",\"tipo\":\"MAYORISTA\",\"credito\":{\"cupo\":300000,\"plazoDias\":30}}')" > /dev/null
SQL_A="$VENDEDOR begin; select 'A ' || (registrar_venta($(venta a1000000-0000-4000-8000-000000000001 11 M1 MADRUGON-1 '[{"medio":"CREDITO","valor":200000}]' $CLI))).codigo;
select pg_sleep(2); commit;"
SQL_B="$VENDEDOR select 'B ' || (registrar_venta($(venta a1000000-0000-4000-8000-000000000002 1 M2 MADRUGON-2 '[{"medio":"CREDITO","valor":200000}]' $CLI))).codigo;"
$Q -v ON_ERROR_STOP=1 -c "$SQL_A" > "$TMP/a.txt" 2>&1 &
sleep 0.5
INICIO=$(date +%s.%N)
$Q -c "$SQL_B" > "$TMP/b.txt" 2>&1 || true
FIN=$(date +%s.%N)
wait
echo "A: $(tr '\n' ' ' < "$TMP/a.txt")"
echo "B: $(tr '\n' ' ' < "$TMP/b.txt")"
grep -q 'A M1-0011' "$TMP/a.txt" || { echo 'FALLA: la venta A debía guardarse'; exit 1; }
grep -q 'quedaría debiendo \$400.000' "$TMP/b.txt" || { echo 'FALLA: la venta B debía rechazarse por cupo'; exit 1; }
awk -v a="$INICIO" -v b="$FIN" 'BEGIN { exit !(b - a > 1) }' || { echo 'FALLA: B debía esperar el bloqueo del cliente'; exit 1; }
N=$($Q -c "select count(*) from ventas where cliente_id = '$CLI'")
[ "$N" = "1" ] || { echo "FALLA: debía quedar 1 venta a crédito y hay $N"; exit 1; }
echo 'CONCURRENCIA CRÉDITO OK'

# ---------- 2. Doble recepción del mismo traslado ----------
T='f1000000-0000-4000-8000-000000000001'
$Q -v ON_ERROR_STOP=1 -c "$BODEGA select crear_traslado('{\"id\":\"$T\",\"codigo\":\"BD-T050\",\"cajaPrefijo\":\"BD\",\"consecutivo\":50,
  \"origen\":\"BODEGA\",\"destino\":\"MADRUGON-2\",\"enviadoPor\":\"Bodega\",\"lineas\":[
  {\"sku\":\"PT-SK-10-NG\",\"referenciaCod\":\"SK\",\"talla\":\"10\",\"tono\":\"NG\",\"calidad\":\"PRIMERA\",\"cantidad\":6},
  {\"sku\":\"PT-SK-12-NG\",\"referenciaCod\":\"SK\",\"talla\":\"12\",\"tono\":\"NG\",\"calidad\":\"PRIMERA\",\"cantidad\":4}]}')" > /dev/null
REC='[{"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","tono":"NG","calidad":"PRIMERA","cantidad":6},{"sku":"PT-SK-12-NG","referenciaCod":"SK","talla":"12","tono":"NG","calidad":"PRIMERA","cantidad":4}]'
SQL_A="$VENDEDOR begin; select 'A ' || (recibir_traslado('$T', '$REC', 'Andrea')).estado; select pg_sleep(2); commit;"
SQL_B="$BODEGA select 'B ' || (recibir_traslado('$T', '$REC', 'Pedro')).estado;"
$Q -v ON_ERROR_STOP=1 -c "$SQL_A" > "$TMP/a.txt" 2>&1 &
sleep 0.5
$Q -c "$SQL_B" > "$TMP/b.txt" 2>&1 || true
wait
echo "A: $(tr '\n' ' ' < "$TMP/a.txt")"
echo "B: $(tr '\n' ' ' < "$TMP/b.txt")"
grep -q 'A RECIBIDO' "$TMP/a.txt" || { echo 'FALLA: A debía recibir'; exit 1; }
grep -q 'BD-T050 ya se recibió (lo recibió Andrea' "$TMP/b.txt" || { echo 'FALLA: B debía rechazarse (doble recepción)'; exit 1; }
N=$($Q -c "select count(*) from movimientos_producto where traslado_id = '$T' and tipo = 'TRASLADO_ENTRADA'")
[ "$N" = "2" ] || { echo "FALLA: debían quedar 2 entradas y hay $N"; exit 1; }
echo 'CONCURRENCIA DOBLE RECEPCIÓN OK'

# ---------- 3. La misma venta enviada dos veces a la vez (la cola reintentó) ----------
V='a1000000-0000-4000-8000-000000000003'
SQL_A="$VENDEDOR begin; select 'A ' || (registrar_venta($(venta $V 12 M1 MADRUGON-1 '[{"medio":"EFECTIVO","valor":200000}]' ''))).codigo;
select pg_sleep(2); commit;"
SQL_B="$VENDEDOR select 'B ' || (registrar_venta($(venta $V 12 M1 MADRUGON-1 '[{"medio":"EFECTIVO","valor":200000}]' ''))).codigo;"
$Q -v ON_ERROR_STOP=1 -c "$SQL_A" > "$TMP/a.txt" 2>&1 &
sleep 0.5
$Q -v ON_ERROR_STOP=1 -c "$SQL_B" > "$TMP/b.txt" 2>&1
wait
echo "A: $(tr '\n' ' ' < "$TMP/a.txt")"
echo "B: $(tr '\n' ' ' < "$TMP/b.txt")"
grep -q 'A M1-0012' "$TMP/a.txt" && grep -q 'B M1-0012' "$TMP/b.txt" || { echo 'FALLA: las dos debían devolver M1-0012'; exit 1; }
N=$($Q -c "select count(*) from ventas where id = '$V'")
[ "$N" = "1" ] || { echo "FALLA: la venta quedó $N veces"; exit 1; }
echo 'CONCURRENCIA VENTA REENVIADA OK'
