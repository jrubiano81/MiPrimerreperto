# Plan — ERP DF Jeans (producción primero)

**Objetivo:** saber en todo momento dónde está cada prenda cortada, quién la tiene, cuánto se demora, cuánto volvió
buena y cuánto hay que pagar o reclamar a cada tercero. Todo arranca en la orden de corte y cada satélite lleva su
propio consecutivo (WA001, WIG001…), que es el código con el que se identifican las prendas en calidad.

## Flujo que controla el sistema

```
ORDEN DE CORTE (sede) ── elige satélite → código WA014
   │  curva por talla y base (Índigo / Negro / APT), tela usada, trazo
   ▼
ENVÍO a CONFECCIÓN (satélite)  → insumos entregados (cremalleras, etiquetas, garras)
RECIBO de confección           → buenas / defecto / faltante
   ▼
ENVÍO a TINTORERÍA             → aquí se decide el TONO por talla (desde índigo 9 tonos, desde negro 3)
RECIBO de tintorería
   ▼
[GARRA en satélite — opcional]
   ▼
ENVÍO a ACABADOS (tercero)     → remate, botón, etiqueta, cartón
RECIBO de acabados
   ▼
CALIDAD (sede)                 → 1ra / 2da con motivo y responsable
   ▼
INGRESO A BODEGA               → SKU CAT-REF-TALLA-TONO (PT-SK-10-NG)
```

## Fases

| Fase | Qué incluye | Estado |
|---|---|---|
| 1. Producción (piloto local) | Maestros (satélites con prefijo, tintorerías, acabados, referencias, tonos, telas); orden de corte con consecutivo por satélite; envíos y recibos por etapa con validaciones; calidad; ingreso a bodega; tablero por satélite; reportes (cortes por satélite, tintorería primarios/secundarios); liquidación a terceros; impresión de orden y rótulo de lote | Listo para piloto (modo local) |
| 2. Nube y usuarios | Base de datos Supabase, consecutivo atómico en SQL, roles (admin, corte, bodega, vendedor), despliegue web, copia de seguridad | Base de datos lista y probada; falta pantalla de ingreso con usuario y crear la cuenta en Supabase |
| 3. Inventario y ventas | Unir con el "DF ERP" actual: stock por sitio, POS móvil en el Madrugón con lector por cámara, comprobante por WhatsApp, códigos de barras | Siguiente |
| 4. Insumos y costos | Kardex de tela e insumos, consumo real vs estándar, costo real por lote vs estándar, margen por referencia | Después |

## Equipo de agentes (Fase 1 y 2)

| Agente | Entrega |
|---|---|
| Director (Opus) | Modelo de datos, contrato `Repo`, arquitectura, integración, revisión y commits |
| dominio | Reglas y cálculos con pruebas: consecutivo, balance del lote, validaciones, liquidación, reportes, costos, SKU/EAN |
| nube | Esquema Supabase, función atómica del consecutivo, seguridad por rol, vistas de reportes, `SupabaseRepo`, guía de despliegue |
| cortes | Capa local + semillas con datos reales, maestros, lista y nueva orden de corte, impresión de orden y rótulo |
| flujo | Detalle del lote con línea de tiempo, formularios de envío/recibo/tintorería/calidad/ingreso |
| reportes | Tablero de producción, tablero de satélites, reportes y pagos a terceros |

## Decisiones tomadas (se pueden cambiar)
- Después de WA999 sigue WA1000; un código nunca se repite, ni anulado.
- Cambiar de satélite solo antes del primer envío a confección: la orden vieja queda anulada y la nueva toma el siguiente código del nuevo satélite.
- Solo se anula una orden que no ha salido a ningún taller.
- Base APT puede ir a cualquier tono mientras se define.
- Lo recibido con defecto sigue al siguiente paso; se decide en calidad.
- Si el taller "cierra la entrega", lo que no devolvió queda como faltante para reclamar.
- Acabados quedó con tarifa $0 hasta saber el taller y el precio.

## Preguntas abiertas (para Julián)
1. Faltan 2 de los 6 satélites: nombre y prefijo.
2. ¿Quién hace los acabados (nombre del taller) y cuánto cobra por prenda?
3. Base APT: ¿a qué tonos puede ir? ¿Existe el tono "Hielo" (código)?
4. Al llegar a WA999, ¿sigue WA1000 o se reinicia? (el sistema hoy sigue WA1000 para no repetir códigos)
5. Calidad e ingreso a bodega, ¿siguen en sede?
6. ¿La garra la pone el satélite después de tintorería en todos los lotes o solo en algunos?
7. ¿Se le descuenta al satélite el faltante y la segunda? ¿A qué valor?
8. Nombres correctos: ¿Abuanza o Aubanza? ¿Wilmar o Wilmer Gámez?

## Ideas de mejora (priorizadas)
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
