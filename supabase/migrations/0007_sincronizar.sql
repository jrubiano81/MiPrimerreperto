-- ERP DF Jeans — 0007: el celular baja SOLO lo que cambió.
--
-- Antes, cada venta hacía que todos los celulares volvieran a bajar todo el historial. Ahora:
--   * Cada fila lleva `cambio` = número de la transacción que la creó o la modificó (lo pone un trigger).
--   * `cambios_desde(marca)` dice qué tablas cambiaron desde la última vez, qué se borró y la marca nueva.
--   * La app pide de cada tabla solo las filas con cambio >= marca.
-- La marca es la transacción más vieja que sigue ABIERTA (pg_snapshot_xmin): si una venta empieza antes que otra y
-- termina después, igual queda por encima de la marca y no se pierde. Un consecutivo o una hora NO sirven para esto.
-- Se puede correr varias veces.

-- ---------- Lo que se borra ----------
-- Casi nada se borra; las excepciones son el consumo de tela que se corrige (kardex) y los maestros sin uso.
create table if not exists public.borrados (
  tabla  text not null,
  id     text not null,
  cambio bigint not null,
  primary key (tabla, id)
);
create index if not exists borrados_cambio_idx on public.borrados (cambio);
alter table public.borrados enable row level security; -- sin políticas: solo se lee por cambios_desde
revoke all on public.borrados from anon, authenticated;

create or replace function public.tg_cambio() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.cambio := pg_catalog.pg_current_xact_id()::text::bigint;
  return new;
end $$;

-- Con permisos del dueño: quien borra no puede escribir directo en `borrados`.
create or replace function public.tg_borrado() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.borrados as b (tabla, id, cambio)
  values (tg_table_name, to_jsonb(old) ->> tg_argv[0], pg_catalog.pg_current_xact_id()::text::bigint)
  on conflict (tabla, id) do update set cambio = excluded.cambio;
  return null;
end $$;

do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('ordenes_corte', 'id'), ('remisiones', 'id'), ('inspecciones_calidad', 'id'), ('ingresos_bodega', 'id'),
      ('rollos_tela', 'id'), ('movimientos_material', 'id'), ('codigos_barras', 'sku'),
      ('clientes', 'id'), ('ventas', 'id'), ('abonos', 'id'), ('movimientos_caja', 'id'), ('cierres_caja', 'id'),
      ('traslados', 'id'), ('conteos', 'id'), ('movimientos_producto', 'id'),
      ('terceros', 'id'), ('referencias', 'cod'), ('tonos', 'cod'), ('telas', 'id'), ('insumos', 'id'), ('cajas', 'prefijo')
    ) as x(tabla, llave)
  loop
    execute format('alter table public.%I add column if not exists cambio bigint not null default 0', t.tabla);
    execute format('create index if not exists %I on public.%I (cambio)', t.tabla || '_cambio_idx', t.tabla);
    -- 'zz_': de los triggers BEFORE, este corre de último.
    execute format('drop trigger if exists zz_cambio on public.%I', t.tabla);
    execute format('create trigger zz_cambio before insert or update on public.%I for each row execute function public.tg_cambio()', t.tabla);
    execute format('drop trigger if exists zz_borrado on public.%I', t.tabla);
    execute format('create trigger zz_borrado after delete on public.%I for each row execute function public.tg_borrado(%L)', t.tabla, t.llave);
    -- Para filtrar por `cambio` en las tablas que se leen por columnas (los costos siguen ocultos).
    execute format('grant select (cambio) on public.%I to authenticated', t.tabla);
  end loop;
end $$;

/*
 * Qué cambió desde `p_desde` (null = primera vez: solo la marca). Devuelve
 *   { hasta: marca para la próxima vez, rol, tablas: ['ventas', …], borrados: [{tabla, id}, …] }.
 * No muestra datos: las filas las pide la app tabla por tabla, con la seguridad por rol de siempre.
 */
create or replace function public.cambios_desde(p_desde bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tablas   jsonb := '[]'::jsonb;
  v_borrados jsonb := '[]'::jsonb;
  t          text;
  v_hay      boolean;
begin
  if p_desde is not null and public.rol_actual() is not null then
    foreach t in array array['ordenes_corte', 'remisiones', 'inspecciones_calidad', 'ingresos_bodega', 'rollos_tela',
      'movimientos_material', 'codigos_barras', 'clientes', 'ventas', 'abonos', 'movimientos_caja', 'cierres_caja',
      'traslados', 'conteos', 'movimientos_producto', 'terceros', 'referencias', 'tonos', 'telas', 'insumos', 'cajas'] loop
      execute format('select exists (select 1 from public.%I x where x.cambio >= $1)', t) into v_hay using p_desde;
      if v_hay then v_tablas := v_tablas || to_jsonb(t); end if;
    end loop;
    select coalesce(jsonb_agg(jsonb_build_object('tabla', b.tabla, 'id', b.id)), '[]'::jsonb) into v_borrados
      from public.borrados b where b.cambio >= p_desde;
  end if;
  return jsonb_build_object(
    'hasta', pg_catalog.pg_snapshot_xmin(pg_catalog.pg_current_snapshot())::text::bigint,
    'rol', public.rol_actual(), 'tablas', v_tablas, 'borrados', v_borrados);
end $$;

revoke all on function public.tg_cambio() from public, anon, authenticated;
revoke all on function public.tg_borrado() from public, anon, authenticated;
revoke all on function public.cambios_desde(bigint) from public, anon, authenticated;
grant execute on function public.cambios_desde(bigint) to authenticated;
