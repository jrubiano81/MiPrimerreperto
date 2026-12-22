#!/usr/bin/env bash
# Una venta que EMPIEZA antes y TERMINA después de la bajada de otro celular no se puede perder.
# A abre su transacción y se demora; mientras tanto B guarda y un celular se pone al día; luego A termina.
# La siguiente bajada tiene que traer la de A (con un consecutivo o una hora como marca, se perdería).
set -euo pipefail
DB=${DB:-df_prueba}
ADMIN="set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';"
Q="psql -X -q -t -A -v ON_ERROR_STOP=1 -d $DB"
cliente() { echo "select guardar_cliente('{\"id\":\"$1\",\"nombre\":\"$2\",\"tipo\":\"DETAL\"}');"; }
A='c0000000-0000-4000-8000-0000000000d1'; B='c0000000-0000-4000-8000-0000000000d2'

$Q -c "$ADMIN begin; $(cliente $A 'Lenta') select pg_sleep(2); commit;" > /dev/null &
sleep 0.7
$Q -c "$ADMIN $(cliente $B 'Rápida')" > /dev/null
MARCA=$($Q -c "$ADMIN select cambios_desde(null) ->> 'hasta'")
[ "$($Q -c "select count(*) from clientes where id = '$A'")" = 0 ] || { echo 'FALLA: A no debía haber terminado'; exit 1; }
wait
N=$($Q -c "select count(*) from clientes where id = '$A' and cambio >= $MARCA")
[ "$N" = 1 ] || { echo 'FALLA: se perdió el cambio que terminó tarde'; exit 1; }
[ "$($Q -c "select cambio < (select cambio from clientes where id = '$B') from clientes where id = '$A'")" = t ] || { echo 'FALLA: la prueba no probó nada'; exit 1; }
echo 'CONCURRENCIA SINCRONIZAR OK'
