# Plan — ERP DF Jeans (producción primero)

**Objetivo:** saber en todo momento dónde está cada prenda cortada, quién la tiene, cuánto se demora, cuánto volvió
buena y cuánto hay que pagar o reclamar a cada tercero. Todo arranca en la orden de corte y cada satélite lleva su
propio consecutivo (WA001, WIG001…), que es el código con el que se identifican las prendas en calidad.

## Flujo que controla el sistema

```
FICHA TÉCNICA de la referencia  → qué insumos lleva cada prenda (cremallera azul/negra 10/12/15 cm por talla…)
INVENTARIO de tela por ROLLO     → cada rollo con su ancho medido → ancho promedio para el trazo
   ▼
ORDEN DE CORTE (sede) ── elige satélite → código WA014
   │  curva por talla, tela, ancho promedio, metros estimados, insumos calculados solos
   │  tela usada por rollo → se descuenta del inventario
   ▼
ENVÍO a CONFECCIÓN (satélite)  → insumos propuestos por la ficha → se descuentan del inventario
RECIBO de confección           → buenas / defecto / faltante
   ▼
ENVÍO a TINTORERÍA             → aquí se decide el TONO por talla (cualquier tono activo)
RECIBO de tintorería
   ▼
[GARRA en satélite — opcional]
   ▼
ENVÍO a ACABADOS (tercero)     → remate, botón, etiqueta, cartón
RECIBO de acabados
   ▼
CALIDAD (sede)                 → 1ra / 2da con motivo y responsable
   ▼
INGRESO A BODEGA               → SKU CAT-REF-TALLA-TONO (PT-SK-10-NG; segunda -2DA)
   ▼                              → código de barras Code 128 automático (77000000001…)
ETIQUETAS para la TSC          → impresión directa (driver) o archivo TSPL (.prn)
```

## Fases

| Fase | Qué incluye | Estado |
|---|---|---|
| 1. Producción (piloto local) | Maestros (satélites con prefijo, tintorerías, acabados, referencias, tonos, telas); orden de corte con consecutivo por satélite; envíos y recibos por etapa con validaciones; calidad; ingreso a bodega; tablero por satélite; reportes (cortes por satélite, tintorería primarios/secundarios); liquidación a terceros; impresión de orden y rótulo de lote | Listo para piloto (modo local) |
| 2. Nube y usuarios | Base de datos Supabase, consecutivo atómico en SQL, roles (admin, corte, bodega, vendedor), despliegue web, copia de seguridad | Base de datos lista y probada; falta pantalla de ingreso con usuario y crear la cuenta en Supabase |
| 1b. Referencias e inventario de materiales | Se quitan las bases. Ficha técnica por referencia; inventario de telas por rollo (ancho promedio) e insumos con kardex; insumos de cada orden calculados solos y descontados al entregar; eficiencia de corte; producto terminado por SKU y bodega; códigos de barras automáticos y etiquetas para la TSC | Listo para piloto (modo local); nube lista y probada en Postgres local |
| 1c. Arreglos en calidad | Calidad con primera / segunda / arreglo / baja; remisión de arreglo automática al responsable; recibo de arreglo y re-inspección; cobro de bajas y faltantes a precio por mayor en la liquidación | Listo para piloto (modo local); nube probada en Postgres local |
| 3. Punto de venta | Caja sin internet por celular (prefijo por caja), lector por cámara, precio por mayor desde 5 prendas o una curva, precio de segunda, pagos efectivo/Nequi/Daviplata/llave/crédito, recibo por WhatsApp, clientes y cartera con abonos, cambios y devoluciones, base/gastos/cierre de caja, traslados bodega ↔ puestos, conteo físico e inventario inicial, reporte de ventas, cartera y rotación | Listo para piloto (modo local, abre sin internet); nube probada en Postgres local; falta probar la cámara en un Android real |
| 4. Costos y margen | Costo real por lote vs estándar, margen por referencia, compras sugeridas | Después |

## Equipo de agentes (Fase 1 y 2)

| Agente | Entrega |
|---|---|
| Director (Opus) | Modelo de datos, contrato `Repo`, arquitectura, integración, revisión y commits |
| dominio | Reglas y cálculos con pruebas: consecutivo, balance del lote, validaciones, liquidación, reportes, costos, SKU/EAN |
| nube | Esquema Supabase, función atómica del consecutivo, seguridad por rol, vistas de reportes, `SupabaseRepo`, guía de despliegue |
| cortes | Capa local + semillas con datos reales, maestros, lista y nueva orden de corte, impresión de orden y rótulo |
| flujo | Detalle del lote con línea de tiempo, formularios de envío/recibo/tintorería/calidad/ingreso |
| reportes | Tablero de producción, tablero de satélites, reportes y pagos a terceros, eficiencia de corte |
| inventario | Inventario de telas por rollo, insumos, producto terminado, kardex, etiquetas con código de barras para la TSC, traslados y conteo físico |
| pos | Caja (vender), ventas, clientes y cartera, cuadre y cierre de caja |

## Decisiones tomadas (se pueden cambiar)
- **Sin bases** (dic 2026): la curva es solo por talla; el color de partida lo da la tela; en tintorería se puede
  escoger cualquier tono activo.
- Los insumos salen de la ficha técnica de la referencia. Una línea puede aplicar solo a ciertas tallas (12 cm en
  06/08/10, 15 cm en 12–20) y solo a ciertas telas (cremallera negra con telas negras).
- La falta de stock de tela o insumos AVISA pero no bloquea la producción (al arrancar el inventario no estará completo).
- Si un rollo queda negativo, no se bloquea: se marca en rojo para revisar el consumo anotado. Si un rollo se acaba
  en la mesa y el sistema todavía le ve metros, el botón "Se acabó" deja esa diferencia como faltante del proveedor.
- Códigos de barras: se respetan los 1056 del catálogo de Kondory; los SKUs nuevos siguen desde 77000001057. La
  segunda tiene su propio SKU (`-2DA`) y su propio código.
- Calidad: cada prenda sale como primera, segunda, arreglo o dañada. El arreglo va al tercero que la dañó con remisión
  automática, no se paga, y al volver se revisa otra vez. Dañadas, faltantes y lo que no devuelven de arreglo se cobran
  al responsable a precio por mayor. Los faltantes normales también (confirmado por Julián, dic 2026).
- Por defecto, arreglos por costura/garra/botón/cremallera/talla van al satélite; por tono/mancha, a la tintorería.
- Etiqueta por defecto 50×25 mm, 1 columna, 203 dpi (todo configurable en la pantalla de etiquetas).
- Después de WA999 sigue WA1000; un código nunca se repite, ni anulado.
- Cambiar de satélite solo antes del primer envío a confección: la orden vieja queda anulada y la nueva toma el siguiente código del nuevo satélite.
- Solo se anula una orden que no ha salido a ningún taller.
- Lo recibido con defecto sigue al siguiente paso; se decide en calidad.
- Si el taller "cierra la entrega", lo que no devolvió queda como faltante para reclamar.
- Acabados quedó con tarifa $0 hasta saber el taller y el precio.

## Punto de venta — lo que dijo Julián (dic 2026)
- Señal en el Madrugón: a veces sí, a veces no → el POS debe funcionar SIN internet y sincronizar después.
- Pagos: efectivo, Nequi, Daviplata y llave (Bre-B). Crédito solo a unos pocos mayoristas (cartera por cliente).
- Precio por mayor: desde una curva completa de una referencia o desde 5 prendas.
- Arreglos: el satélite y la tintorería tienen que arreglar; si no, se les cobra a precio por mayor. Las dañadas se le
  cobran al responsable. Los faltantes se descuentan igual que las dañadas.
- Segundas: SÍ se venden, a un precio menor (falta el precio por referencia → campo "Precio de segunda").
- Bodega también puede registrar el recibo de arreglos.

### Cómo quedó diseñado (v4)
- **Caja = celular.** Cada celular que vende se registra una vez como caja con prefijo (M1, M2, BD). Las ventas se
  numeran M1-0001, M1-0002… en el mismo celular, aunque no haya señal; al volver la señal suben solas. Si se reenvía
  la misma venta no se duplica (va con un id único hecho en el celular).
- **La app abre sin internet** (se queda guardada en el celular) y la caja trabaja con el último catálogo, precios y
  stock que bajó. Vender algo que el sistema no ve en stock avisa pero no bloquea.
- **Precio**: por defecto detal; pasa solo a mayor cuando la venta llega a 5 prendas o trae una curva completa de una
  referencia (una de cada talla). El vendedor puede marcar mayor a mano (queda anotado) y rebajar un precio (queda la
  rebaja en el cuadre).
- **Cambios y devoluciones** (no se devuelve dos veces ni por más de lo que pagó; el cambio de una venta por mayor sigue por mayor) en la misma pantalla de vender: lo que devuelve va en negativo; si viene buena vuelve al
  stock, si viene con defecto no, y se anota el lote (WA001) para saber qué satélite la hizo.
- **Crédito**: solo clientes que un administrador autoriza, con cupo y plazo. Los abonos pagan primero la deuda más
  vieja. La pantalla de clientes muestra quién debe, cuánto está vencido y cuántos días.
- **Cuadre**: base, gastos y retiros en efectivo; al cerrar, el sistema dice cuánto efectivo debe haber, por medio de
  pago lo que entró, y la diferencia contra lo contado.
- **Traslados**: bodega escanea lo que manda; sale del stock de bodega al enviar y entra al puesto cuando el puesto lo
  recibe escaneando. Lo que no llega queda como diferencia.
- **Conteo físico**: se escanea todo lo de un sitio y el sistema deja ajustes por las diferencias. El primer conteo
  de cada sitio carga el inventario que ya existía antes del sistema.

### Pendientes técnicos del punto de venta
- Unificar los dos lectores de código (`ui/inventario/Escaner.tsx` y el de `ui/pos/`).
- `recibirTraslado` con fecha opcional por si el puesto lo registra días después.
- Sin señal, una caja puede fiar por encima del cupo (solo ve su última copia); la nube lo rechaza al subir y la venta
  queda marcada en la cola para que el administrador la revise.
- Listo (dic 2026): pantalla para entrar con usuario en la nube; el precio y el "por mayor a mano" solo los ve el
  administrador (la nube también lo exige). Pendiente: ocultar en pantalla las demás cosas de administrador (anular,
  crédito, cajas) según el rol; hoy la nube las rechaza pero la pantalla todavía las muestra.
- La sesión "Unificar el balance del lote en el dominio" trabaja en otra rama (domain/balance.ts, localRepo.ts,
  supabaseRepo.ts): al unirla con esta hay que revisar choques con la v4 en localRepo y supabaseRepo.

## Preguntas abiertas (para Julián)
1. **Impresora TSC**: modelo exacto (TE200, TE210, TTP-244…), tamaño de la etiqueta en mm, cuántas por fila, si
   imprimes desde un PC con Windows o desde el celular, y si la etiqueta lleva precio.
2. **Cremallera de 10 cm**: ¿en qué referencias y tallas va? ¿Cuánto vale?
3. **Chaquetas**: ¿qué insumos llevan (botones, remaches, cuántos)?
4. Faltan 2 de los 6 satélites: nombre y prefijo.
5. ¿Quién hace los acabados (nombre del taller) y cuánto cobra por prenda?
6. ¿Existe el tono "Hielo"? ¿Qué código lleva?
7. Al llegar a WA999, ¿sigue WA1000 o se reinicia? (el sistema hoy sigue WA1000 para no repetir códigos)
8. Calidad e ingreso a bodega, ¿siguen en sede?
9. ¿La garra la pone el satélite después de tintorería en todos los lotes o solo en algunos?
10. ~~¿Se le descuenta al satélite el faltante?~~ Sí, a precio por mayor, igual que las dañadas (dic 2026).
11. Nombres correctos: ¿Abuanza o Aubanza? ¿Wilmar o Wilmer Gámez?
12. ~~Precio de la segunda~~ Julián lo pone a mano por referencia en "Precio de segunda" (dic 2026).
13. ~~Celulares~~ Android → lectura directa con la cámara. Se instala como APK (PWABuilder / TWA), sin Play Store.
14. ~~Rebajas~~ Sin rebaja: el precio solo lo cambia el administrador.
15. ~~Celulares por puesto~~ Uno por puesto (M1, M2); en temporada se agrega otro desde Caja → "+ Agregar otro celular".

## Ideas nuevas para complementar (dic 2026)
1. **Rótulo con código de barras en cada rollo**: al cortar se escanea el rollo y la tela se descuenta sola.
2. **Compras sugeridas**: con las órdenes planeadas y la ficha técnica, el sistema dice cuánta tela y cuántas
   cremalleras pedir y a quién, antes de quedarse sin stock.
3. **Kardex de insumos por satélite**: cuántas cremalleras tiene cada taller contra las prendas que ha devuelto.
4. **Planeación de corte por inventario de producto terminado**: qué referencia/talla/tono se está agotando → orden
   de corte sugerida con curva.
5. **Traslados bodega ↔ Madrugón** con escaneo de etiquetas (lo que sale de bodega y llega al puesto).
6. **Conteo físico con el celular**: escanear prendas por bodega y el sistema muestra diferencias.
7. **Partida/lote de la tela**: no mezclar en un mismo corte rollos de partidas distintas (cambian de tono en tintorería).
8. **Etiqueta con el código del lote** (WA001) para saber qué satélite hizo la prenda si la devuelven.
9. **Costo de la orden al crearla**: tela + insumos + satélite + tintorería estimados antes de cortar.
10. **Códigos GS1 reales** (EAN-13) si algún día venden a cadenas o almacenes de cadena: hoy el 770… es interno.

## Ideas de mejora (priorizadas, primera tanda)
1. **Rótulo QR por lote**: se imprime con la orden y va pegado al paquete. En cada estación se escanea con el
   celular y el formulario sale ya lleno con el lote. Menos digitación, cero confusión de códigos.
2. **Remisión por WhatsApp al tercero**: al enviar o recibir, el sistema arma el mensaje con el código, la curva y la
   fecha de regreso. Queda constancia de lo que se entregó y el satélite no puede decir que recibió menos.
3. **Ficha del satélite (calificación)**: % de segundas, faltantes, días promedio y cumplimiento. Al crear la
   orden, el sistema sugiere a quién darle el corte según la carga que tiene y su calidad.
4. **Pagos semanales automáticos**: liquidación por tercero con descuento de faltantes, comprobante en PDF y por WhatsApp.
5. **Control de insumos en el taller**: cremalleras y garras entregadas contra prendas devueltas. Así se ven las fugas.
6. **Decidir el tono al final**: como el tono sale en tintorería, el sistema sugiere qué tonos mandar según lo que se
   vende y las curvas rotas del inventario. Así se produce lo que de verdad rota.
7. **Alertas**: lote atrasado en satélite, tintorería que pasó 8 días, faltantes sin reclamar.
8. **Fotos de evidencia** en recogida y calidad (defectos), con firma de quien entrega.
9. **Código del satélite en la etiqueta de la prenda**: si un cliente devuelve, se sabe qué taller la hizo.
10. **Eficiencia de corte**: tela usada real contra consumo estándar por referencia. Muestra desperdicio de trazo.
