-- Pruebas de 0004: rollos (R0001…), kardex, consumo de tela por orden, entrega de insumos al taller, códigos de
-- barras al ingresar a bodega, costos solo para el admin y seguridad por rol.
-- Corre DESPUÉS de pruebas.sql en la MISMA sesión (usa sus usuarios y la tabla temporal "o" de órdenes).
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
reset role;

-- ---------- Semilla v2 ----------
select pg_temp.igual((select max(codigo::bigint) from codigos_barras), 77000001056::bigint, 'último código del catálogo');
select pg_temp.igual((select jsonb_array_length(ficha) from referencias where cod = 'SK'), 9, 'ficha técnica del Skinny');
select pg_temp.igual((select tela_ids from referencias where cod = 'SK'), array['tela-velvet-azul'], 'tela sugerida del Skinny');
select pg_temp.igual((select color from telas where id = 'tela-croscros-black-blue'), 'Negra', 'color de la tela');
select pg_temp.igual((select se_entrega_en from insumos where id = 'BOTON'), 'ACABADO', 'el botón se entrega en acabados');

-- ---------- Como BODEGA: entrada de tela por rollos ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
create temp table ro as select * from registrar_rollos('[
  {"telaId":"tela-velvet-azul","fechaEntrada":"2026-12-01","factura":"F-100","partida":"P1","metros":100,"anchoM":1.48,"costoMetro":13400,"registradoPor":"Bodega"},
  {"telaId":"tela-velvet-azul","fechaEntrada":"2026-12-01","factura":"F-100","partida":"P1","metros":80,"anchoM":1.52,"costoMetro":13400,"registradoPor":"Bodega"},
  {"telaId":"tela-magnun-negra-115","fechaEntrada":"2026-12-02","factura":"F-101","metros":60,"anchoM":1.68,"registradoPor":"Bodega"}]'::jsonb);
select pg_temp.igual((select string_agg(codigo, ',' order by numero) from ro), 'R0001,R0002,R0003', 'códigos de rollo');
select pg_temp.igual((select proveedor from ro where codigo = 'R0003'), 'Invertex', 'proveedor por defecto: el de la tela');
select pg_temp.igual((select string_agg(tipo || ' ' || cantidad::text, ',' order by numero) from movimientos_material),
  'ENTRADA 100.000,ENTRADA 80.000,ENTRADA 60.000', 'una ENTRADA por rollo en el kardex');
select pg_temp.igual((select string_agg(numero::text, ',' order by numero) from movimientos_material), '1,2,3', 'número del kardex');
select pg_temp.igual((select count(*) from rollos_tela), 3::bigint, 'bodega ve los rollos');
select pg_temp.debe_fallar($$select costo_metro from rollos_tela$$, 'permission denied');
select pg_temp.debe_fallar($$select * from rollos_tela$$, 'permission denied');
select pg_temp.debe_fallar($$select costo_unitario from movimientos_material$$, 'permission denied');
select pg_temp.debe_fallar($$select precio_metro from telas$$, 'permission denied');
select pg_temp.igual((select count(*) from costos), 0::bigint, 'bodega no ve costos');
select pg_temp.debe_fallar($$select registrar_rollos('[{"telaId":"tela-oslo","metros":0,"anchoM":1.5}]')$$, 'escriba los metros');
select pg_temp.debe_fallar($$select registrar_rollos('[{"telaId":"no-existe","metros":10,"anchoM":1.5}]')$$, 'elija la tela');
select pg_temp.debe_fallar($$select registrar_rollos('[{"telaId":"tela-oslo","metros":10,"anchoM":150}]')$$, 'no es posible');
select pg_temp.debe_fallar($$select registrar_rollos('[]')$$, 'No hay rollos');
-- Si un rollo de la lista falla, no queda ninguno (todo o nada) y el código no se gasta.
select pg_temp.debe_fallar($$select registrar_rollos('[{"telaId":"tela-oslo","metros":10,"anchoM":1.5},{"telaId":"tela-oslo","metros":-1,"anchoM":1.5}]')$$, 'Rollo 2');
select pg_temp.igual((select count(*) from rollos_tela), 3::bigint, 'todo o nada');
-- Corregir datos del rollo sí; el código, la tela y los metros no.
update rollos_tela set partida = 'P1-B' where codigo = 'R0002';
select pg_temp.igual((select partida from rollos_tela where codigo = 'R0002'), 'P1-B', 'bodega corrige la partida');
select pg_temp.debe_fallar($$update rollos_tela set metros = 500 where codigo = 'R0002'$$, 'permission denied');
select pg_temp.debe_fallar($$update rollos_tela set codigo = 'R0009' where codigo = 'R0002'$$, 'permission denied');
select pg_temp.debe_fallar($$delete from rollos_tela where codigo = 'R0002'$$, 'permission denied');

-- Insumos: entradas, devolución y ajuste a mano; lo demás lo crea el sistema.
select registrar_movimiento_material('{"fecha":"2026-12-03","tipo":"ENTRADA","material":"INSUMO","materialId":"CRE-AZ-12","cantidad":200,"costoUnitario":454,"documento":"F-NG-7","registradoPor":"Bodega"}');
select registrar_movimiento_material('{"tipo":"ENTRADA","material":"INSUMO","materialId":"ETQ-TALLA","cantidad":500,"registradoPor":"Bodega"}');
select pg_temp.debe_fallar($$select registrar_movimiento_material('{"tipo":"CONSUMO_CORTE","material":"TELA","materialId":"tela-oslo","cantidad":-5}')$$, 'Solo se registran a mano');
select pg_temp.debe_fallar($$select registrar_movimiento_material('{"tipo":"ENTRADA","material":"TELA","materialId":"tela-oslo","cantidad":50}')$$, 'entra por rollos');
select pg_temp.debe_fallar($$select registrar_movimiento_material('{"tipo":"ENTRADA","material":"INSUMO","materialId":"CRE-AZ-12","cantidad":-5}')$$, 'debe ser positiva');
select pg_temp.debe_fallar($$select registrar_movimiento_material('{"tipo":"AJUSTE","material":"INSUMO","materialId":"NO-EXISTE","cantidad":-5}')$$, 'no existe');
select pg_temp.debe_fallar($$select registrar_movimiento_material(format('{"tipo":"AJUSTE","material":"TELA","materialId":"tela-oslo","rolloId":"%s","cantidad":-5}', (select id from ro where codigo = 'R0001'))::jsonb)$$, 'no es de esa tela');
select pg_temp.debe_fallar($$insert into movimientos_material (numero, tipo, material, material_id, cantidad) values (99, 'AJUSTE', 'INSUMO', 'BOTON', 5)$$, 'permission denied');
select pg_temp.debe_fallar($$delete from movimientos_material$$, 'permission denied');
select pg_temp.debe_fallar(format($$select registrar_consumo_corte('%s', '[]', 'Bodega')$$, (select (fila).id from o where n = 1)), 'no tiene permiso');
select pg_temp.debe_fallar($$select guardar_insumo('{"id":"X","nombre":"X"}')$$, 'no tiene permiso');

-- ---------- Como PRODUCCIÓN: orden con consumo de tela por rollo ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.debe_fallar($$select costo_unitario from insumos$$, 'permission denied');
select pg_temp.igual((select count(*) from insumos), 11::bigint, 'producción lee los insumos (sin costo)');
select pg_temp.igual((select count(*) from costos), 0::bigint, 'producción no ve costos');
select pg_temp.debe_fallar($$select asignar_codigos_barras(array['PT-SK-06-NG'])$$, 'no tiene permiso');

insert into o select 10, crear_orden_corte(format('{"sateliteId":"sat-wa","fecha":"2026-12-05","fechaCorte":"2026-12-05","referenciaCod":"SK",
  "curva":{"06":10,"12":5},"telaId":"tela-velvet-azul","unidadTela":"m",
  "insumosRequeridos":[{"insumoId":"CRE-AZ-12","cantidad":10,"seEntregaEn":"CONFECCION"},{"insumoId":"BOTON","cantidad":15,"seEntregaEn":"ACABADO"}],
  "consumoTela":[{"rolloId":"%s","metros":15}],"creadoPor":"Julián"}', (select id from ro where codigo = 'R0001'))::jsonb);
select pg_temp.igual((select (fila).codigo_satelite from o where n = 10), 'WA004', 'orden nueva con consumo');
select pg_temp.igual((select (fila).tela_usada from o where n = 10), 15::numeric, 'tela usada = suma del consumo');
select pg_temp.igual((select jsonb_array_length((fila).insumos_requeridos) from o where n = 10), 2, 'insumos requeridos guardados');
select pg_temp.igual((select string_agg(m.cantidad::text || '@' || r.codigo || '@' || m.fecha::text, ',') from movimientos_material m join rollos_tela r on r.id = m.rollo_id
                       where m.orden_corte_id = (select (fila).id from o where n = 10)), '-15.000@R0001@2026-12-05', 'CONSUMO_CORTE al crear la orden');

-- Reemplazar el consumo: R0001 10 m + R0002 8 m.
select registrar_consumo_corte((select (fila).id from o where n = 10),
  jsonb_build_array(jsonb_build_object('rolloId', (select id from ro where codigo = 'R0001'), 'metros', 10),
                    jsonb_build_object('rolloId', (select id from ro where codigo = 'R0002'), 'metros', 8)), 'Julián');
select pg_temp.igual((select sum(cantidad) from movimientos_material where tipo = 'CONSUMO_CORTE'
                       and orden_corte_id = (select (fila).id from o where n = 10)), -18::numeric, 'el consumo se reemplaza (no se suma)');
select pg_temp.igual((select tela_usada from ordenes_corte where id = (select (fila).id from o where n = 10)), 18::numeric, 'tela usada actualizada');
select pg_temp.igual((select jsonb_array_length(consumo_tela) from ordenes_corte where id = (select (fila).id from o where n = 10)), 2, 'consumo por rollo guardado');
select pg_temp.debe_fallar(format($$select registrar_consumo_corte('%s', '[{"rolloId":"%s","metros":5}]', 'J')$$,
  (select (fila).id from o where n = 10), (select id from ro where codigo = 'R0003')), 'es de otra tela');
select pg_temp.debe_fallar(format($$select registrar_consumo_corte('%s', '[{"rolloId":"%s","metros":5},{"rolloId":"%s","metros":2}]', 'J')$$,
  (select (fila).id from o where n = 10), (select id from ro where codigo = 'R0001'), (select id from ro where codigo = 'R0001')), 'repetido');
select pg_temp.debe_fallar(format($$select registrar_consumo_corte('%s', '[{"rolloId":"%s","metros":0}]', 'J')$$,
  (select (fila).id from o where n = 10), (select id from ro where codigo = 'R0001')), 'Escriba los metros');
select pg_temp.debe_fallar(format($$select registrar_consumo_corte('%s', '[{"rolloId":"no-existe","metros":3}]', 'J')$$,
  (select (fila).id from o where n = 10)), 'no existe');
select pg_temp.debe_fallar(format($$select registrar_consumo_corte('%s', '[]', 'J')$$,
  (select (fila).id from o where n = 2)), 'está anulada');
-- Un rollo en negativo NO bloquea (el proveedor despachó menos de lo facturado).
create temp table saldo_neg as select registrar_consumo_corte((select (fila).id from o where n = 5),
  jsonb_build_array(jsonb_build_object('rolloId', (select id from ro where codigo = 'R0002'), 'metros', 90)), 'Julián');
select pg_temp.igual((select sum(cantidad) from movimientos_material where rollo_id = (select id from ro where codigo = 'R0002')),
  -18::numeric, 'R0002 queda en −18 m y no falla');
select pg_temp.igual((select tela_id from ordenes_corte where id = (select (fila).id from o where n = 5)), 'tela-velvet-azul',
  'orden sin tela toma la tela del rollo');
select pg_temp.debe_fallar(format($$select registrar_consumo_corte('%s', '[{"rolloId":"%s","metros":1},{"rolloId":"%s","metros":1}]', 'J')$$,
  (select (fila).id from o where n = 3), (select id from ro where codigo = 'R0001'), (select id from ro where codigo = 'R0003')), 'misma tela');
-- Volver a dejarlo como estaba.
select registrar_consumo_corte((select (fila).id from o where n = 5), '[]', 'Julián');
select pg_temp.igual((select count(*) from movimientos_material where orden_corte_id = (select (fila).id from o where n = 5)), 0::bigint, 'consumo vacío borra el consumo');

-- Reasignar: la orden nueva se lleva el consumo del kardex.
insert into o select 11, reasignar_satelite((select (fila).id from o where n = 10), 'sat-wig', 'Wilkin sin cupo', 'Julián');
select pg_temp.igual((select (fila).codigo_satelite from o where n = 11), 'WIG003', 'reasignada a WIG003');
select pg_temp.igual((select count(*) from movimientos_material where orden_corte_id = (select (fila).id from o where n = 10)), 0::bigint, 'la anulada ya no tiene consumo');
select pg_temp.igual((select sum(cantidad) from movimientos_material where orden_corte_id = (select (fila).id from o where n = 11)), -18::numeric, 'el consumo pasa a la nueva');
select pg_temp.igual((select (fila).consumo_tela from o where n = 11),
  (select consumo_tela from ordenes_corte where id = (select (fila).id from o where n = 10)), 'copia consumo_tela');
select pg_temp.igual((select (fila).insumos_requeridos from o where n = 11),
  (select insumos_requeridos from ordenes_corte where id = (select (fila).id from o where n = 10)), 'copia insumos requeridos');
select pg_temp.igual((select (fila).tela_usada from o where n = 11), 18::numeric, 'copia tela usada');
select pg_temp.igual((select (fila).reemplaza_a_id from o where n = 11), (select (fila).id from o where n = 10), 'la nueva apunta a la que reemplaza');

-- Envío a confección con insumos del inventario → ENTREGA_TALLER.
create temp table rr as select registrar_remision(jsonb_build_object('ordenCorteId', (select (fila).id from o where n = 11),
  'tipo','ENVIO','proceso','CONFECCION','terceroId','sat-wig','fecha','2026-12-06',
  'lineas', '[{"talla":"06","cantidad":10},{"talla":"12","cantidad":5}]'::jsonb,
  'insumos', '[{"insumoId":"CRE-AZ-12","insumo":"Cremallera azul 12 cm","cantidad":10},{"insumo":"Garra (sin inventario)","cantidad":15}]'::jsonb,
  'registradoPor','Julián')) as fila;
select pg_temp.igual((select string_agg(material_id || ' ' || cantidad::text || ' ' || tercero_id || ' ' || fecha::text, ',')
                        from movimientos_material where remision_id = (select (fila).id from rr)),
  'CRE-AZ-12 -10.000 sat-wig 2026-12-06', 'ENTREGA_TALLER solo de los insumos con insumoId');
select pg_temp.igual((select ordenes_corte_id from (select orden_corte_id as ordenes_corte_id from movimientos_material
                        where remision_id = (select (fila).id from rr)) x), (select (fila).id from o where n = 11), 'la entrega queda con la orden');
select pg_temp.debe_fallar(format($$select registrar_remision('{"ordenCorteId":"%s","tipo":"ENVIO","proceso":"CONFECCION","terceroId":"sat-wig",
  "lineas":[{"talla":"06","cantidad":1}],"insumos":[{"insumoId":"NO-EXISTE","insumo":"Fantasma","cantidad":1}]}')$$,
  (select (fila).id from o where n = 11)), 'no existe en el inventario');
select pg_temp.igual((select count(*) from remisiones where orden_corte_id = (select (fila).id from o where n = 11)), 1::bigint,
  'la remisión con insumo malo no quedó guardada');
-- Un RECIBO con insumos no mueve el inventario.
create temp table rr2 as select registrar_remision(jsonb_build_object('ordenCorteId', (select (fila).id from o where n = 11),
  'tipo','RECIBO','proceso','CONFECCION','terceroId','sat-wig','fecha','2026-12-20',
  'lineas', '[{"talla":"06","cantidad":10},{"talla":"12","cantidad":5}]'::jsonb,
  'insumos', '[{"insumoId":"CRE-AZ-12","insumo":"Cremallera azul 12 cm","cantidad":3}]'::jsonb, 'registradoPor','Julián')) as fila;
select pg_temp.igual((select count(*) from movimientos_material where remision_id = (select (fila).id from rr2)), 0::bigint, 'el recibo no mueve el kardex');

-- Una app vieja que todavía manda bases: se convierte sola.
insert into o select 12, crear_orden_corte('{"sateliteId":"sat-wim","fecha":"2026-12-07","referenciaCod":"AC",
  "curva":{"INDIGO":{"06":10,"08":5},"NEGRO":{"06":4}},"telaUsada":{"INDIGO":20,"NEGRO":5.5}}'::jsonb);
select pg_temp.igual((select (fila).curva from o where n = 12), '{"06":14,"08":5}'::jsonb, 'curva por base de app vieja → por talla');
select pg_temp.igual((select (fila).tela_usada from o where n = 12), 25.5::numeric, 'tela usada por base de app vieja → total');
create temp table rr3 as select registrar_remision(jsonb_build_object('ordenCorteId', (select (fila).id from o where n = 12),
  'tipo','ENVIO','proceso','CONFECCION','terceroId','sat-wim',
  'lineas', '[{"talla":"06","base":"INDIGO","cantidad":10},{"talla":"06","base":"NEGRO","cantidad":4},{"talla":"08","base":"INDIGO","cantidad":5}]'::jsonb)) as fila;
select pg_temp.igual((select (fila).lineas from rr3), '[{"talla":"06","cantidad":14},{"talla":"08","cantidad":5}]'::jsonb,
  'líneas con base de app vieja → sin base y juntas');

-- ---------- Como BODEGA: ingreso a bodega asigna códigos de barras ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into ingresos_bodega (orden_corte_id, fecha, bodega, lineas, registrado_por, observaciones)
  values ((select (fila).id from o where n = 1), current_date, 'BODEGA',
          '[{"talla":"08","tono":"MO","cantidad":5,"calidad":"PRIMERA"},
            {"talla":"08","tono":"MO","cantidad":1,"calidad":"SEGUNDA"},
            {"talla":"06","tono":"NG","cantidad":2,"calidad":"SEGUNDA"},
            {"talla":"06","tono":"FV","cantidad":0,"calidad":"PRIMERA"}]', 'Bodega', 'Prueba');
select pg_temp.igual((select codigo from codigos_barras where sku = 'PT-SK-08-MO'), '77000000088', 'el SKU del catálogo conserva su código');
select pg_temp.igual((select codigo from codigos_barras where sku = 'PT-SK-08-MO-2DA'), '77000001057', 'la segunda recibe código nuevo (sigue al catálogo)');
select pg_temp.igual((select codigo from codigos_barras where sku = 'PT-SK-06-NG-2DA'), '77000001058', 'segundo SKU nuevo');
select pg_temp.igual((select count(*) from codigos_barras), 1058::bigint, 'solo 2 códigos nuevos (la línea en 0 no cuenta)');
-- Otro ingreso con los mismos SKUs: no cambia nada.
insert into ingresos_bodega (orden_corte_id, fecha, bodega, lineas, registrado_por)
  values ((select (fila).id from o where n = 1), current_date, 'MADRUGON-1',
          '[{"talla":"08","tono":"MO","cantidad":1,"calidad":"SEGUNDA"}]', 'Bodega');
select pg_temp.igual((select count(*) from codigos_barras), 1058::bigint, 'mismo SKU, mismo código');
-- Asignar a mano (para etiquetas): devuelve los existentes y crea los nuevos, en el orden pedido y sin repetir.
select pg_temp.igual(
  (select string_agg(sku || '=' || codigo, ',') from asignar_codigos_barras(array['PT-SK-08-MO-2DA', 'CH-CF-XL-NG', ' pt-sk-99-ng ', 'CH-CF-XL-NG'])),
  'PT-SK-08-MO-2DA=77000001057,CH-CF-XL-NG=77000000781,PT-SK-99-NG=77000001059', 'asignar_codigos_barras idempotente');
select pg_temp.debe_fallar($$select asignar_codigos_barras(array['malo'])$$, 'check constraint');
select pg_temp.debe_fallar($$update codigos_barras set codigo = '1' where sku = 'PT-SK-08-MO'$$, 'permission denied');
select pg_temp.debe_fallar($$insert into codigos_barras values ('PT-SK-98-NG', '77000009999')$$, 'permission denied');

-- ---------- Como VENDEDOR ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.igual((select count(*) from codigos_barras), 1059::bigint, 'vendedor ve los códigos de barras');
select pg_temp.igual((select count(*) from insumos), 11::bigint, 'vendedor ve los insumos (maestro)');
select pg_temp.igual((select count(*) from rollos_tela), 0::bigint, 'vendedor no ve rollos');
select pg_temp.igual((select count(*) from movimientos_material), 0::bigint, 'vendedor no ve el kardex');
select pg_temp.igual((select count(*) from costos), 0::bigint, 'vendedor no ve costos');
select pg_temp.debe_fallar($$select registrar_rollos('[{"telaId":"tela-oslo","metros":10,"anchoM":1.5}]')$$, 'no tiene permiso');
select pg_temp.debe_fallar($$select registrar_movimiento_material('{"tipo":"AJUSTE","material":"INSUMO","materialId":"BOTON","cantidad":5}')$$, 'no tiene permiso');
select pg_temp.debe_fallar($$select asignar_codigos_barras(array['PT-SK-06-NG'])$$, 'no tiene permiso');
update rollos_tela set partida = 'hackeo';  -- RLS: no toca nada

-- ---------- Sin sesión / anónimo ----------
reset request.jwt.claim.sub;
select pg_temp.igual((select count(*) from codigos_barras), 0::bigint, 'sin sesión no ve códigos');
reset role;
set role anon;
select pg_temp.debe_fallar($$select registrar_rollos('[]')$$, 'permission denied');
select pg_temp.debe_fallar($$select count(*) from codigos_barras$$, 'permission denied');
select pg_temp.debe_fallar($$select * from costos$$, 'permission denied');
reset role;

-- ---------- Como ADMIN: costos y maestros con costo ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.igual((select count(*) from rollos_tela where partida = 'hackeo'), 0::bigint, 'vendedor no editó rollos');
-- Ni el admin lee la columna directo: los costos se leen por la vista "costos".
select pg_temp.debe_fallar($$select precio_metro from telas$$, 'permission denied');
select pg_temp.igual((select costo from costos where tabla = 'ROLLO' and id = (select id from ro where codigo = 'R0001')), 13400::numeric, 'admin ve costo del rollo');
select pg_temp.igual((select costo from costos where tabla = 'TELA' and id = 'tela-oslo'), 14600::numeric, 'admin ve precio de la tela');
select pg_temp.igual((select costo from costos where tabla = 'INSUMO' and id = 'CRE-AZ-12'), 454::numeric, 'admin ve costo del insumo');
select pg_temp.igual((select costo from costos where tabla = 'TONO' and id = 'FV'), 4500::numeric, 'admin ve costo del tono');
select pg_temp.igual((select count(*) from costos where tabla = 'MOVIMIENTO'), 7::bigint, 'costos de movimientos (3 rollos, 1 insumo, 2 consumos, 1 entrega)');
select pg_temp.igual((select (guardar_insumo('{"id":"bot-met","nombre":"Botón metálico","tipo":"BOTON","unidad":"und","costoUnitario":300,"seEntregaEn":"ACABADO"}')).id), 'BOT-MET', 'admin crea insumo (código en mayúsculas)');
select pg_temp.igual((select costo from costos where tabla = 'INSUMO' and id = 'BOT-MET'), 300::numeric, 'costo del insumo nuevo');
select pg_temp.debe_fallar($$select guardar_insumo('{"id":"X","nombre":"X","tipo":"TORNILLO"}')$$, 'check constraint');
select pg_temp.igual((select (guardar_tela('{"id":"tela-oslo","nombre":"Oslo","color":"Azul","anchoM":1.5,"precioMetro":15000,"proveedor":"Invertex","composicion":"98% algodón 2% spandex","stockMinimoM":120,"activo":true}')).composicion), '98% algodón 2% spandex', 'admin edita tela');
select pg_temp.igual((select costo from costos where tabla = 'TELA' and id = 'tela-oslo'), 15000::numeric, 'precio nuevo de la tela');
select pg_temp.igual((select (guardar_tono('{"cod":"hi","nombre":"Hielo","activo":false}')).activo), false, 'admin crea tono inactivo');
select registrar_movimiento_material('{"tipo":"AJUSTE","material":"INSUMO","materialId":"CRE-AZ-12","cantidad":-5,"observaciones":"Conteo físico"}');
select pg_temp.igual((select sum(cantidad) from movimientos_material where material_id = 'CRE-AZ-12'), 185::numeric, 'saldo CRE-AZ-12 = 200 − 10 − 5');
select pg_temp.igual((select count(*) from (select numero from movimientos_material group by numero having count(*) > 1) x), 0::bigint, 'números del kardex sin repetir');
reset role;
-- Ni el dueño de la base cambia o borra un código de barras.
select pg_temp.debe_fallar($$update codigos_barras set codigo = '1' where sku = 'PT-SK-08-MO'$$, 'no se puede cambiar');
select pg_temp.debe_fallar($$delete from codigos_barras where sku = 'PT-SK-08-MO'$$, 'no se puede cambiar');
\echo 'pruebas_inventario.sql: OK'
