-- Pruebas de 0005: arreglos y bajas en calidad (registrar_inspeccion crea los ENVIOS de arreglo, todo o nada),
-- remisiones de arreglo (envío y recibo) y seguridad por rol.
-- Corre DESPUÉS de pruebas.sql y pruebas_inventario.sql en la MISMA sesión, con 0005 ya aplicada
-- (usa sus usuarios y la tabla temporal "o" de órdenes).
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
reset role;

-- ---------- Esquema ----------
select pg_temp.igual((select count(*) from remisiones where arreglo), 0::bigint, 'remisiones viejas quedan sin arreglo');
select pg_temp.igual((select count(*) from inspecciones_calidad where destinos <> '[]'::jsonb), 0::bigint, 'inspecciones viejas sin destinos');

-- ---------- Como PRODUCCIÓN: un lote que ya pasó por todo ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into o select 20, crear_orden_corte('{"sateliteId":"sat-wig","fecha":"2026-12-01","referenciaCod":"SK",
  "curva":{"06":10,"08":5},"unidadTela":"m","ruta":["CONFECCION","TINTORERIA","ACABADO"],"creadoPor":"Julián"}'::jsonb);
create temp table r5 (n int, fila remisiones);
insert into r5 select 1, registrar_remision(jsonb_build_object('ordenCorteId', (select (fila).id from o where n = 20),
  'tipo','ENVIO','proceso','CONFECCION','terceroId','sat-wig','fecha','2026-12-01','lineas','[{"talla":"06","cantidad":10},{"talla":"08","cantidad":5}]'::jsonb,
  'registradoPor','Julián'));
select pg_temp.igual((select (fila).arreglo from r5 where n = 1), false, 'remisión normal: arreglo = false');
select pg_temp.igual((select (fila).inspeccion_id from r5 where n = 1), null::text, 'remisión normal sin inspección');
reset role;

-- ---------- Como BODEGA: inspección con 2 arreglos y 1 baja ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
create temp table antes as select coalesce(max(numero), 0) as maxnum, count(*) as n from remisiones;
create temp table i5 (n int, fila inspecciones_calidad);
insert into i5 select 1, registrar_inspeccion(jsonb_build_object(
  'ordenCorteId', (select (fila).id from o where n = 20), 'fecha', '2026-12-20', 'revisadoPor', 'Bodega',
  'lineas', '[{"talla":"06","tono":"MO","revisado":10,"primera":6,"segunda":1,"arreglo":2,"baja":1},
              {"talla":"08","tono":"MO","revisado":5,"primera":3,"segunda":0,"arreglo":2,"baja":0}]'::jsonb,
  'motivos', '{"COSTURA":3,"MANCHA":2}'::jsonb, 'responsableId', 'sat-wig',
  'destinos', '[{"tipo":"ARREGLO","terceroId":"sat-wig","proceso":"CONFECCION","motivo":"COSTURA","lineas":[{"talla":"06","tono":"MO","cantidad":2},{"talla":"08","tono":"MO","cantidad":1}]},
                {"tipo":"BAJA","terceroId":"tin-california","proceso":"TINTORERIA","motivo":"MANCHA","lineas":[{"talla":"06","tono":"MO","cantidad":1}]},
                {"tipo":"ARREGLO","terceroId":"tin-california","proceso":"TINTORERIA","motivo":"MANCHA","lineas":[{"talla":"08","tono":"MO","cantidad":1},{"talla":"06","tono":"MO","cantidad":0}]}]'::jsonb), 5);
select pg_temp.igual((select jsonb_array_length((fila).destinos) from i5 where n = 1), 3, 'destinos guardados');
select pg_temp.igual((select (fila).lineas -> 0 ->> 'baja' from i5 where n = 1), '1', 'la línea guarda la baja');
select pg_temp.igual((select count(*) from remisiones) - (select n from antes), 2::bigint, '2 arreglos → 2 remisiones (la baja no crea remisión)');
select pg_temp.igual(
  (select string_agg(numero::text, ',' order by numero) from remisiones where inspeccion_id = (select (fila).id from i5 where n = 1)),
  (select (maxnum + 1)::text || ',' || (maxnum + 2)::text from antes), 'números de remisión seguidos');
select pg_temp.igual(
  (select string_agg(format('%s %s %s %s %s→%s %s', tipo, proceso, tercero_id, arreglo, fecha, fecha_estimada_regreso, registrado_por), ' | ' order by numero)
     from remisiones where inspeccion_id = (select (fila).id from i5 where n = 1)),
  'ENVIO CONFECCION sat-wig t 2026-12-20→2026-12-25 Bodega | ENVIO TINTORERIA tin-california t 2026-12-20→2026-12-25 Bodega',
  'ENVIOS de arreglo: proceso, tercero, fecha y regreso = fecha + 5');
select pg_temp.igual(
  (select lineas from remisiones where inspeccion_id = (select (fila).id from i5 where n = 1) and proceso = 'CONFECCION'),
  '[{"talla":"06","tono":"MO","cantidad":2},{"talla":"08","tono":"MO","cantidad":1}]'::jsonb, 'líneas talla+tono del arreglo');
select pg_temp.igual(
  (select lineas from remisiones where inspeccion_id = (select (fila).id from i5 where n = 1) and proceso = 'TINTORERIA'),
  '[{"talla":"08","tono":"MO","cantidad":1}]'::jsonb, 'las líneas en 0 no van en la remisión');
select pg_temp.igual(
  (select observaciones from remisiones where inspeccion_id = (select (fila).id from i5 where n = 1) and proceso = 'CONFECCION'),
  'Arreglo por costura (3 prendas) devuelto por calidad.', 'observación del arreglo (igual que el repo local)');

-- Si algo falla, no queda NADA (ni la inspección ni el primer arreglo) y no se gasta ningún número.
create temp table antes2 as select (select count(*) from remisiones) as rem, (select count(*) from inspecciones_calidad) as insp,
  (select max(numero) from remisiones) as maxnum;
select pg_temp.debe_fallar(format($$select registrar_inspeccion('{"ordenCorteId":"%s","fecha":"2026-12-21","revisadoPor":"Bodega",
  "lineas":[{"talla":"06","tono":"MO","revisado":2,"primera":0,"segunda":0,"arreglo":2,"baja":0}],
  "destinos":[{"tipo":"ARREGLO","terceroId":"sat-wig","proceso":"CONFECCION","lineas":[{"talla":"06","tono":"MO","cantidad":1}]},
              {"tipo":"ARREGLO","terceroId":"sat-wig","proceso":"TINTORERIA","lineas":[{"talla":"06","tono":"MO","cantidad":1}]}]}')$$,
  (select (fila).id from o where n = 20)), 'no hace');
select pg_temp.igual((select count(*) from remisiones), (select rem from antes2), 'todo o nada: sin remisiones nuevas');
select pg_temp.igual((select count(*) from inspecciones_calidad), (select insp from antes2), 'todo o nada: sin inspección nueva');

-- Validaciones básicas (lo fino lo valida el dominio en el Repo).
select pg_temp.debe_fallar(format($$select registrar_inspeccion('{"ordenCorteId":"%s","revisadoPor":"Bodega",
  "lineas":[{"talla":"06","tono":"MO","revisado":3,"primera":0,"segunda":0,"arreglo":2,"baja":0}]}')$$,
  (select (fila).id from o where n = 20)), 'primera + segunda + arreglo + baja');
select pg_temp.debe_fallar(format($$select registrar_inspeccion('{"ordenCorteId":"%s","revisadoPor":"Bodega",
  "lineas":[{"talla":"06","tono":"MO","revisado":2,"primera":0,"segunda":0,"arreglo":2,"baja":0}],
  "destinos":[{"tipo":"ARREGLO","terceroId":"sat-wig","proceso":"CONFECCION","lineas":[{"talla":"06","tono":"MO","cantidad":1}]}]}')$$,
  (select (fila).id from o where n = 20)), 'hay 2 para arreglo pero los responsables suman 1');
select pg_temp.debe_fallar(format($$select registrar_inspeccion('{"ordenCorteId":"%s","revisadoPor":"Bodega",
  "lineas":[{"talla":"06","tono":"MO","revisado":1,"primera":0,"segunda":0,"baja":1}]}')$$,
  (select (fila).id from o where n = 20)), 'hay 1 de baja pero los responsables suman 0');
select pg_temp.debe_fallar(format($$select registrar_inspeccion('{"ordenCorteId":"%s","revisadoPor":"Bodega",
  "lineas":[{"talla":"06","tono":"MO","revisado":1,"primera":0,"segunda":0,"baja":1}],
  "destinos":[{"tipo":"BAJA","terceroId":"no-existe","proceso":"CONFECCION","lineas":[{"talla":"06","tono":"MO","cantidad":1}]}]}')$$,
  (select (fila).id from o where n = 20)), 'elija el tercero responsable');
select pg_temp.debe_fallar(format($$select registrar_inspeccion('{"ordenCorteId":"%s","revisadoPor":"Bodega",
  "lineas":[{"talla":"06","tono":"MO","revisado":1.5,"primera":1.5,"segunda":0}]}')$$,
  (select (fila).id from o where n = 20)), 'números enteros');
select pg_temp.debe_fallar(format($$select registrar_inspeccion('{"ordenCorteId":"%s","revisadoPor":" ",
  "lineas":[{"talla":"06","tono":"MO","revisado":1,"primera":1,"segunda":0}]}')$$,
  (select (fila).id from o where n = 20)), 'quién revisó');
select pg_temp.debe_fallar($$select registrar_inspeccion('{"ordenCorteId":"no-existe","revisadoPor":"Bodega","lineas":[]}')$$, 'no existe');
select pg_temp.debe_fallar(format($$select registrar_inspeccion('{"ordenCorteId":"%s","revisadoPor":"Bodega",
  "lineas":[{"talla":"10","revisado":1,"primera":1,"segunda":0}]}')$$,
  (select (fila).id from o where n = 2)), 'está anulada');

-- Inspección sin arreglos ni bajas (formato viejo, sin "arreglo"/"baja"/"destinos"): sigue funcionando.
insert into i5 select 2, registrar_inspeccion(jsonb_build_object(
  'ordenCorteId', (select (fila).id from o where n = 20), 'fecha', '2026-12-21', 'revisadoPor', 'Bodega',
  'lineas', '[{"talla":"06","tono":"MO","revisado":1,"primera":1,"segunda":0}]'::jsonb));
select pg_temp.igual((select (fila).destinos from i5 where n = 2), '[]'::jsonb, 'sin destinos → lista vacía');
-- Un destino de arreglo en 0 (o sin líneas) se guarda pero no crea remisión (igual que el repo local).
insert into i5 select 4, registrar_inspeccion(jsonb_build_object(
  'ordenCorteId', (select (fila).id from o where n = 20), 'fecha', '2026-12-21', 'revisadoPor', 'Bodega',
  'lineas', '[{"talla":"06","tono":"MO","revisado":1,"primera":1,"segunda":0,"arreglo":0}]'::jsonb,
  'destinos', '[{"tipo":"ARREGLO","terceroId":"sat-wig","proceso":"CONFECCION","lineas":[{"talla":"06","tono":"MO","cantidad":0}]},
                {"tipo":"BAJA","terceroId":"sat-wig","proceso":"CONFECCION","lineas":[]}]'::jsonb));
select pg_temp.igual((select jsonb_array_length((fila).destinos) from i5 where n = 4), 2, 'destinos en 0 se guardan');
select pg_temp.igual((select count(*) from remisiones), (select rem from antes2), 'sin arreglos no se crean remisiones');
-- El número que no se gastó en la falla sigue: el siguiente arreglo saca max + 1.
insert into i5 select 3, registrar_inspeccion(jsonb_build_object(
  'ordenCorteId', (select (fila).id from o where n = 20), 'fecha', '2026-12-22', 'revisadoPor', 'Bodega',
  'lineas', '[{"talla":"08","tono":"MO","revisado":1,"primera":0,"segunda":0,"arreglo":1}]'::jsonb,
  'destinos', '[{"tipo":"ARREGLO","terceroId":"sat-wig","proceso":"CONFECCION","lineas":[{"talla":"08","tono":"MO","cantidad":1}]}]'::jsonb));
select pg_temp.igual((select numero from remisiones where inspeccion_id = (select (fila).id from i5 where n = 3)),
  (select maxnum + 1 from antes2), 'la falla no gastó números de remisión');
select pg_temp.igual((select fecha_estimada_regreso from remisiones where inspeccion_id = (select (fila).id from i5 where n = 3)),
  '2026-12-27'::date, 'días de arreglo por defecto: 5');

-- Bodega ya no inserta calidad directo (se saltaría los arreglos) ni registra remisiones a mano.
select pg_temp.debe_fallar(format($$insert into inspecciones_calidad (orden_corte_id, fecha, lineas, revisado_por) values ('%s', current_date, '[]', 'x')$$,
  (select (fila).id from o where n = 20)), 'permission denied');
select pg_temp.debe_fallar(format($$select registrar_remision('{"ordenCorteId":"%s","tipo":"RECIBO","proceso":"CONFECCION","terceroId":"sat-wig","arreglo":true,"lineas":[{"talla":"06","tono":"MO","cantidad":2}]}')$$,
  (select (fila).id from o where n = 20)), 'no tiene permiso');
select pg_temp.igual((select count(*) from inspecciones_calidad where orden_corte_id = (select (fila).id from o where n = 20)), 4::bigint, 'bodega ve sus inspecciones');
reset role;

-- ---------- Como PRODUCCIÓN: recibo de arreglo, arreglo fuera de la ruta, calidad ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into r5 select 2, registrar_remision(jsonb_build_object('ordenCorteId', (select (fila).id from o where n = 20),
  'tipo','RECIBO','proceso','CONFECCION','terceroId','sat-wig','fecha','2026-12-24','arreglo',true,
  'lineas','[{"talla":"06","tono":"MO","cantidad":2}]'::jsonb, 'registradoPor','Julián'));
select pg_temp.igual((select format('%s %s %s', (fila).tipo, (fila).arreglo, coalesce((fila).inspeccion_id, '-')) from r5 where n = 2),
  'RECIBO t -', 'RECIBO de arreglo');
select pg_temp.debe_fallar(format($$select registrar_remision('{"ordenCorteId":"%s","tipo":"RECIBO","proceso":"CONFECCION","terceroId":"sat-wig","arreglo":true,"inspeccionId":"%s","lineas":[{"talla":"06","tono":"MO","cantidad":1}]}')$$,
  (select (fila).id from o where n = 20), (select (fila).id from i5 where n = 1)), 'Solo un ENVIO de arreglo');
select pg_temp.debe_fallar(format($$select registrar_remision('{"ordenCorteId":"%s","tipo":"ENVIO","proceso":"CONFECCION","terceroId":"sat-wig","arreglo":true,"inspeccionId":"no-existe","lineas":[{"talla":"06","tono":"MO","cantidad":1}]}')$$,
  (select (fila).id from o where n = 20)), 'no existe o no es de la orden');
-- GARRA no está en la ruta: un envío normal falla; un arreglo sí pasa (vuelve a quien dañó la prenda).
select pg_temp.debe_fallar(format($$select registrar_remision('{"ordenCorteId":"%s","tipo":"ENVIO","proceso":"GARRA","terceroId":"sat-wig","lineas":[{"talla":"06","tono":"MO","cantidad":1}]}')$$,
  (select (fila).id from o where n = 20)), 'no está en la ruta');
select pg_temp.igual((select (registrar_remision(format('{"ordenCorteId":"%s","tipo":"ENVIO","proceso":"GARRA","terceroId":"sat-wig","arreglo":true,"lineas":[{"talla":"06","tono":"MO","cantidad":1}]}',
  (select (fila).id from o where n = 20))::jsonb)).arreglo), true, 'arreglo fuera de la ruta sí');
-- Producción también registra calidad (con arreglo).
select pg_temp.igual((select (registrar_inspeccion(format('{"ordenCorteId":"%s","fecha":"2026-12-26","revisadoPor":"Julián",
  "lineas":[{"talla":"06","tono":"MO","revisado":2,"primera":1,"segunda":0,"arreglo":1}],
  "destinos":[{"tipo":"ARREGLO","terceroId":"sat-wig","proceso":"CONFECCION","lineas":[{"talla":"06","tono":"MO","cantidad":1}]}]}',
  (select (fila).id from o where n = 20))::jsonb, 3)).revisado_por), 'Julián', 'producción registra calidad');
select pg_temp.igual((select fecha_estimada_regreso from remisiones where arreglo and tipo = 'ENVIO' and fecha = '2026-12-26'),
  '2026-12-29'::date, 'días de arreglo que manda la app (3)');
-- Mismo caso que app/src/domain/enviosArreglo.test.ts ('el mismo caso que la prueba SQL'): la función SQL arma los
-- mismos ENVIOS de arreglo que enviosDeArreglo (orden, líneas en 0 fuera, observación, regreso = fecha + días, quién).
create temp table i5b as select registrar_inspeccion(format('{"ordenCorteId":"%s","fecha":"2026-12-29","revisadoPor":"  Julián  ",
  "lineas":[{"talla":"06","tono":"MO","revisado":6,"primera":0,"segunda":0,"arreglo":2,"baja":4},
            {"talla":"08","tono":"MO","revisado":1,"primera":0,"segunda":0,"arreglo":1,"baja":0}],
  "destinos":[{"tipo":"ARREGLO","terceroId":"sat-wig","proceso":"CONFECCION","motivo":"BOTON","lineas":[{"talla":"06","tono":"MO","cantidad":2},{"talla":"08","tono":"MO","cantidad":0}]},
              {"tipo":"BAJA","terceroId":"sat-wig","proceso":"CONFECCION","motivo":"MANCHA","lineas":[{"talla":"06","tono":"MO","cantidad":4}]},
              {"tipo":"ARREGLO","terceroId":"tin-california","proceso":"TINTORERIA","lineas":[{"talla":"08","tono":"MO","cantidad":1}]}]}',
  (select (fila).id from o where n = 20))::jsonb, 5) as fila;
select pg_temp.igual(
  (select string_agg(format('%s %s %s %s %s→%s %s %s %s', tipo, proceso, tercero_id, arreglo, fecha, fecha_estimada_regreso,
            registrado_por, lineas::text, observaciones), ' | ' order by numero)
     from remisiones where inspeccion_id = (select (fila).id from i5b)),
  'ENVIO CONFECCION sat-wig t 2026-12-29→2027-01-03 Julián ' || '[{"talla":"06","tono":"MO","cantidad":2}]'::jsonb::text
  || ' Arreglo por botón (2 prendas) devuelto por calidad.'
  || ' | ENVIO TINTORERIA tin-california t 2026-12-29→2027-01-03 Julián ' || '[{"talla":"08","tono":"MO","cantidad":1}]'::jsonb::text
  || ' Arreglo (1 prenda) devuelto por calidad.',
  'registrar_inspeccion arma lo mismo que enviosDeArreglo (dominio)');
-- Nadie le pone inspección a un RECIBO ni a una remisión normal, ni por update.
select pg_temp.debe_fallar(format($$insert into remisiones (numero, orden_corte_id, tipo, proceso, tercero_id, fecha) values (9999, '%s', 'ENVIO', 'CONFECCION', 'sat-wig', current_date)$$,
  (select (fila).id from o where n = 20)), 'permission denied');
reset role;
select pg_temp.debe_fallar(format($$update remisiones set inspeccion_id = '%s' where id = '%s'$$,
  (select (fila).id from i5 where n = 1), (select (fila).id from r5 where n = 2)), 'remisiones_inspeccion_solo_envio_arreglo');

-- ---------- Como VENDEDOR y sin sesión ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.debe_fallar(format($$select registrar_inspeccion('{"ordenCorteId":"%s","revisadoPor":"x","lineas":[{"talla":"06","revisado":1,"primera":1,"segunda":0}]}')$$,
  (select (fila).id from o where n = 20)), 'no tiene permiso');
select pg_temp.igual((select count(*) from remisiones where arreglo), 0::bigint, 'vendedor no ve arreglos');
select pg_temp.igual((select count(*) from inspecciones_calidad), 0::bigint, 'vendedor no ve calidad');
reset request.jwt.claim.sub;
select pg_temp.debe_fallar($$select registrar_inspeccion('{}')$$, 'No ha iniciado sesión');
reset role;
set role anon;
select pg_temp.debe_fallar($$select registrar_inspeccion('{}')$$, 'permission denied');
select pg_temp.debe_fallar($$select _insertar_remision('{}', null::ordenes_corte)$$, 'permission denied');
reset role;

-- ---------- Como ADMIN ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.igual((select count(*) from remisiones where arreglo and tipo = 'ENVIO'), 7::bigint, 'admin ve los envíos de arreglo');
-- Una inspección con arreglos no se borra mientras existan sus remisiones.
select pg_temp.debe_fallar(format($$delete from inspecciones_calidad where id = '%s'$$, (select (fila).id from i5 where n = 1)), 'foreign key');
-- Una sin arreglos sí (corrección del admin).
delete from inspecciones_calidad where id = (select (fila).id from i5 where n = 2);
select pg_temp.igual((select count(*) from inspecciones_calidad where id = (select (fila).id from i5 where n = 2)), 0::bigint, 'admin borra inspección sin arreglos');
reset role;
select pg_temp.igual((select count(*) from (select numero from remisiones group by numero having count(*) > 1) x), 0::bigint, 'números de remisión sin repetir');
\echo 'pruebas_arreglos.sql: OK'
