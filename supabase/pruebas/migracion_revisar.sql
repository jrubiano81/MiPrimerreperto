-- Revisa que 0004 convirtió los datos de la versión 1 (con bases). Corre después de migracion_v1_datos.sql,
-- 0004 (dos veces: debe poder repetirse) y seed.sql.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null

select pg_temp.igual((select curva from ordenes_corte where id = 'orden-1'), '{"06":15,"08":20,"10":7}'::jsonb, 'curva por base → por talla (sumada)');
select pg_temp.igual((select curva from ordenes_corte where id = 'orden-2'), '{"12":4}'::jsonb, 'curva APT → por talla');
select pg_temp.igual((select tela_usada from ordenes_corte where id = 'orden-1'), 42.5::numeric, 'tela usada por base → total');
select pg_temp.igual((select tela_usada from ordenes_corte where id = 'orden-2'), null::numeric, 'tela usada vacía → null');
select pg_temp.igual((select data_type from information_schema.columns where table_name = 'ordenes_corte' and column_name = 'tela_usada'),
  'numeric', 'tela_usada ahora es número');
select pg_temp.igual((select lineas from remisiones where id = 'rem-1'),
  '[{"talla":"06","cantidad":15},{"talla":"08","cantidad":20},{"talla":"10","cantidad":7}]'::jsonb, 'envío sin base, tallas juntas');
select pg_temp.igual((select lineas from remisiones where id = 'rem-2'),
  '[{"talla":"06","cantidad":14,"defecto":1},{"talla":"08","cantidad":20},{"talla":"10","cantidad":7}]'::jsonb, 'recibo sin base, defecto sumado');
select pg_temp.igual((select lineas from remisiones where id = 'rem-3'),
  '[{"talla":"06","tono":"MO","cantidad":10},{"talla":"06","tono":"NG","cantidad":5}]'::jsonb, 'tintorería: misma talla, tonos distintos no se juntan');
select pg_temp.igual((select insumos from remisiones where id = 'rem-1'),
  '[{"insumo":"Cremallera 12 cm","detalle":"Azul","cantidad":30}]'::jsonb, 'insumos de la remisión intactos');
select pg_temp.igual((select count(*) from information_schema.columns where table_name = 'tonos' and column_name = 'bases'), 0::bigint, 'tonos sin bases');
select pg_temp.igual((select count(*) from information_schema.columns where table_name = 'telas' and column_name = 'base'), 0::bigint, 'telas sin base');
select pg_temp.igual((select string_agg(id || '=' || color, ',' order by id) from telas where id in ('tela-apt', 'tela-croscros-black-blue', 'tela-velvet-azul')),
  'tela-apt=Cruda (APT),tela-croscros-black-blue=Negra,tela-velvet-azul=Azul', 'color sale de la base vieja (y el id viejo sin uso se renombra)');
select pg_temp.igual((select count(*) from telas where lower(nombre) = 'crosscros black blue' or lower(nombre) = 'croscros black blue'), 1::bigint, 'la semilla no duplica la tela');
select pg_temp.igual((select count(*) from terceros where nombre = 'Acabados (por definir)'), 1::bigint, 'la semilla no duplica el taller de acabados');
select pg_temp.igual((select count(*) from terceros where id = 'acb-por-definir'), 1::bigint, 'id viejo en uso se conserva');
select pg_temp.igual((select bool_and(activo) from tonos), true, 'tonos activos');
select pg_temp.igual((select jsonb_array_length(ficha) from referencias where cod = 'SK'), 9, 'la semilla completa la ficha de una referencia existente');
select pg_temp.igual((select count(*) from codigos_barras), 1056::bigint, 'catálogo de códigos cargado');
-- Lo viejo sigue funcionando con las funciones nuevas.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'admin@df.co');
select asignar_rol('admin@df.co', 'admin');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.igual((select (crear_orden_corte('{"sateliteId":"sat-wa","referenciaCod":"SK","curva":{"06":3}}')).codigo_satelite), 'WA003', 'consecutivo sigue después de migrar');
select pg_temp.igual((select (reasignar_satelite('orden-2', 'sat-wa', 'x', 'y')).id), null, 'no debería llegar aquí')
  where false;
reset role;
\echo 'migración v1 → v2: OK'
