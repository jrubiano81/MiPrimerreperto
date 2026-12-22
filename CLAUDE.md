# ERP DF Jeans — guía para agentes

App web móvil-primero para controlar la producción de una fábrica de jeans que solo corta en sede y terceriza
confección (satélites), tintorería y acabados. Todo el texto de la app en español colombiano, plata en COP enteros.

- Plan y fases: `PLAN.md`. Datos reales del negocio: `docs/memoria-negocio.md` (úsalos para semillas y ejemplos).
- Código en `app/` (React 19 + TypeScript + Vite). Comandos desde `app/`: `npm test`, `npx tsc -b`, `npm run build`.

## Reglas de oro del negocio
1. Todo empieza en la **orden de corte**, y la orden nace con su **satélite** elegido.
2. Cada satélite tiene su **consecutivo propio**: prefijo + 3 dígitos (WA001, WA002… WIG001…). Nunca se repite ni se
   reutiliza, ni si la orden se anula. Después de 999 sigue WA1000.
3. **Ya NO hay bases** (Índigo/Negro/APT se quitaron en dic 2026). La curva es solo por talla; el color de partida lo
   da la **tela** elegida y el **tono** se escoge en tintorería (cualquier tono activo). Con ese tono entra al inventario.
4. Nunca se envía más de lo que hay ni se recibe más de lo que el tercero tiene. Lo que no vuelve es **faltante**.
5. Solo la **primera** de calidad entra como inventario vendible; la segunda entra marcada como segunda (SKU con `-2DA`).
6. Los insumos de cada orden (cremalleras azul/negra de 10/12/15 cm, botones, etiquetas…) salen de la **ficha técnica
   de la referencia**, no se escriben a mano. La tela se descuenta por **rollo** (cada rollo tiene su ancho medido).
7. El stock de telas e insumos es la suma del **kardex** (movimientos). Nunca se guarda un saldo suelto.
8. Cada SKU recibe su **código de barras** (Code 128, serie 77000000001…) la primera vez que entra a bodega y nunca
   cambia. Los 1056 del catálogo de Kondory se respetan (`data/codigosCatalogo.ts`).
9. En **calidad** cada prenda sale como **primera**, **segunda**, **arreglo** o **baja** (dañada). El arreglo vuelve al
   tercero que la dañó con una remisión de arreglo (no se le paga otra vez) y al volver pasa otra vez por calidad.
   La baja y lo que no devuelven se le **cobra al responsable a precio por mayor**. Solo primera y segunda reciben SKU.
10. **Punto de venta** (v4): la caja vende **sin internet** y sincroniza después. Cada celular es una **caja** con
    prefijo (M1, M2, BD); sus documentos llevan id UUID del celular y código prefijo + consecutivo (M1-0001), y
    guardar dos veces el mismo id no duplica. Pagos: efectivo, Nequi, Daviplata, llave y **crédito solo a clientes
    autorizados y dentro del cupo**. **Sin rebajas**: el precio (y el "por mayor a mano") solo lo cambia un
    administrador; la nube lo exige. **Precio por mayor** desde 5 prendas o una curva completa de una referencia; la
    segunda tiene su propio precio. El stock de producto = ingresos + conteos/traslados − ventas + devoluciones que
    reingresan. Vender sin stock avisa, no bloquea.
11. **Cambios y devoluciones**: con la venta original no se devuelve lo que no llevó, ni dos veces, ni por más de lo que
    pagó. Sin la venta original entra a **precio por mayor** (solo el admin lo cambia). Cambiar prendas de una venta por mayor (llevando la misma cantidad o menos) sigue a precio por mayor. Si el
    cliente debe, la devolución se descuenta primero de su cuenta. Mismas reglas en `domain/ventas.ts` y en `0006`.

## Arquitectura
- `app/src/domain/` — reglas y cálculos PUROS (sin React, sin red). Todo probado con Vitest (`*.test.ts`).
  `types.ts` es el contrato: solo se AGREGA, nunca se renombra ni borra.
- `app/src/data/` — interfaz `Repo` (`repo.ts`) y sus implementaciones: `localRepo.ts` (navegador) y
  `supabaseRepo.ts` (nube). Toda escritura valida con `domain` y lanza `RepoError`.
- **Sincronización** (`0007` + `Copias` en `data/offline.ts`): el celular tiene copia de todo y baja solo las filas con
  `cambio >= marca`. Tabla nueva que se muestre en la app: agregarla en `0007` (arreglo de tablas y `cambios_desde`), en
  `LISTA_DE_TABLA` y `TABLAS` (`supabaseRepo.ts`), en `ListaSync` (`repo.ts`) y en `LISTAS` (`offline.ts`).
- `app/src/ui/` — pantallas. `hooks.ts` (`useDatos`, `useUsuario`) y `format.ts` son compartidos.
  Las páginas viven en `ui/pages/<Nombre>.tsx` y se cargan solas por nombre desde `App.tsx`.
- `supabase/` — esquema SQL, función atómica del consecutivo, seguridad por rol, semillas.

## Dueños de archivos (trabajo en paralelo: no edites archivos de otro dueño)
| Dueño | Archivos |
|---|---|
| director | `ui/components/{CurvaGrid,EstadoSync,Entrar}.tsx`, `index.html`, `public/{manifest.webmanifest,iconos/**,.well-known/**}`, `data/codigosCatalogo.ts`, `App.tsx`, `main.tsx`, `index.css`, `domain/types.ts`, `data/repo.ts`, `data/index.ts`, `ui/hooks.ts`, `ui/format.ts`, `PLAN.md`, `CLAUDE.md` |
| dominio | `domain/*.ts` (menos `types.ts`) y sus pruebas |
| nube | `supabase/**`, `data/supabaseRepo.ts`, `data/offline.ts`, `public/sw.js`, `docs/despliegue.md` |
| cortes | `data/localRepo.ts`, `data/seed.ts`, `ui/pages/{Cortes,NuevaOrden,ImprimirOrden,Maestros,Referencias}.tsx`, `ui/cortes/**` |
| flujo | `ui/pages/{Lote,Registrar}.tsx`, `ui/flujo/**` |
| reportes | `ui/pages/{Tablero,Satelites,Reportes,Pagos}.tsx`, `ui/reportes/**` |
| inventario | `ui/pages/{Inventario,Etiquetas,Traslados,Conteo}.tsx`, `ui/inventario/**` |
| pos | `ui/pages/{Vender,Ventas,Clientes,Caja}.tsx`, `ui/pos/**` |

Si necesitas un cambio en un archivo ajeno (por ejemplo un campo nuevo en `types.ts`), NO lo hagas: déjalo escrito
en tu informe final como "Pedido al director".

## Estilo
- Pantallas pensadas para el celular: botones de 44 px mínimo, una columna, tablas con scroll horizontal.
- Clases ya definidas en `index.css`: `page`, `panel`, `btn`, `btn primary`, `chip ok|bad|cu`, `codigo`, `err`,
  `muted`, `scroll`, `n` (números a la derecha). Agrega CSS propio en un `*.module.css` junto a tu página si hace falta.
- Confirmación grande antes de guardar movimientos de inventario ("Vas a ENVIAR 120 piezas de WA014 a …").
- Sin dependencias nuevas sin necesidad real; si agregas una, dilo en el informe.
- No hagas `git commit` ni `git push`: el director integra y hace los commits.
