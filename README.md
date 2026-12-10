# ERP DF Jeans — Producción

Control de la producción de DF: orden de corte con consecutivo por satélite (WA001, WIG001…), envíos y recibos a
satélites, tintorería y acabados, calidad, ingreso a bodega, tableros, reportes y pagos a terceros.

## Probarlo en el computador
```bash
cd app
npm install
npm run dev        # abre http://localhost:5173
```
Sin configurar nada funciona en **modo local** (los datos quedan en ese navegador). En *Maestros* está el botón
"Cargar datos de ejemplo" para ver el sistema con 9 lotes en distintas etapas.

## Pruebas
```bash
cd app && npm test && npx tsc -b
```
Base de datos (Postgres local): `bash supabase/pruebas/correr.sh`.

## Publicarlo para el equipo
Sigue `docs/despliegue.md` (Supabase + Vercel).

Plan, fases e ideas: `PLAN.md`. Datos del negocio: `docs/memoria-negocio.md`.
