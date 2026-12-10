#!/usr/bin/env bash
# Corre migraciones + semilla + pruebas en un Postgres LOCAL (base df_prueba, se borra y se crea de nuevo).
# Uso: bash supabase/pruebas/correr.sh   (como un usuario que pueda crear bases, p. ej. postgres)
set -euo pipefail
cd "$(dirname "$0")/.."
dropdb --if-exists df_prueba && createdb df_prueba
psql -X -q -v ON_ERROR_STOP=1 -d df_prueba \
  -f pruebas/00_auth_falso.sql \
  -f migrations/0001_esquema.sql -f migrations/0002_funciones.sql -f migrations/0003_seguridad.sql \
  -f seed.sql -f pruebas/pruebas.sql
bash pruebas/concurrencia.sh
