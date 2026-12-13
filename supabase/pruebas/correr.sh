#!/usr/bin/env bash
# Corre migraciones + semilla + pruebas en un Postgres LOCAL. Uso: bash supabase/pruebas/correr.sh
# (como un usuario que pueda crear bases, p. ej. postgres). Crea y borra las bases df_migracion y df_prueba.
# En df_prueba, 0005 se aplica DESPUÉS de las pruebas v2 (como en la nube, sobre datos existentes); antes se borran las
# tablas temporales que usan el tipo de fila de remisiones (0005 le agrega columnas). 0006 (punto de venta) se aplica
# después de las pruebas de arreglos, y luego otra vez la semilla (carga las cajas).
set -euo pipefail
cd "$(dirname "$0")/.."
PSQL="psql -X -q -v ON_ERROR_STOP=1"

echo '== 1. Migración de datos v1 (con bases) → v2 =='
dropdb --if-exists df_migracion && createdb df_migracion
$PSQL -d df_migracion \
  -f pruebas/00_auth_falso.sql \
  -f migrations/0001_esquema.sql -f migrations/0002_funciones.sql -f migrations/0003_seguridad.sql \
  -f pruebas/migracion_v1_datos.sql \
  -f migrations/0004_inventario.sql -f migrations/0004_inventario.sql \
  -f migrations/0005_arreglos.sql -f migrations/0005_arreglos.sql \
  -f migrations/0006_punto_venta.sql -f migrations/0006_punto_venta.sql \
  -f seed.sql -f seed.sql \
  -f pruebas/ayudantes.sql -f pruebas/migracion_revisar.sql

echo '== 2. Base nueva: esquema, seguridad, consecutivos e inventario; luego 0005 y arreglos; luego 0006 y punto de venta =='
dropdb --if-exists df_prueba && createdb df_prueba
$PSQL -d df_prueba \
  -f pruebas/00_auth_falso.sql \
  -f migrations/0001_esquema.sql -f migrations/0002_funciones.sql -f migrations/0003_seguridad.sql \
  -f migrations/0004_inventario.sql \
  -f seed.sql \
  -f pruebas/ayudantes.sql -f pruebas/pruebas.sql -f pruebas/pruebas_inventario.sql \
  -c 'drop table r, rr, rr2, rr3' \
  -f migrations/0005_arreglos.sql \
  -f pruebas/pruebas_arreglos.sql \
  -f migrations/0006_punto_venta.sql \
  -f seed.sql \
  -f pruebas/pruebas_punto_venta.sql

echo '== 3. Concurrencia =='
bash pruebas/concurrencia.sh
bash pruebas/concurrencia_inventario.sh
bash pruebas/concurrencia_arreglos.sh
bash pruebas/concurrencia_punto_venta.sh
echo 'TODAS LAS PRUEBAS PASARON'
