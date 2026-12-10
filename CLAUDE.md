# ERP DF Jeans — guía para agentes

App web móvil-primero para controlar la producción de una fábrica de jeans que solo corta en sede y terceriza
confección (satélites), tintorería y acabados. Todo el texto de la app en español colombiano, plata en COP enteros.

- Plan y fases: `PLAN.md`. Datos reales del negocio: `docs/memoria-negocio.md` (úsalos para semillas y ejemplos).
- Código en `app/` (React 19 + TypeScript + Vite). Comandos desde `app/`: `npm test`, `npx tsc -b`, `npm run build`.

## Reglas de oro del negocio
1. Todo empieza en la **orden de corte**, y la orden nace con su **satélite** elegido.
2. Cada satélite tiene su **consecutivo propio**: prefijo + 3 dígitos (WA001, WA002… WIG001…). Nunca se repite ni se
   reutiliza, ni si la orden se anula. Después de 999 sigue WA1000.
3. Se corta en base **Índigo, Negro o APT**; el **tono** aparece en tintorería y con ese tono entra al inventario.
4. Nunca se envía más de lo que hay ni se recibe más de lo que el tercero tiene. Lo que no vuelve es **faltante**.
5. Solo la **primera** de calidad entra como inventario vendible; la segunda entra marcada como segunda.

## Arquitectura
- `app/src/domain/` — reglas y cálculos PUROS (sin React, sin red). Todo probado con Vitest (`*.test.ts`).
  `types.ts` es el contrato: solo se AGREGA, nunca se renombra ni borra.
- `app/src/data/` — interfaz `Repo` (`repo.ts`) y sus implementaciones: `localRepo.ts` (navegador) y
  `supabaseRepo.ts` (nube). Toda escritura valida con `domain` y lanza `RepoError`.
- `app/src/ui/` — pantallas. `hooks.ts` (`useDatos`, `useUsuario`) y `format.ts` son compartidos.
  Las páginas viven en `ui/pages/<Nombre>.tsx` y se cargan solas por nombre desde `App.tsx`.
- `supabase/` — esquema SQL, función atómica del consecutivo, seguridad por rol, semillas.

## Dueños de archivos (trabajo en paralelo: no edites archivos de otro dueño)
| Dueño | Archivos |
|---|---|
| director | `ui/components/CurvaGrid.tsx`, `App.tsx`, `main.tsx`, `index.css`, `domain/types.ts`, `data/repo.ts`, `data/index.ts`, `ui/hooks.ts`, `ui/format.ts`, `PLAN.md`, `CLAUDE.md` |
| dominio | `domain/*.ts` (menos `types.ts`) y sus pruebas |
| nube | `supabase/**`, `data/supabaseRepo.ts`, `docs/despliegue.md` |
| cortes | `data/localRepo.ts`, `data/seed.ts`, `ui/pages/{Cortes,NuevaOrden,ImprimirOrden,Maestros}.tsx` |
| flujo | `ui/pages/{Lote,Registrar}.tsx`, `ui/flujo/**` |
| reportes | `ui/pages/{Tablero,Satelites,Reportes,Pagos}.tsx`, `ui/reportes/**` |

Si necesitas un cambio en un archivo ajeno (por ejemplo un campo nuevo en `types.ts`), NO lo hagas: déjalo escrito
en tu informe final como "Pedido al director".

## Estilo
- Pantallas pensadas para el celular: botones de 44 px mínimo, una columna, tablas con scroll horizontal.
- Clases ya definidas en `index.css`: `page`, `panel`, `btn`, `btn primary`, `chip ok|bad|cu`, `codigo`, `err`,
  `muted`, `scroll`, `n` (números a la derecha). Agrega CSS propio en un `*.module.css` junto a tu página si hace falta.
- Confirmación grande antes de guardar movimientos de inventario ("Vas a ENVIAR 120 piezas de WA014 a …").
- Sin dependencias nuevas sin necesidad real; si agregas una, dilo en el informe.
- No hagas `git commit` ni `git push`: el director integra y hace los commits.
