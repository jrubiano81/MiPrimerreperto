# Memoria del negocio — DF Jeans (para configurar el ERP)

Recopilado el 10 dic 2026 de: doc "ERP DF Jeans – Plan e información necesaria" (1 dic 2026), correos con Kondory
(jun–jul 2026), adjuntos (Catálogo de referencias, Costos, Procesos Tintorería, Proveedores, Formularios de
producción, Parametrización ERP) y el artefacto "DF ERP".

## Empresa
- Razón social: Alba Lucía Pinzón Baracaldo. Marca: DF — Design/Dreams Your Future. Bogotá.
- Administra: Julián Rubiano. Horario: lunes a viernes 8 am – 5 pm.
- ~5.000 prendas/mes (60.000/año). Costos calculados con base 3.000 prendas/mes.
- Sitios: 1 bodega principal + 2 puestos en El Madrugón (sin energía fija: todo desde el celular).
- Usuarios iniciales: 2 administradores, 2 vendedores.
- Contabilidad: Cuental (no requiere integración).
- En sede SOLO se corta. Confección, tintorería y acabados son tercerizados.

## Flujo de producción (formularios físicos que ya existen)
1. **Orden de corte (CRT)**: No., fecha, colección, mercado, REF, descripción, cantidad total. Curva por talla y por
   base (Índigo / Negro / APT). Tela, ancho, largo, tendido (capas), piezas trazadas, balaca sí/no, fecha de trazo,
   fecha de corte, tela usada por base (metros o kilos). Firma: cortó / revisó.
   - "El jean va en índigo, negro o APT — nunca en colores."
2. **Entrega a satélite (ENT)**: orden/lote, taller, REF, fecha de regreso, tipo de trabajo, piezas entregadas por talla
   y base. Insumos entregados: cremallera 12 cm (tallas 6/8/10) o 15 cm (12–20), azul si base índigo / negra si base
   negro; etiqueta de talla según curva; instrucciones de lavado (1 por prenda); garras (1 por prenda).
   - "La cantidad entregada NO puede ser mayor a la cortada."
3. **Tintorería (TIN)**: por base, se escribe la cantidad en la fila del tono que se va a hacer, por talla. Ese tono es
   el color con que entra al inventario.
   - Desde ÍNDIGO: Industrial, Medio Oscuro, Medio, Medio Claro, Frosteado Medio, Frosteado Mat. Bebé,
     Frosteado Mat. Verde, Verdoso, Frosteado Achocolatado.
   - Desde NEGRO: Negro, Gris, Gris Frosteado.
   - APT (apta para teñir): sin tabla en el formulario → PREGUNTA ABIERTA (por ahora: cualquier tono).
   - Total enviado / total recibido, fecha envío / regreso, receta.
4. **Garra**: según parametrización, el satélite pone la garra después de tintorería (paso opcional en la ruta).
5. **Recogida a sede (REC)**: por talla: entregado, recibido bueno, con defecto, faltante ("anota el faltante para
   reclamar al taller"). ¿Lote completo? sí/no.
6. **Acabados**: antes en sede (3 operarios: remate, botón, etiqueta, cartón); AHORA tercerizado.
7. **Control de calidad (CAL)**: por talla: revisado, aprobado (1ra), rechazado (2da). Motivos: costura, mancha, tono,
   talla mala, garra, botón, cremallera, otro. "Solo lo aprobado (1ra) pasa al ingreso a inventario."
8. **Ingreso a inventario (INV)**: origen (producción, lote terminado, devolución, inventario inicial), tono final, por
   talla la cantidad. Antes de guardar: "Vas a INGRESAR ___ piezas de ___ ___" + botón verde "SÍ, GUARDAR".

## Satélites y consecutivo (pedido a Kondory el 17 jun 2026)
- Cada orden de corte muestra satélite y tintorería asignados.
- Código consecutivo automático POR SATÉLITE, 001 a 999, secuencia independiente por satélite.
- "Este código lo usamos para identificar las prendas en calidad, por lo que es casi mandatorio."
- Reporte: a qué satélite fue cada corte, filtrable por satélite.

| Satélite | Prefijo | Notas (proveedores) |
|---|---|---|
| Wilkin Abuanza (en otra hoja "Aubanza") | WA | Principal. Pantalón/falda/short $7.000 (incluye garra). 15–30 días. Pago por lote. |
| Wilintong Gamez | WIG | Principal. Mismas condiciones. |
| Wilmar Gamez (en otra hoja "Wilmer") | WIM | Lotes específicos o cuando hay cupo. |
| José Quiroga | JSQ | Chaquetería (Flecos, Pretinas) $7.500; también pantalón. |

El doc del 1 dic dice 6 satélites: faltan 2 por nombre y prefijo → PREGUNTA ABIERTA.

## Tintorería
- Tintorería California (Bogotá), proveedor único. $4.200/prenda base. 3–8 días. Pago por lote procesado.
- En costos: lavandería mínima $3.800 (stone/enzimático), máxima $5.000 (bleach/teñido).

| Cód | Tono | Base | Proceso | Costo est. | Días |
|---|---|---|---|---|---|
| NG | Negro | Negro | Teñido sólido negro | 4.200–5.000 | 3–4 |
| GR | Gris | Negro | Stone wash + teñido gris | 4.200–5.000 | 4–5 |
| GF | Gris Frosteado | Negro | Bleach + teñido gris frío | 4.200–5.000 | 4–5 |
| IN | Industrial | Índigo | Stone wash estándar | 3.800–4.500 | 3–4 |
| MO | Medio Oscuro | Índigo | Stone wash moderado | 3.800–4.500 | 2–3 |
| ME | Medio | Índigo | Stone wash + enzimático | 3.800–4.500 | 3–4 |
| MC | Medio Claro | Índigo | Enzimático + suavizado | 3.800–4.200 | 2–3 |
| FM | Frosteado Medio | Índigo | Bleach parcial + stone | 4.200–5.000 | 4–5 |
| FB | Frosteado Matizado Bebé | Índigo | Bleach suave + tono azul bebé | 4.500–5.000 | 4–6 |
| FV | Frosteado Matizado Verde | Índigo | Bleach + tintura verde oliva | 4.500–5.000 | 5–6 |
| VE | Verdoso | Índigo | Teñido verde + stone | 4.200–5.000 | 4–5 |
| FA2 | Frosteado Achocolatado | Índigo | Bleach + tintura marrón | 4.500–5.000 | 5–6 |

Pendiente con Kondory (jul 2026): color "Hielo" mal clasificado como "Medio claro" → probablemente falta el tono HIELO.

## Referencias (15 bases de corte)
| Cat | Cód | Referencia | Tallas | P. mayor | P. detal | Tela / consumo |
|---|---|---|---|---|---|---|
| PT | SK | Skinny | 06–20 | 42.000 | 104.990 | Velvet 1,0 m |
| PT | AC | Americano Cross | 06–20 | 43.000 | 104.990 | CrosCros 1,14 m |
| PT | BC | Bota Campana | 06–16 | 48.000 | 114.990 | CrosCros 1,14 m |
| PT | BR | Bota Recta Rígido | 06–16 | 48.000 | 124.990 | Magnun/Oslo 1,14 m |
| PT | PL | Palazzo Licrado | 06–16 | 51.000 | 124.990 | London 1,2 m |
| PT | WL | Wideleg | 06–16 | 48.000 | 124.990 | Magnun/Oslo 1,2 m |
| PT | BG | Baggy | 06–16 | ? | ? | ? |
| PT | OB | Overol Baggy | 06–16 | ? | ? | ? |
| PT | BF | Bota Recta Flecos | 06–16 | ? | ? | ? |
| FA | FL | Falda Larga | 06–14 | 46.000 | 124.990 | CrosCros 1,14 m |
| FA | FC | Falda Corta | 06–14 | 31.000 | 74.990 | ? |
| SH | SF | Short Flecos | 06–16 | 31.000 | 74.990 | ? |
| SH | SB | Short Bota | 06–16 | 31.000 | 74.990 | ? |
| CH | CF | Chaqueta Flecos | S, M, L, XL | 39.000 | 109.990 | 0,85–0,95 m |
| CH | CP | Chaqueta Pretinas | S, M, L, XL | 39.000 | 109.990 | 0,85–0,95 m |

(En el catálogo de SKUs el precio mayor de Bota Campana aparece 49.000/47.000 según color; en Costos, 48.000 → verificar.)

## Telas (Invertex, proveedor principal; Novatex alterno)
| Tela | Base | Ancho | $/m |
|---|---|---|---|
| Magnun Negra 11.5 Onz | Negro | 1,70 | 12.600 |
| Magnun Azul 10.5 Onz | Índigo | 1,70 | 12.600 |
| Magnun Azul 12.75 Onz | Índigo | 1,70 | 12.600 |
| Velvet Azul | Índigo | 1,35 | 13.400 |
| Oslo | Índigo | 1,50 | 14.600 |
| CrosCros Black Blue | Negro | 1,50 | 13.600 |
| CrosCros Azul | Índigo | 1,50 | 13.600 |
| London Azul | Índigo | 1,50 | 14.600 |

## Costos estándar por prenda (hoja Costos)
- Cortador destajo $300; ayudante corte ~$485; trazado $2.600/m de mesa (mesa 4–5,75 m, 45 capas).
- Satélite $7.000 (incluye garra); chaqueta $7.500. Lavandería $3.800–$5.000.
- Botón $200; etiqueta talla $45; cartón $500; cremallera 12 cm $453,78 / 15 cm $537,82 (Textiles N&G).
- Terminación interna $2.907/prenda (3 operarios) → pasa a servicio externo "Mano de obra acabado" (Kondory dejó
  $297 temporal; verificar tarifa real del taller de acabados).
- Costo total aprox. $30.000–$35.700 por prenda según referencia y lavado. Margen mayorista 22–35 %.

## Reportes e indicadores pedidos
- Ventas diarias por puesto y bodega; más vendidos por ref/talla/color; inventario en tiempo real.
- Órdenes de producción abiertas vs. cerradas; cumplimiento (tiempo estimado vs. real).
- Costo de producción y margen por referencia; rotación; alertas de stock mínimo.
- Tintorería en dos tablas: colores primarios (base del corte) y secundarios (tono), lista dinámica.
- Tablero por taller satélite: completado / en proceso.
- Trazabilidad de la tela a la venta final.

## Códigos de barras y etiquetas (catálogo de Kondory)
- Formato SKU: CATEGORÍA-REF-TALLA-COLOR (ej. PT-BC-06-NG). Estándar de barras: **Code 128**.
- 1056 SKUs (15 referencias × tallas × 12 colores) con códigos **77000000001 a 77000001056**, en orden del catálogo
  (copiados en `app/src/data/codigosCatalogo.ts`). La hoja tenía columna "QR Code" vacía.
- Impresora de etiquetas: TSC (dato del dueño, dic 2026). Modelo y tamaño de etiqueta: PREGUNTA ABIERTA.
  En el correo hay una compra en Mercado Libre de una "Impresora térmica portátil inalámbrica etiquetadora" (puede ser
  otra impresora).
- Requisito de la parametrización: en el Madrugón se lee el código con la cámara del celular, sin lector físico.

## Cambio dic 2026
- El dueño pidió quitar las bases Índigo/Negro/APT del sistema. La cremallera (azul o negra; 10, 12 o 15 cm) se define
  en la ficha técnica de cada referencia.
