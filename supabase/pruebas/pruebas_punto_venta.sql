-- Pruebas de 0006: punto de venta (cajas, clientes y crédito, ventas idempotentes, anulación, abonos, base/gastos,
-- cierre único, traslados con doble recepción, conteos), roles (vendedor, bodega con recibo de arreglos) y usuarios
-- nuevos sin permisos. Corre DESPUÉS de pruebas_arreglos.sql en la MISMA sesión (usa sus usuarios y la tabla "o"),
-- con 0006 ya aplicada.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
reset role;

-- Venta de prueba (NuevaVenta en camelCase, igual que la app).
create function pg_temp.venta(p_id text, p_consec int, p_pagos jsonb, p_cliente text default null, p_caja text default 'M1',
                              p_bodega text default 'MADRUGON-1', p_lineas jsonb default null) returns jsonb
language sql as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', p_id, 'codigo', p_caja || '-' || lpad(p_consec::text, 4, '0'), 'cajaPrefijo', p_caja, 'consecutivo', p_consec,
    'bodega', p_bodega, 'fecha', '2026-12-12', 'clienteId', p_cliente, 'tipoPrecio', 'DETAL',
    'lineas', coalesce(p_lineas, '[{"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","tono":"NG","calidad":"PRIMERA","cantidad":2,"precioLista":100000,"precio":100000}]'::jsonb),
    'pagos', p_pagos,
    'total', (select coalesce(sum((e ->> 'cantidad')::int * (e ->> 'precio')::int), 0)
                from jsonb_array_elements(coalesce(p_lineas, '[{"cantidad":2,"precio":100000}]'::jsonb)) e),
    'vendedor', 'Andrea', 'creadoEn', '2026-12-12T14:00:00-05:00'))
$$;
grant execute on all functions in schema pg_temp to public;

-- ---------- Esquema ----------
select pg_temp.igual((select count(*) from information_schema.columns
                       where table_name = 'referencias' and column_name = 'precio_segunda'), 1::bigint, 'referencias.precio_segunda');
select pg_temp.igual((select count(*) from information_schema.tables where table_schema = 'public' and table_name in
  ('cajas', 'clientes', 'ventas', 'abonos', 'movimientos_caja', 'cierres_caja', 'traslados', 'conteos', 'movimientos_producto')),
  9::bigint, 'tablas del punto de venta');

-- ---------- Como ADMIN: cajas, cliente con crédito, precio de segunda ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.igual((guardar_caja('{"prefijo":"m1","bodega":"MADRUGON-1","nombre":"Puesto 1"}')).prefijo, 'M1', 'caja M1 (prefijo en mayúscula)');
select guardar_caja('{"prefijo":"M2","bodega":"MADRUGON-2","nombre":"Puesto 2"}');
select guardar_caja('{"prefijo":"BD","bodega":"BODEGA","nombre":"Bodega"}');
select guardar_caja('{"prefijo":"X9","bodega":"BODEGA","nombre":"Vieja","activo":false}');
select pg_temp.debe_fallar($$select guardar_caja('{"prefijo":"MUY-LARGO","bodega":"BODEGA","nombre":"x"}')$$, '1 a 4 letras');
select pg_temp.igual((select (guardar_cliente('{"id":"c0000000-0000-4000-8000-000000000001","nombre":"Doña Marta","telefono":"+57 300 123 4567",
  "tipo":"MAYORISTA","credito":{"cupo":300000,"plazoDias":30},"creadoEn":"2026-12-01T10:00:00Z"}')).telefono), '573001234567', 'admin crea cliente con crédito (teléfono solo dígitos)');
select pg_temp.debe_fallar($$select guardar_cliente('{"id":"c0000000-0000-4000-8000-000000000009","nombre":"X","credito":{"cupo":0,"plazoDias":30}}')$$, 'cupo de crédito');
update referencias set precio_segunda = 35000 where cod = 'SK';
select pg_temp.igual((select precio_segunda from referencias where cod = 'SK'), 35000, 'admin pone el precio de segunda');
reset role;

-- ---------- Como VENDEDOR ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.igual((select count(*) from cajas), 4::bigint, 'vendedor ve las cajas');
select pg_temp.debe_fallar($$select guardar_caja('{"prefijo":"M3","bodega":"MADRUGON-1","nombre":"x"}')$$, 'no tiene permiso');

-- Clientes: crea y edita, pero el crédito solo el admin.
select pg_temp.igual((guardar_cliente('{"id":"c0000000-0000-4000-8000-000000000002","nombre":"Cliente de mostrador","tipo":"DETAL"}')).nombre,
  'Cliente de mostrador', 'vendedor crea cliente sin crédito');
select pg_temp.debe_fallar($$select guardar_cliente('{"id":"c0000000-0000-4000-8000-000000000003","nombre":"Fiado","credito":{"cupo":100000,"plazoDias":15}}')$$,
  'Solo un administrador');
select pg_temp.debe_fallar($$select guardar_cliente('{"id":"c0000000-0000-4000-8000-000000000001","nombre":"Doña Marta","tipo":"MAYORISTA","credito":{"cupo":900000,"plazoDias":30}}')$$,
  'Solo un administrador');
select pg_temp.debe_fallar($$select guardar_cliente('{"id":"c0000000-0000-4000-8000-000000000001","nombre":"Doña Marta","tipo":"MAYORISTA"}')$$,
  'Solo un administrador');
select pg_temp.igual((guardar_cliente('{"id":"c0000000-0000-4000-8000-000000000001","nombre":"Doña Marta Ruiz","tipo":"MAYORISTA",
  "telefono":"573001234567","credito":{"cupo":300000,"plazoDias":30}}')).credito_cupo, 300000, 'vendedor edita cliente sin tocar el crédito');
select pg_temp.debe_fallar($$select guardar_cliente('{"id":"no-es-uuid","nombre":"X"}')$$, 'Identificador inválido');
select pg_temp.debe_fallar($$insert into clientes (id, nombre) values (gen_random_uuid(), 'directo')$$, 'permission denied');
select pg_temp.igual((select count(*) from clientes), 2::bigint, 'vendedor ve los clientes');

-- Venta de contado.
create temp table v6 (n int, fila ventas);
insert into v6 select 1, registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000001', 1, '[{"medio":"EFECTIVO","valor":150000},{"medio":"NEQUI","valor":50000,"referencia":"1234"}]'));
select pg_temp.igual((select format('%s %s %s %s', (fila).codigo, (fila).total, (fila).credito, (fila).bodega) from v6 where n = 1),
  'M1-0001 200000 0 MADRUGON-1', 'venta de contado');
select pg_temp.igual((select (fila).usuario_id from v6 where n = 1), '00000000-0000-0000-0000-00000000000d'::uuid, 'queda quién la subió');
select pg_temp.igual((select (fila).sincronizado_en is not null and (fila).creado_en = '2026-12-12T19:00:00Z'::timestamptz from v6 where n = 1),
  true, 'creado_en del celular y sincronizado_en de la nube');
-- Idempotente: el mismo id devuelve la misma venta (aunque ahora no cuadre) y no duplica.
insert into v6 select 2, registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000001', 1, '[{"medio":"EFECTIVO","valor":1}]'));
select pg_temp.igual((select (fila).sincronizado_en from v6 where n = 2), (select (fila).sincronizado_en from v6 where n = 1), 'mismo id → la misma venta');
select pg_temp.igual((select count(*) from ventas), 1::bigint, 'reenviar no duplica');
-- El mismo código con otro id: el celular perdió su contador.
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000099', 1, '[{"medio":"EFECTIVO","valor":200000}]'))$$,
  'M1-0001 ya lo tiene otra venta');
-- La vendedora no rebaja ni marca el precio por mayor a mano (solo el admin).
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000099', 2, '[{"medio":"EFECTIVO","valor":190000}]', null, 'M1', 'MADRUGON-1',
  '[{"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","tono":"NG","calidad":"PRIMERA","cantidad":2,"precioLista":100000,"precio":95000}]'))$$,
  'Solo un administrador lo cambia');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000099', 2, '[{"medio":"EFECTIVO","valor":200000}]') || '{"tipoPrecio":"MAYOR","mayorManual":true}')$$,
  'Solo un administrador puede cobrar al por mayor');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000099', 2, '[{"medio":"EFECTIVO","valor":190000}]'))$$,
  'Los pagos suman $190.000 y el total es $200.000');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000099', 2, '[{"medio":"EFECTIVO","valor":200000}]') || '{"total":5}')$$,
  'no cuadra con las prendas');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000099', 2, '[{"medio":"EFECTIVO","valor":200000}]') || '{"codigo":"M1-2"}')$$,
  'no cuadra con la caja');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000099', 2, '[{"medio":"EFECTIVO","valor":200000}]', null, 'M1', 'BODEGA'))$$,
  'vende en MADRUGON-1');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000099', 2, '[{"medio":"EFECTIVO","valor":200000}]', null, 'ZZ'))$$,
  'La caja ZZ no existe');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000099', 2, '[{"medio":"EFECTIVO","valor":200000}]', null, 'X9', 'BODEGA'))$$,
  'inactiva');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000099', 2, '[{"medio":"BITCOIN","valor":200000}]'))$$,
  'Medio de pago inválido');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000099', 2, '[{"medio":"EFECTIVO","valor":200000}]', null, 'M1', 'MADRUGON-1',
  '[{"sku":"PT-SK-10-NG","calidad":"PRIMERA","cantidad":0,"precioLista":1,"precio":1}]'))$$, 'distinto de 0');

-- Crédito: con cliente autorizado y dentro del cupo (300.000).
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000099', 2, '[{"medio":"CREDITO","valor":200000}]'))$$,
  'elija el cliente');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000099', 2, '[{"medio":"CREDITO","valor":200000}]', 'c0000000-0000-4000-8000-000000000002'))$$,
  'no tiene crédito autorizado');
insert into v6 select 3, registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000002', 2, '[{"medio":"CREDITO","valor":200000}]', 'c0000000-0000-4000-8000-000000000001'));
select pg_temp.igual((select (fila).credito from v6 where n = 3), 200000, 'venta a crédito dentro del cupo');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000003', 3, '[{"medio":"EFECTIVO","valor":50000},{"medio":"CREDITO","valor":150000}]', 'c0000000-0000-4000-8000-000000000001'))$$,
  'debe $200.000 y el cupo es $300.000; con esta venta quedaría debiendo $350.000');

-- Abono: libera cupo.
create temp table ab6 (n int, fila abonos);
insert into ab6 select 1, registrar_abono('{"id":"b0000000-0000-4000-8000-000000000001","clienteId":"c0000000-0000-4000-8000-000000000001",
  "fecha":"2026-12-12","valor":100000,"medio":"DAVIPLATA","cajaPrefijo":"M1","registradoPor":"Andrea","creadoEn":"2026-12-12T15:00:00Z"}');
insert into ab6 select 2, registrar_abono('{"id":"b0000000-0000-4000-8000-000000000001","clienteId":"c0000000-0000-4000-8000-000000000001",
  "fecha":"2026-12-12","valor":100000,"medio":"DAVIPLATA","cajaPrefijo":"M1","registradoPor":"Andrea"}');
select pg_temp.igual((select count(*) from abonos), 1::bigint, 'abono idempotente');
select pg_temp.debe_fallar($$select registrar_abono('{"id":"b0000000-0000-4000-8000-000000000002","clienteId":"c0000000-0000-4000-8000-000000000001","valor":1000,"medio":"CREDITO","registradoPor":"A"}')$$,
  'Medio de pago del abono inválido');
select pg_temp.debe_fallar($$select registrar_abono('{"id":"b0000000-0000-4000-8000-000000000002","clienteId":"c0000000-0000-4000-8000-000000000001","valor":0,"medio":"NEQUI","registradoPor":"A"}')$$,
  'mayor que 0');
select pg_temp.debe_fallar($$select registrar_abono('{"id":"b0000000-0000-4000-8000-000000000002","clienteId":"c0000000-0000-4000-8000-0000000000ff","valor":10,"medio":"NEQUI","registradoPor":"A"}')$$,
  'El cliente no existe');
insert into v6 select 4, registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000003', 3, '[{"medio":"EFECTIVO","valor":50000},{"medio":"CREDITO","valor":150000}]', 'c0000000-0000-4000-8000-000000000001'));
select pg_temp.igual((select (fila).credito from v6 where n = 4), 150000, 'con el abono vuelve a caber en el cupo (100.000 + 150.000 ≤ 300.000)');

-- Devolución: cantidad negativa, plata devuelta en efectivo (total negativo).
insert into v6 select 5, registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000004', 4, '[{"medio":"EFECTIVO","valor":-100000}]', null, 'M1', 'MADRUGON-1',
  '[{"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","tono":"NG","calidad":"PRIMERA","cantidad":-1,"precioLista":100000,"precio":100000,"reingresa":true,"motivoDevolucion":"Talla","loteCodigo":"WA001"}]')
  || '{"ventaOrigenId":"a0000000-0000-4000-8000-000000000001"}');
select pg_temp.igual((select format('%s %s', (fila).total, (fila).venta_origen_id) from v6 where n = 5),
  '-100000 a0000000-0000-4000-8000-000000000001', 'devolución con total negativo');

-- Contra la venta original (llevó 2 y ya devolvió 1): ni de más, ni lo que no llevó, ni por más de lo que pagó.
create function pg_temp.dev(p_sku text, p_n int, p_precio int) returns jsonb language sql as $$
  select pg_temp.venta('a0000000-0000-4000-8000-000000000098', 98, jsonb_build_array(jsonb_build_object('medio', 'EFECTIVO', 'valor', -p_n * p_precio)),
    null, 'M1', 'MADRUGON-1', jsonb_build_array(jsonb_build_object('sku', p_sku, 'referenciaCod', 'SK', 'talla', split_part(p_sku, '-', 3), 'tono', 'NG',
    'calidad', 'PRIMERA', 'cantidad', -p_n, 'precioLista', p_precio, 'precio', p_precio, 'reingresa', true)))
    || '{"ventaOrigenId":"a0000000-0000-4000-8000-000000000001"}'
$$;
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.dev('PT-SK-10-NG', 2, 100000))$$, 'solo se pueden devolver 1 de la venta M1-0001');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.dev('PT-SK-12-NG', 1, 100000))$$, 'no venía en la venta M1-0001');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.dev('PT-SK-10-NG', 1, 120000))$$, 'máximo a lo que pagó');
select pg_temp.debe_fallar($$select registrar_venta(jsonb_set(pg_temp.dev('PT-SK-10-NG', 1, 100000) - 'ventaOrigenId', '{lineas,0,precioLista}', '90000'))$$,
  'la devolución no puede pasar de $90.000');
-- Sin la venta original (sin recibo): máximo a precio por mayor; solo el admin paga más.
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.dev('PT-SK-10-NG', 1, 42001) - 'ventaOrigenId')$$, 'se recibe a precio por mayor ($42.000)');
begin;
select pg_temp.igual((registrar_venta(pg_temp.dev('PT-SK-10-NG', 1, 42000) - 'ventaOrigenId')).total, -42000, 'sin recibo a precio por mayor');
rollback;

-- Anular: solo admin.
select pg_temp.debe_fallar($$select anular_venta('a0000000-0000-4000-8000-000000000002', 'error', 'Andrea')$$, 'no tiene permiso');
select pg_temp.debe_fallar($$update ventas set total = 0$$, 'permission denied');
select pg_temp.debe_fallar($$delete from ventas$$, 'permission denied');

-- Base, gastos y retiros.
select pg_temp.igual((registrar_movimiento_caja('{"id":"d0000000-0000-4000-8000-000000000001","cajaPrefijo":"M1","fecha":"2026-12-12","tipo":"BASE","valor":100000,"concepto":"","registradoPor":"Andrea","creadoEn":"2026-12-12T07:00:00Z"}')).valor,
  100000, 'base de la caja');
select pg_temp.igual((registrar_movimiento_caja('{"id":"d0000000-0000-4000-8000-000000000001","cajaPrefijo":"M1","fecha":"2026-12-12","tipo":"BASE","valor":100000,"concepto":"","registradoPor":"Andrea"}')).valor,
  100000, 'base reenviada: devuelve la misma');
select pg_temp.debe_fallar($$select registrar_movimiento_caja('{"id":"d0000000-0000-4000-8000-000000000002","cajaPrefijo":"M1","fecha":"2026-12-12","tipo":"BASE","valor":5000,"registradoPor":"Andrea"}')$$,
  'ya tiene base el 2026-12-12');
select pg_temp.debe_fallar($$select registrar_movimiento_caja('{"id":"d0000000-0000-4000-8000-000000000002","cajaPrefijo":"M1","fecha":"2026-12-12","tipo":"GASTO","valor":12000,"concepto":" ","registradoPor":"Andrea"}')$$,
  'en qué se gastó');
select registrar_movimiento_caja('{"id":"d0000000-0000-4000-8000-000000000002","cajaPrefijo":"M1","fecha":"2026-12-12","tipo":"GASTO","valor":12000,"concepto":"Almuerzo","registradoPor":"Andrea"}');
select pg_temp.igual((select count(*) from movimientos_caja where caja_prefijo = 'M1'), 2::bigint, 'base + gasto');

-- Cierre: uno por caja y día; diferencia = contado − esperado.
select pg_temp.debe_fallar($$select registrar_cierre_caja('{"id":"e0000000-0000-4000-8000-000000000001","cajaPrefijo":"M1","fecha":"2026-12-12",
  "resumen":{"efectivoEsperado":288000},"efectivoContado":280000,"diferencia":0,"cerradoPor":"Andrea"}')$$, 'contado − esperado (-$8.000)');
select pg_temp.igual((registrar_cierre_caja('{"id":"e0000000-0000-4000-8000-000000000001","cajaPrefijo":"M1","fecha":"2026-12-12",
  "resumen":{"cajaPrefijo":"M1","efectivoEsperado":288000},"efectivoContado":280000,"diferencia":-8000,"cerradoPor":"Andrea","creadoEn":"2026-12-12T18:00:00Z"}')).diferencia,
  -8000, 'cierre de caja');
select pg_temp.igual((registrar_cierre_caja('{"id":"e0000000-0000-4000-8000-000000000001","cajaPrefijo":"M1","fecha":"2026-12-12",
  "resumen":{"efectivoEsperado":0},"efectivoContado":0,"diferencia":0,"cerradoPor":"Otro"}')).cerrado_por, 'Andrea', 'cierre reenviado: devuelve el mismo');
select pg_temp.debe_fallar($$select registrar_cierre_caja('{"id":"e0000000-0000-4000-8000-000000000002","cajaPrefijo":"M1","fecha":"2026-12-12",
  "resumen":{"efectivoEsperado":288000},"efectivoContado":288000,"diferencia":0,"cerradoPor":"Pedro"}')$$, 'La caja M1 ya se cerró el 2026-12-12');

-- El vendedor también manda traslados (devolver del puesto a bodega o pasar a otro puesto), pero no ve remisiones.
select pg_temp.igual((crear_traslado('{"id":"f0000000-0000-4000-8000-000000000009","codigo":"M1-T001","cajaPrefijo":"M1","consecutivo":1,
  "fecha":"2026-12-12","origen":"MADRUGON-1","destino":"BODEGA","enviadoPor":"A","lineas":[{"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","tono":"NG","calidad":"PRIMERA","cantidad":1}]}')).codigo,
  'M1-T001', 'vendedor manda traslado del puesto a bodega');
select pg_temp.igual((select count(*) from remisiones), 0::bigint, 'vendedor no ve remisiones');
reset role;

-- ---------- Como ADMIN: anular ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.igual((select (anular_venta('a0000000-0000-4000-8000-000000000002', 'Se registró dos veces', 'Julián')).anulada ->> 'motivo'),
  'Se registró dos veces', 'admin anula');
select pg_temp.debe_fallar($$select anular_venta('a0000000-0000-4000-8000-000000000002', 'otra vez', 'Julián')$$, 'ya está anulada');
select pg_temp.debe_fallar($$select anular_venta('a0000000-0000-4000-8000-0000000000ff', 'x', 'Julián')$$, 'La venta no existe');
select pg_temp.debe_fallar($$delete from ventas where codigo = 'M1-0001'$$, 'permission denied');
reset role;
select pg_temp.igual(public._deuda_cliente('c0000000-0000-4000-8000-000000000001'), 50000::bigint, 'la anulada no cuenta: 150.000 − 100.000');
-- Ni siquiera el dueño de la base borra un documento de la caja.
select pg_temp.debe_fallar($$delete from ventas where codigo = 'M1-0001'$$, 'no se borran');

-- ---------- Como BODEGA: traslados, conteo, recibo de arreglos ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.igual((select count(*) from clientes), 0::bigint, 'bodega no ve clientes');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000098', 9, '[{"medio":"EFECTIVO","valor":200000}]'))$$, 'no tiene permiso');
select pg_temp.igual((select count(*) from ventas), 4::bigint, 'bodega ve las ventas (para el stock)');
create temp table t6 (n int, fila traslados);
insert into t6 select 1, crear_traslado('{"id":"f0000000-0000-4000-8000-000000000001","codigo":"BD-T001","cajaPrefijo":"BD","consecutivo":1,"fecha":"2026-12-12",
  "origen":"BODEGA","destino":"MADRUGON-1","enviadoPor":"Bodega","creadoEn":"2026-12-12T06:00:00Z","lineas":[
  {"sku":"pt-sk-10-ng","referenciaCod":"SK","talla":"10","tono":"NG","calidad":"PRIMERA","cantidad":12},
  {"sku":"PT-SK-12-NG-2DA","referenciaCod":"SK","talla":"12","tono":"NG","calidad":"SEGUNDA","cantidad":3}]}');
select pg_temp.igual((select format('%s %s', (fila).codigo, (fila).estado) from t6 where n = 1), 'BD-T001 EN_CAMINO', 'traslado en camino');
select pg_temp.igual((select string_agg(format('%s %s %s %s', tipo, bodega, sku, cantidad), ' | ' order by sku) from movimientos_producto
                       where traslado_id = 'f0000000-0000-4000-8000-000000000001'),
  'TRASLADO_SALIDA BODEGA PT-SK-10-NG -12 | TRASLADO_SALIDA BODEGA PT-SK-12-NG-2DA -3', 'sale del origen al enviar');
insert into t6 select 2, crear_traslado('{"id":"f0000000-0000-4000-8000-000000000001","codigo":"BD-T001","cajaPrefijo":"BD","consecutivo":1,
  "origen":"BODEGA","destino":"MADRUGON-1","enviadoPor":"Bodega","lineas":[{"sku":"X-Y-Z-W","referenciaCod":"SK","talla":"10","calidad":"PRIMERA","cantidad":1}]}');
select pg_temp.igual((select count(*) from movimientos_producto where traslado_id = 'f0000000-0000-4000-8000-000000000001'), 2::bigint,
  'traslado reenviado: no duplica salidas');
select pg_temp.debe_fallar($$select crear_traslado('{"id":"f0000000-0000-4000-8000-000000000002","codigo":"BD-T001","cajaPrefijo":"BD","consecutivo":1,
  "origen":"BODEGA","destino":"MADRUGON-2","enviadoPor":"Bodega","lineas":[{"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","calidad":"PRIMERA","cantidad":1}]}')$$,
  'BD-T001 ya lo tiene otro traslado');
select pg_temp.debe_fallar($$select crear_traslado('{"id":"f0000000-0000-4000-8000-000000000002","codigo":"BD-T002","cajaPrefijo":"BD","consecutivo":2,
  "origen":"BODEGA","destino":"BODEGA","enviadoPor":"Bodega","lineas":[{"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","calidad":"PRIMERA","cantidad":1}]}')$$,
  'deben ser distintos');
select pg_temp.debe_fallar($$select crear_traslado('{"id":"f0000000-0000-4000-8000-000000000002","codigo":"BD-T002","cajaPrefijo":"BD","consecutivo":2,
  "origen":"BODEGA","destino":"MADRUGON-2","enviadoPor":"Bodega","lineas":[{"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","calidad":"PRIMERA","cantidad":1},
  {"sku":"pt-sk-10-ng","referenciaCod":"SK","talla":"10","calidad":"PRIMERA","cantidad":2}]}')$$, 'PT-SK-10-NG está repetido');
select pg_temp.debe_fallar($$select crear_traslado('{"id":"f0000000-0000-4000-8000-000000000002","codigo":"BD-T002","cajaPrefijo":"BD","consecutivo":2,
  "origen":"BODEGA","destino":"MADRUGON-2","enviadoPor":"Bodega","lineas":[{"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","calidad":"PRIMERA","cantidad":0}]}')$$, '1 o más');

-- Bodega registra el RECIBO de arreglos (pedido del dueño), pero no envíos ni recibos normales.
select pg_temp.igual((select (registrar_remision(jsonb_build_object('ordenCorteId', (select (fila).id from o where n = 20),
  'tipo','RECIBO','proceso','CONFECCION','terceroId','sat-wig','fecha','2026-12-27','arreglo',true,
  'lineas','[{"talla":"08","tono":"MO","cantidad":1}]'::jsonb, 'registradoPor','Bodega'))).arreglo), true, 'bodega registra el recibo de arreglo');
select pg_temp.debe_fallar(format($$select registrar_remision('{"ordenCorteId":"%s","tipo":"RECIBO","proceso":"CONFECCION","terceroId":"sat-wig","lineas":[{"talla":"06","tono":"MO","cantidad":1}]}')$$,
  (select (fila).id from o where n = 20)), 'solo puede registrar el recibo de arreglos');
select pg_temp.debe_fallar(format($$select registrar_remision('{"ordenCorteId":"%s","tipo":"ENVIO","proceso":"CONFECCION","terceroId":"sat-wig","arreglo":true,"lineas":[{"talla":"06","tono":"MO","cantidad":1}]}')$$,
  (select (fila).id from o where n = 20)), 'solo puede registrar el recibo de arreglos');
reset role;

-- ---------- Como VENDEDOR: recibe el traslado y cuenta ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.debe_fallar($$select recibir_traslado('f0000000-0000-4000-8000-000000000001',
  '[{"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","tono":"NG","calidad":"PRIMERA","cantidad":13}]', 'Andrea')$$, 'llegaron 13 y solo se enviaron 12');
select pg_temp.debe_fallar($$select recibir_traslado('f0000000-0000-4000-8000-000000000001',
  '[{"sku":"PT-AC-10-NG","referenciaCod":"AC","talla":"10","tono":"NG","calidad":"PRIMERA","cantidad":1}]', 'Andrea')$$, 'no venía en el traslado');
select pg_temp.debe_fallar($$select recibir_traslado('f0000000-0000-4000-8000-0000000000ff', '[]', 'Andrea')$$, 'El traslado no existe');
insert into t6 select 3, recibir_traslado('f0000000-0000-4000-8000-000000000001',
  '[{"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","tono":"NG","calidad":"PRIMERA","cantidad":11},
    {"sku":"PT-SK-12-NG-2DA","referenciaCod":"SK","talla":"12","tono":"NG","calidad":"SEGUNDA","cantidad":0}]', 'Andrea');
select pg_temp.igual((select format('%s %s', (fila).estado, (fila).recibido_por) from t6 where n = 3), 'RECIBIDO Andrea', 'traslado recibido');
select pg_temp.igual((select string_agg(format('%s %s %s %s', tipo, bodega, sku, cantidad), ' | ') from movimientos_producto
                       where traslado_id = 'f0000000-0000-4000-8000-000000000001' and tipo = 'TRASLADO_ENTRADA'),
  'TRASLADO_ENTRADA MADRUGON-1 PT-SK-10-NG 11', 'entra al destino lo que llegó (lo que llegó en 0 no mueve)');
-- La cola reenvía el MISMO recibo: devuelve el traslado sin crear entradas otra vez.
insert into t6 select 4, recibir_traslado('f0000000-0000-4000-8000-000000000001',
  '[{"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","tono":"NG","calidad":"PRIMERA","cantidad":11},
    {"sku":"PT-SK-12-NG-2DA","referenciaCod":"SK","talla":"12","tono":"NG","calidad":"SEGUNDA","cantidad":0}]', 'Andrea');
select pg_temp.igual((select count(*) from movimientos_producto where traslado_id = 'f0000000-0000-4000-8000-000000000001' and tipo = 'TRASLADO_ENTRADA'),
  1::bigint, 'recibo repetido por la cola: no duplica');
select pg_temp.debe_fallar($$select recibir_traslado('f0000000-0000-4000-8000-000000000001',
  '[{"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","tono":"NG","calidad":"PRIMERA","cantidad":12}]', 'Pedro')$$, 'BD-T001 ya se recibió');

-- Conteo inicial: solo las diferencias dejan movimiento.
create temp table k6 (n int, fila conteos);
insert into k6 select 1, registrar_conteo('{"id":"90000000-0000-4000-8000-000000000001","bodega":"MADRUGON-1","fecha":"2026-12-12","inicial":true,
  "registradoPor":"Andrea","creadoEn":"2026-12-12T08:00:00Z","lineas":[
  {"sku":"PT-SK-10-NG","referenciaCod":"SK","talla":"10","tono":"NG","calidad":"PRIMERA","sistema":11,"contado":11},
  {"sku":"PT-SK-14-NG","referenciaCod":"SK","talla":"14","tono":"NG","calidad":"PRIMERA","sistema":0,"contado":4}]}');
insert into k6 select 2, registrar_conteo('{"id":"90000000-0000-4000-8000-000000000001","bodega":"MADRUGON-1","fecha":"2026-12-12","inicial":true,
  "registradoPor":"Andrea","lineas":[{"sku":"PT-SK-14-NG","referenciaCod":"SK","talla":"14","tono":"NG","calidad":"PRIMERA","sistema":0,"contado":40}]}');
select pg_temp.igual((select string_agg(format('%s %s %s', tipo, sku, cantidad), ' | ') from movimientos_producto
                       where conteo_id = '90000000-0000-4000-8000-000000000001'),
  'INVENTARIO_INICIAL PT-SK-14-NG 4', 'conteo inicial (reenviado no duplica)');
insert into k6 select 3, registrar_conteo('{"id":"90000000-0000-4000-8000-000000000002","bodega":"MADRUGON-1","fecha":"2026-12-13",
  "referencias":["SK"],"registradoPor":"Andrea","lineas":[
  {"sku":"PT-SK-14-NG","referenciaCod":"SK","talla":"14","tono":"NG","calidad":"PRIMERA","sistema":4,"contado":3}]}');
select pg_temp.igual((select format('%s %s %s', tipo, cantidad, (select referencias from conteos where id = conteo_id)) from movimientos_producto
                       where conteo_id = '90000000-0000-4000-8000-000000000002'), 'AJUSTE -1 {SK}', 'conteo de ajuste');
select pg_temp.debe_fallar($$select registrar_conteo('{"id":"90000000-0000-4000-8000-000000000003","bodega":"MADRUGON-1","registradoPor":"A","lineas":[
  {"sku":"PT-SK-14-NG","referenciaCod":"SK","talla":"14","tono":"NG","calidad":"PRIMERA","sistema":4,"contado":-1}]}')$$, 'contado 0 o más');

select pg_temp.igual(ultimos_consecutivos('m1'), '{"ventas":4,"traslados":1}'::jsonb, 'últimos consecutivos de M1');
select pg_temp.igual(ultimos_consecutivos('BD'), '{"ventas":0,"traslados":1}'::jsonb, 'últimos consecutivos de BD');
reset role;

-- ---------- Producción: lee ventas y traslados (stock), no vende ni ve clientes ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.igual((select count(*) from ventas), 4::bigint, 'producción ve las ventas');
select pg_temp.igual((select count(*) from movimientos_producto), 6::bigint, 'producción ve el kardex de producto');
select pg_temp.igual((select count(*) from abonos), 0::bigint, 'producción no ve la cartera');
select pg_temp.debe_fallar($$select registrar_abono('{"id":"b0000000-0000-4000-8000-000000000005","clienteId":"c0000000-0000-4000-8000-000000000001","valor":1,"medio":"NEQUI","registradoPor":"A"}')$$, 'no tiene permiso');
select pg_temp.debe_fallar($$select registrar_conteo('{"id":"90000000-0000-4000-8000-000000000009","bodega":"BODEGA","registradoPor":"A","lineas":[]}')$$, 'no tiene permiso');
reset role;

-- ---------- Usuarios nuevos: sin permisos hasta que el admin les da rol ----------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000e', 'nuevo@df.co');
select pg_temp.igual((select format('%s %s', rol, activo) from perfiles where email = 'nuevo@df.co'), 'vendedor f', 'usuario nuevo nace inactivo');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
select pg_temp.igual(rol_actual(), null::text, 'sin rol hasta que lo asignen');
select pg_temp.igual((select count(*) from ventas), 0::bigint, 'el usuario nuevo no ve ventas');
select pg_temp.debe_fallar($$select registrar_venta(pg_temp.venta('a0000000-0000-4000-8000-000000000097', 9, '[{"medio":"EFECTIVO","valor":200000}]'))$$, 'no tiene rol asignado');
reset role;
select asignar_rol('nuevo@df.co', 'vendedor');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
select pg_temp.igual(rol_actual(), 'vendedor', 'con asignar_rol ya vende');
reset role;

\o
\echo 'PRUEBAS PUNTO DE VENTA OK'
