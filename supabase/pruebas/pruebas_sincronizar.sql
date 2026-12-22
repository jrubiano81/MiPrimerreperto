-- Pruebas de 0007: el celular baja solo lo que cambió. Corre DESPUÉS de pruebas_punto_venta.sql en la MISMA sesión.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
reset role;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
create temp table marca as select (cambios_desde(null) ->> 'hasta')::bigint as m, cambios_desde(null) as r;
grant select on marca to public;
select pg_temp.igual((select r -> 'tablas' from marca), '[]'::jsonb, 'primera vez: solo la marca');
select pg_temp.igual(cambios_desde((select m from marca)) -> 'tablas', '[]'::jsonb, 'nada cambió');

-- Un cambio: solo sale esa tabla y solo esa fila.
update public.clientes set notas = 'prueba' where id = 'c0000000-0000-4000-8000-000000000001';
select pg_temp.igual(cambios_desde((select m from marca)) -> 'tablas', '["clientes"]'::jsonb, 'cambió un cliente');
set role authenticated;
select pg_temp.igual((select count(*) from clientes where cambio >= (select m from marca)), 1::bigint, 'una sola fila');
select pg_temp.igual((select count(*) from ventas where cambio >= (select m from marca)), 0::bigint, 'ventas no');
reset role;
select pg_temp.igual(cambios_desde((cambios_desde(null) ->> 'hasta')::bigint) -> 'tablas', '[]'::jsonb, 'con la marca nueva ya no sale');

-- Nadie puede ponerle el número a mano.
update public.clientes set cambio = 1 where id = 'c0000000-0000-4000-8000-000000000001';
select pg_temp.igual((select cambio > 1 from public.clientes where id = 'c0000000-0000-4000-8000-000000000001'), true, 'cambio lo pone el trigger');

-- Lo borrado del kardex también se avisa.
create temp table borrada as select id from public.movimientos_material where tipo = 'CONSUMO_CORTE' limit 1;
select pg_temp.igual((select count(*) from borrada), 1::bigint, 'hay un consumo para borrar');
begin;
delete from public.movimientos_material where id = (select id from borrada);
select pg_temp.igual(cambios_desde((select m from marca)) -> 'borrados',
  (select jsonb_build_array(jsonb_build_object('tabla', 'movimientos_material', 'id', id)) from borrada), 'borrado avisado');
rollback;

-- Permisos: la marca la puede pedir la vendedora; los costos y la lista de borrados siguen cerrados.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.igual(cambios_desde((select m from marca)) ->> 'rol', 'vendedor', 'la vendedora sincroniza');
select count(*) from movimientos_material where cambio >= 0 and id = 'x';
select pg_temp.debe_fallar('select costo_unitario from movimientos_material', 'permission denied');
select pg_temp.debe_fallar('select * from borrados', 'permission denied');
set role anon;
select pg_temp.debe_fallar('select cambios_desde(null)', 'permission denied');
reset role;

\o
\echo 'PRUEBAS SINCRONIZAR OK'
