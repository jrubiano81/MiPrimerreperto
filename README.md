# ERP DF Jeans — Producción

Control de la producción de DF: orden de corte con consecutivo por satélite (WA001, WIG001…), envíos y recibos a
satélites, tintorería y acabados, calidad, ingreso a bodega, tableros, reportes y pagos a terceros.
Además: referencias con ficha técnica (los insumos de cada orden salen solos), inventario de telas por rollo e
insumos con kardex, producto terminado por bodega y etiquetas con código de barras Code 128 para la impresora TSC.
Punto de venta (v4): caja por celular que vende sin internet (Vender, Ventas, Clientes y cartera, Caja con cierre),
traslados bodega ↔ puestos, conteo físico e inventario inicial, y reportes de ventas, cartera y rotación.

## Probarlo en el computador
```bash
cd app
npm install
npm run dev        # abre http://localhost:5173
```
Sin configurar nada funciona en **modo local** (los datos quedan en ese navegador). En *Maestros* está el botón
"Cargar datos de ejemplo" para ver el sistema con lotes en distintas etapas, rollos e insumos.
(Los datos locales de la versión anterior, con bases, no se cargan en esta versión.)

## Pruebas
```bash
cd app && npm test && npx tsc -b
```
Base de datos (Postgres local): `bash supabase/pruebas/correr.sh`.

## Publicarlo para el equipo
Sigue `docs/despliegue.md` (Supabase + Vercel).

Plan, fases e ideas: `PLAN.md`. Datos del negocio: `docs/memoria-negocio.md`.
