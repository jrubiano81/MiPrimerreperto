-- Pruebas del esquema en un Postgres local. Cómo correrlas (ver supabase/pruebas/correr.sh):
--   createdb df_prueba; psql -d df_prueba -f 00_auth_falso.sql -f ../migrations/0001… 0002… 0003… -f ../seed.sql -f pruebas.sql
-- Si algo falla, psql se detiene con el mensaje (ON_ERROR_STOP).
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null

-- Ayudante: ejecuta un SQL y exige que FALLE con un mensaje que contenga el patrón.
create function pg_temp.debe_fallar(p_sql text, p_patron text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm ilike '%' || p_patron || '%' then
      raise notice 'OK (falló como debía): %', sqlerrm;
      return;
    end if;
    raise exception 'Falló con otro mensaje. Esperaba "%", llegó "%"', p_patron, sqlerrm;
  end;
  raise exception 'Debía fallar y no falló: %', p_sql;
end $$;
create function pg_temp.igual(p_real anyelement, p_esperado anyelement, p_que text) returns void language plpgsql as $$
begin
  if p_real is distinct from p_esperado then
    raise exception 'FALLA %: esperaba %, llegó %', p_que, p_esperado, p_real;
  end if;
  raise notice 'OK %: %', p_que, p_real;
end $$;
grant execute on all functions in schema pg_temp to public;

-- ---------- Usuarios ----------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@df.co'),
  ('00000000-0000-0000-0000-00000000000b', 'produccion@df.co'),
  ('00000000-0000-0000-0000-00000000000c', 'bodega@df.co'),
  ('00000000-0000-0000-0000-00000000000d', 'vendedor@df.co');
select pg_temp.igual((select count(*) from perfiles where rol = 'vendedor'), 4::bigint, 'perfiles creados solos como vendedor');
select asignar_rol('admin@df.co', 'admin');
select asignar_rol('PRODUCCION@df.co', 'produccion');
select asignar_rol('bodega@df.co', 'bodega');
select pg_temp.debe_fallar($$select asignar_rol('nadie@df.co', 'admin')$$, 'No encontré');
select pg_temp.debe_fallar($$select asignar_rol('bodega@df.co', 'jefe')$$, 'check constraint');

-- ---------- Semilla ----------
select pg_temp.igual((select count(*) from terceros where tipo = 'SATELITE'), 4::bigint, 'satélites');
select pg_temp.igual((select count(*) from referencias), 15::bigint, 'referencias');
select pg_temp.igual((select count(*) from tonos), 12::bigint, 'tonos');
select pg_temp.igual((select count(*) from telas), 8::bigint, 'telas');
select pg_temp.igual((select tarifas from terceros where id = 'sat-jsq'), '{"CONFECCION": 7500}'::jsonb, 'tarifa JSQ');

-- ---------- Formato del código ----------
select pg_temp.igual(formatear_codigo_satelite('WA', 1), 'WA001', 'código 1');
select pg_temp.igual(formatear_codigo_satelite('WIG', 27), 'WIG027', 'código 27');
select pg_temp.igual(formatear_codigo_satelite('WA', 999), 'WA999', 'código 999');
select pg_temp.igual(formatear_codigo_satelite('WA', 1000), 'WA1000', 'código 1000');

-- ---------- Como PRODUCCIÓN ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.igual(rol_actual(), 'produccion', 'rol actual');

create temp table o (n int, fila ordenes_corte);
insert into o select 1, crear_orden_corte('{"sateliteId":"sat-wa","fecha":"2026-12-10","referenciaCod":"SK",
  "curva":{"INDIGO":{"06":10,"08":20}},"telaUsada":{"INDIGO":30.5},"unidadTela":"m","trazo":{"capas":45},
  "ruta":["CONFECCION","TINTORERIA","ACABADO"],"creadoPor":"Julián"}'::jsonb);
insert into o select 2, crear_orden_corte('{"sateliteId":"sat-wa","fecha":"2026-12-10","referenciaCod":"AC",
  "curva":{"NEGRO":{"10":5}},"telaUsada":{},"unidadTela":"m","trazo":{},"ruta":["CONFECCION","TINTORERIA","ACABADO"],"creadoPor":"Julián"}'::jsonb);
insert into o select 3, crear_orden_corte('{"sateliteId":"sat-wig","fecha":"2026-12-10","referenciaCod":"PL",
  "curva":{"INDIGO":{"12":8}},"telaUsada":{},"unidadTela":"m","trazo":{},"ruta":["CONFECCION","TINTORERIA","ACABADO"],"creadoPor":"Julián"}'::jsonb);
select pg_temp.igual((select (fila).codigo_satelite from o where n = 1), 'WA001', 'primera en WA');
select pg_temp.igual((select (fila).codigo_satelite from o where n = 2), 'WA002', 'segunda en WA');
select pg_temp.igual((select (fila).codigo_satelite from o where n = 3), 'WIG001', 'primera en WIG');
select pg_temp.igual((select string_agg((fila).numero::text, ',' order by n) from o), '1,2,3', 'número global');
select pg_temp.igual((select (fila).estado from o where n = 1), 'CORTADO', 'estado inicial');
select pg_temp.igual((select (fila).curva from o where n = 1), '{"INDIGO":{"06":10,"08":20}}'::jsonb, 'curva guardada');

select pg_temp.debe_fallar($$select crear_orden_corte('{"sateliteId":"tin-california","referenciaCod":"SK"}')$$, 'no es un satélite');
select pg_temp.debe_fallar($$select crear_orden_corte('{"sateliteId":"no-existe","referenciaCod":"SK"}')$$, 'no existe');
select pg_temp.debe_fallar($$select crear_orden_corte('{"sateliteId":"sat-wa","referenciaCod":"ZZ"}')$$, 'foreign key');
select pg_temp.debe_fallar($$insert into ordenes_corte (numero, satelite_id, consecutivo_satelite, codigo_satelite, fecha, referencia_cod)
  values (99, 'sat-wa', 99, 'WA099', current_date, 'SK')$$, 'permission denied');
select pg_temp.debe_fallar($$delete from ordenes_corte where codigo_satelite = 'WA001'$$, 'permission denied');
select pg_temp.debe_fallar($$update ordenes_corte set codigo_satelite = 'WA050' where codigo_satelite = 'WA001'$$, 'No se puede cambiar');
select pg_temp.debe_fallar($$update ordenes_corte set satelite_id = 'sat-wig' where codigo_satelite = 'WA001'$$, 'No se puede cambiar');
select pg_temp.debe_fallar($$select tarifas from terceros$$, 'permission denied');
select pg_temp.igual((select count(*) from terceros_tarifas), 0::bigint, 'producción no ve tarifas');
select pg_temp.igual((select count(*) from terceros), 6::bigint, 'producción ve terceros (sin tarifas)');
update ordenes_corte set observaciones = 'Ojo con el tono' where codigo_satelite = 'WA001';

-- Remisión: envío a confección de WA001
create temp table r (n int, fila remisiones);
insert into r select 1, registrar_remision(jsonb_build_object('ordenCorteId', (select (fila).id from o where n = 1),
  'tipo','ENVIO','proceso','CONFECCION','terceroId','sat-wa','fecha','2026-12-10','fechaEstimadaRegreso','2027-01-09',
  'lineas', '[{"talla":"06","base":"INDIGO","cantidad":10}]'::jsonb,
  'insumos', '[{"insumo":"Cremallera 12 cm","detalle":"Azul","cantidad":10}]'::jsonb, 'registradoPor','Julián'));
insert into r select 2, registrar_remision(jsonb_build_object('ordenCorteId', (select (fila).id from o where n = 3),
  'tipo','ENVIO','proceso','CONFECCION','terceroId','sat-wig','fecha','2026-12-10',
  'lineas', '[{"talla":"12","base":"INDIGO","cantidad":8}]'::jsonb, 'registradoPor','Julián'));
select pg_temp.igual((select string_agg((fila).numero::text, ',' order by n) from r), '1,2', 'número de remisión');
select pg_temp.debe_fallar(format($$select registrar_remision('{"ordenCorteId":"%s","tipo":"ENVIO","proceso":"TINTORERIA","terceroId":"sat-wa","lineas":[{"talla":"06","base":"INDIGO","cantidad":1}]}')$$,
  (select (fila).id from o where n = 1)), 'no hace');
select pg_temp.debe_fallar(format($$select registrar_remision('{"ordenCorteId":"%s","tipo":"ENVIO","proceso":"GARRA","terceroId":"sat-wa","lineas":[{"talla":"06","base":"INDIGO","cantidad":1}]}')$$,
  (select (fila).id from o where n = 1)), 'no está en la ruta');
select pg_temp.debe_fallar(format($$select registrar_remision('{"ordenCorteId":"%s","tipo":"ENVIO","proceso":"CONFECCION","terceroId":"sat-wa","lineas":[]}')$$,
  (select (fila).id from o where n = 1)), 'no tiene líneas');

-- Reasignación: WA001 ya salió a confección → no se puede
select pg_temp.debe_fallar(format($$select reasignar_satelite('%s', 'sat-wim', 'cupo', 'Julián')$$,
  (select (fila).id from o where n = 1)), 'ya salió a confección');
-- WA002 no ha salido → pasa a WIG con el siguiente de WIG (WIG002)
insert into o select 4, reasignar_satelite((select (fila).id from o where n = 2), 'sat-wig', 'Wilkin sin cupo', 'Julián');
select pg_temp.igual((select (fila).codigo_satelite from o where n = 4), 'WIG002', 'reasignada a WIG');
select pg_temp.igual((select (fila).numero from o where n = 4), 4, 'reasignada con número nuevo');
select pg_temp.igual((select (fila).curva from o where n = 4), '{"NEGRO":{"10":5}}'::jsonb, 'copia la curva');
select pg_temp.igual((select estado from ordenes_corte where codigo_satelite = 'WA002'), 'ANULADO', 'WA002 anulada');
select pg_temp.igual((select anulada ->> 'reemplazadaPorId' from ordenes_corte where codigo_satelite = 'WA002'),
  (select (fila).id from o where n = 4), 'WA002 apunta a su reemplazo');
select pg_temp.debe_fallar(format($$select reasignar_satelite('%s', 'sat-wim', 'otra vez', 'Julián')$$,
  (select (fila).id from o where n = 2)), 'ya está anulada');
select pg_temp.debe_fallar(format($$update ordenes_corte set anulada = null, estado = 'CORTADO' where id = '%s'$$,
  (select (fila).id from o where n = 2)), 'no se puede reactivar');
select pg_temp.debe_fallar(format($$select registrar_remision('{"ordenCorteId":"%s","tipo":"ENVIO","proceso":"CONFECCION","terceroId":"sat-wa","lineas":[{"talla":"10","base":"NEGRO","cantidad":1}]}')$$,
  (select (fila).id from o where n = 2)), 'está anulada');
-- El código WA002 no se reutiliza: la siguiente de WA es WA003
insert into o select 5, crear_orden_corte('{"sateliteId":"sat-wa","fecha":"2026-12-11","referenciaCod":"SK","curva":{"INDIGO":{"06":1}}}'::jsonb);
select pg_temp.igual((select (fila).codigo_satelite from o where n = 5), 'WA003', 'WA002 anulada no se reutiliza');

-- Producción no registra calidad
select pg_temp.debe_fallar(format($$insert into inspecciones_calidad (orden_corte_id, fecha, lineas) values ('%s', current_date, '[]')$$,
  (select (fila).id from o where n = 1)), 'row-level security');
select pg_temp.debe_fallar($$select guardar_tercero('{"id":"sat-wa","tipo":"SATELITE","nombre":"Wilkin","prefijo":"WX"}')$$, 'no tiene permiso');

-- ---------- Como BODEGA ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
insert into inspecciones_calidad (orden_corte_id, fecha, lineas, motivos, revisado_por)
  values ((select (fila).id from o where n = 1), current_date,
          '[{"talla":"06","tono":"MO","revisado":10,"primera":9,"segunda":1}]', '{"COSTURA":1}', 'Bodega');
insert into ingresos_bodega (orden_corte_id, fecha, bodega, lineas, registrado_por)
  values ((select (fila).id from o where n = 1), current_date, 'BODEGA',
          '[{"talla":"06","tono":"MO","cantidad":9,"calidad":"PRIMERA"}]', 'Bodega');
select pg_temp.igual((select count(*) from remisiones), 2::bigint, 'bodega ve remisiones');
select pg_temp.debe_fallar($$select crear_orden_corte('{"sateliteId":"sat-wa","referenciaCod":"SK"}')$$, 'no tiene permiso');

-- ---------- Como VENDEDOR ----------
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.igual((select count(*) from ordenes_corte), 5::bigint, 'vendedor ve órdenes');
select pg_temp.igual((select count(*) from ingresos_bodega), 1::bigint, 'vendedor ve ingresos');
select pg_temp.igual((select count(*) from remisiones), 0::bigint, 'vendedor no ve remisiones');
select pg_temp.igual((select count(*) from inspecciones_calidad), 0::bigint, 'vendedor no ve calidad');
select pg_temp.igual((select count(*) from terceros_tarifas), 0::bigint, 'vendedor no ve tarifas');
select pg_temp.igual((select count(*) from perfiles), 1::bigint, 'vendedor solo ve su perfil');
select pg_temp.debe_fallar($$select asignar_rol('vendedor@df.co', 'admin')$$, 'No encontré');
select pg_temp.igual((select rol from perfiles), 'vendedor', 'vendedor no se sube de rol');
update ordenes_corte set observaciones = 'hackeo';  -- RLS: no toca nada
select pg_temp.igual((select count(*) from ordenes_corte where observaciones = 'hackeo'), 0::bigint, 'vendedor no edita');
select pg_temp.debe_fallar($$insert into ingresos_bodega (orden_corte_id, fecha, lineas) select id, current_date, '[]' from ordenes_corte limit 1$$, 'row-level security');

-- ---------- Sin sesión ----------
reset request.jwt.claim.sub;
select pg_temp.igual((select count(*) from ordenes_corte), 0::bigint, 'sin sesión no ve nada');
reset role;
set role anon;
select pg_temp.debe_fallar($$select count(*) from ordenes_corte$$, 'permission denied');
select pg_temp.debe_fallar($$select crear_orden_corte('{}')$$, 'permission denied');
reset role;

-- ---------- Como ADMIN ----------
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.igual((select count(*) from terceros_tarifas), 6::bigint, 'admin ve tarifas');
select pg_temp.igual((select count(*) from perfiles), 4::bigint, 'admin ve todos los perfiles');
-- Prefijo usado no se cambia; uno sin órdenes sí
select pg_temp.debe_fallar($$select guardar_tercero('{"id":"sat-wa","tipo":"SATELITE","nombre":"Wilkin Abuanza","prefijo":"WK","tarifas":{"CONFECCION":7000},"activo":true}')$$, 'No se puede cambiar el prefijo');
select pg_temp.debe_fallar($$select guardar_tercero('{"id":"sat-nuevo","tipo":"SATELITE","nombre":"Otro","prefijo":"WIG","activo":true}')$$, 'ya lo usa otro satélite');
select pg_temp.debe_fallar($$select guardar_tercero('{"id":"sat-nuevo","tipo":"SATELITE","nombre":"Otro","prefijo":"W1","activo":true}')$$, 'check constraint');
select pg_temp.debe_fallar($$select guardar_tercero('{"id":"sat-nuevo","tipo":"SATELITE","nombre":"Otro","activo":true}')$$, 'terceros_satelite_con_prefijo');
select pg_temp.igual((select (guardar_tercero('{"id":"sat-wim","tipo":"SATELITE","nombre":"Wilmer Gamez","prefijo":"wmg","tarifas":{"CONFECCION":7000},"diasEstimados":30,"activo":true}')).prefijo), 'WMG', 'prefijo sin órdenes sí cambia (y se pasa a mayúsculas)');
select pg_temp.igual((select (guardar_tercero('{"tipo":"SATELITE","nombre":"Satélite 5","prefijo":"SX","activo":true}')).prefijo), 'SX', 'nuevo satélite con id automático');
-- Ni el admin borra órdenes (directo como dueño también falla por el trigger)
reset role;
select pg_temp.debe_fallar($$delete from ordenes_corte where codigo_satelite = 'WA001'$$, 'no se borran');
select pg_temp.debe_fallar($$update terceros set prefijo = 'WZ' where id = 'sat-wa'$$, 'No se puede cambiar el prefijo');
select pg_temp.debe_fallar($$update terceros set prefijo = 'WIG' where id = 'sat-wa'$$, 'No se puede cambiar el prefijo');

-- Pasar de 999: WA1000
insert into ordenes_corte (numero, satelite_id, consecutivo_satelite, codigo_satelite, fecha, referencia_cod)
  values (998, 'sat-jsq', 999, 'JSQ999', current_date, 'CF');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.igual((select (crear_orden_corte('{"sateliteId":"sat-jsq","referenciaCod":"CF","curva":{"INDIGO":{"S":1}}}')).codigo_satelite), 'JSQ1000', 'después de 999 sigue 1000');
select pg_temp.igual((select max(numero) from ordenes_corte), 999, 'número global sigue max+1');
reset role;
\echo 'TODAS LAS PRUEBAS PASARON'
