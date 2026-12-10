-- =====================================================================================
-- ERP DF Jeans — 0002 Funciones atómicas
--  * crear_orden_corte(p jsonb)            → asigna número global + consecutivo del satélite (WA001…)
--  * registrar_remision(p jsonb)           → asigna número global de remisión
--  * reasignar_satelite(id, nuevo, motivo, por) → anula la orden y crea la copia en el otro satélite
--  * guardar_tercero(p jsonb)              → crea/edita terceros (solo admin; las tarifas son privadas)
--
-- Todas son SECURITY DEFINER: corren con permisos del dueño, pero cada una revisa el rol del usuario
-- (tabla perfiles + auth.uid()) antes de hacer nada.
-- Las funciones reciben el mismo JSON (camelCase) que usa la app (NuevaOrdenCorte, NuevaRemision…).
-- =====================================================================================

-- ---------- Rol del usuario actual ----------

create or replace function public.rol_actual()
returns text
language sql stable security definer
set search_path = public, pg_temp
as $$
  select p.rol from public.perfiles p where p.usuario_id = auth.uid() and p.activo
$$;

create or replace function public.exigir_rol(p_roles text[])
returns text
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_rol text := public.rol_actual();
begin
  if v_rol is null then
    raise exception 'No ha iniciado sesión o su usuario no tiene rol asignado.' using hint = 'usuario';
  end if;
  if not (v_rol = any (p_roles)) then
    raise exception 'Su rol (%) no tiene permiso para esta acción.', v_rol using hint = 'usuario';
  end if;
  return v_rol;
end $$;

-- ---------- Código visible del satélite ----------
-- WA + 1 → WA001; WA + 27 → WA027; WA + 1000 → WA1000 (nunca se reinicia).
create or replace function public.formatear_codigo_satelite(p_prefijo text, p_consecutivo integer)
returns text
language sql immutable
as $$
  select p_prefijo || lpad(p_consecutivo::text, greatest(3, length(p_consecutivo::text)), '0')
$$;

-- ---------- Uso interno: inserta una orden en un satélite, ya bloqueado y validado ----------
create or replace function public._insertar_orden(p jsonb, p_satelite public.terceros)
returns public.ordenes_corte
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_consec integer;
  v_numero integer;
  v_fila   public.ordenes_corte;
begin
  -- Consecutivo propio del satélite (cuenta las anuladas: los códigos no se reutilizan).
  select coalesce(max(o.consecutivo_satelite), 0) + 1 into v_consec
    from public.ordenes_corte o where o.satelite_id = p_satelite.id;

  -- Número global: bloqueo de la transacción para que dos personas no saquen el mismo número.
  perform pg_advisory_xact_lock(hashtext('df_ordenes_corte_numero'));
  select coalesce(max(o.numero), 0) + 1 into v_numero from public.ordenes_corte o;

  insert into public.ordenes_corte (
    numero, satelite_id, consecutivo_satelite, codigo_satelite, fecha, referencia_cod,
    coleccion, mercado, descripcion, curva, tela_id, tela_usada, unidad_tela, trazo, fecha_corte,
    ruta, terceros_planeados, cortado_por, revisado_por, observaciones, estado, anulada, creado_en, creado_por
  ) values (
    v_numero, p_satelite.id, v_consec, public.formatear_codigo_satelite(p_satelite.prefijo, v_consec),
    coalesce((p ->> 'fecha')::date, current_date),
    p ->> 'referenciaCod',
    nullif(p ->> 'coleccion', ''), nullif(p ->> 'mercado', ''), nullif(p ->> 'descripcion', ''),
    coalesce(p -> 'curva', '{}'::jsonb),
    nullif(p ->> 'telaId', ''),
    coalesce(p -> 'telaUsada', '{}'::jsonb),
    coalesce(nullif(p ->> 'unidadTela', ''), 'm'),
    coalesce(p -> 'trazo', '{}'::jsonb),
    nullif(p ->> 'fechaCorte', '')::date,
    coalesce(p -> 'ruta', '["CONFECCION","TINTORERIA","ACABADO"]'::jsonb),
    case when jsonb_typeof(p -> 'tercerosPlaneados') = 'object' then p -> 'tercerosPlaneados' end,
    nullif(p ->> 'cortadoPor', ''), nullif(p ->> 'revisadoPor', ''), nullif(p ->> 'observaciones', ''),
    'CORTADO', null, now(),
    coalesce(p ->> 'creadoPor', '')
  )
  returning * into v_fila;
  return v_fila;
end $$;

-- Bloquea y valida el satélite (SELECT … FOR UPDATE: dos órdenes simultáneas en WA esperan su turno).
create or replace function public._bloquear_satelite(p_satelite_id text)
returns public.terceros
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_sat public.terceros;
begin
  select * into v_sat from public.terceros t where t.id = p_satelite_id for update;
  if not found then
    raise exception 'El satélite elegido no existe.' using hint = 'sateliteId';
  end if;
  if v_sat.tipo <> 'SATELITE' then
    raise exception '% no es un satélite (es %).', v_sat.nombre, v_sat.tipo using hint = 'sateliteId';
  end if;
  if not v_sat.activo then
    raise exception 'El satélite % está inactivo.', v_sat.nombre using hint = 'sateliteId';
  end if;
  if v_sat.prefijo is null then
    raise exception 'El satélite % no tiene prefijo.', v_sat.nombre using hint = 'sateliteId';
  end if;
  return v_sat;
end $$;

-- ---------- crear_orden_corte ----------
create or replace function public.crear_orden_corte(p jsonb)
returns public.ordenes_corte
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sat public.terceros;
begin
  perform public.exigir_rol(array['admin', 'produccion']);
  if coalesce(p ->> 'sateliteId', '') = '' then
    raise exception 'Elija el satélite.' using hint = 'sateliteId';
  end if;
  if coalesce(p ->> 'referenciaCod', '') = '' then
    raise exception 'Elija la referencia.' using hint = 'referenciaCod';
  end if;
  v_sat := public._bloquear_satelite(p ->> 'sateliteId');
  return public._insertar_orden(p, v_sat);
end $$;

-- ---------- reasignar_satelite ----------
-- Anula la orden y crea una copia en el nuevo satélite con el siguiente consecutivo de ESE satélite.
-- Solo si la orden aún no ha salido a confección (no hay ENVIO de CONFECCION).
create or replace function public.reasignar_satelite(
  p_id text, p_nuevo_satelite text, p_motivo text, p_por text
)
returns public.ordenes_corte
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_orden public.ordenes_corte;
  v_sat   public.terceros;
  v_nueva public.ordenes_corte;
begin
  perform public.exigir_rol(array['admin', 'produccion']);
  if coalesce(trim(p_motivo), '') = '' then
    raise exception 'Escriba el motivo del cambio de satélite.' using hint = 'motivo';
  end if;

  select * into v_orden from public.ordenes_corte o where o.id = p_id for update;
  if not found then
    raise exception 'La orden no existe.' using hint = 'id';
  end if;
  if v_orden.anulada is not null then
    raise exception 'La orden % ya está anulada.', v_orden.codigo_satelite using hint = 'id';
  end if;
  if v_orden.satelite_id = p_nuevo_satelite then
    raise exception 'La orden % ya está en ese satélite.', v_orden.codigo_satelite using hint = 'sateliteId';
  end if;
  if exists (select 1 from public.remisiones r
             where r.orden_corte_id = v_orden.id and r.tipo = 'ENVIO' and r.proceso = 'CONFECCION') then
    raise exception 'La orden % ya salió a confección: no se puede cambiar de satélite.', v_orden.codigo_satelite
      using hint = 'sateliteId';
  end if;

  v_sat := public._bloquear_satelite(p_nuevo_satelite);

  v_nueva := public._insertar_orden(
    jsonb_build_object(
      'fecha', v_orden.fecha,
      'referenciaCod', v_orden.referencia_cod,
      'coleccion', v_orden.coleccion,
      'mercado', v_orden.mercado,
      'descripcion', v_orden.descripcion,
      'curva', v_orden.curva,
      'telaId', v_orden.tela_id,
      'telaUsada', v_orden.tela_usada,
      'unidadTela', v_orden.unidad_tela,
      'trazo', v_orden.trazo,
      'fechaCorte', v_orden.fecha_corte,
      'ruta', v_orden.ruta,
      'tercerosPlaneados', v_orden.terceros_planeados,
      'cortadoPor', v_orden.cortado_por,
      'revisadoPor', v_orden.revisado_por,
      'observaciones', concat_ws(' · ', v_orden.observaciones,
                                 'Reasignada desde ' || v_orden.codigo_satelite || ': ' || p_motivo),
      'creadoPor', coalesce(nullif(p_por, ''), v_orden.creado_por)
    ),
    v_sat
  );

  update public.ordenes_corte o
     set anulada = jsonb_build_object(
           'fecha', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'motivo', p_motivo,
           'por', coalesce(p_por, ''),
           'reemplazadaPorId', v_nueva.id),
         estado = 'ANULADO'
   where o.id = v_orden.id;

  return v_nueva;
end $$;

-- ---------- registrar_remision ----------
create or replace function public.registrar_remision(p jsonb)
returns public.remisiones
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_orden   public.ordenes_corte;
  v_ter     public.terceros;
  v_tipo_ok text;
  v_numero  integer;
  v_fila    public.remisiones;
begin
  perform public.exigir_rol(array['admin', 'produccion']);

  -- Bloquear la orden: los movimientos de un mismo lote se registran uno detrás de otro.
  select * into v_orden from public.ordenes_corte o where o.id = p ->> 'ordenCorteId' for update;
  if not found then
    raise exception 'La orden de corte no existe.' using hint = 'ordenCorteId';
  end if;
  if v_orden.anulada is not null then
    raise exception 'La orden % está anulada: no se pueden registrar movimientos.', v_orden.codigo_satelite
      using hint = 'ordenCorteId';
  end if;

  if coalesce(p ->> 'tipo', '') not in ('ENVIO', 'RECIBO') then
    raise exception 'Tipo de remisión inválido.' using hint = 'tipo';
  end if;
  v_tipo_ok := case p ->> 'proceso'
                 when 'CONFECCION' then 'SATELITE'
                 when 'GARRA' then 'SATELITE'
                 when 'TINTORERIA' then 'TINTORERIA'
                 when 'ACABADO' then 'ACABADOS'
               end;
  if v_tipo_ok is null then
    raise exception 'Proceso inválido.' using hint = 'proceso';
  end if;
  if not (v_orden.ruta ? (p ->> 'proceso')) then
    raise exception 'El proceso % no está en la ruta de la orden %.', p ->> 'proceso', v_orden.codigo_satelite
      using hint = 'proceso';
  end if;

  select * into v_ter from public.terceros t where t.id = p ->> 'terceroId';
  if not found then
    raise exception 'El tercero no existe.' using hint = 'terceroId';
  end if;
  if v_ter.tipo <> v_tipo_ok then
    raise exception '% no hace %.', v_ter.nombre, lower(p ->> 'proceso') using hint = 'terceroId';
  end if;
  if not v_ter.activo and p ->> 'tipo' = 'ENVIO' then
    raise exception '% está inactivo.', v_ter.nombre using hint = 'terceroId';
  end if;
  if jsonb_typeof(p -> 'lineas') is distinct from 'array' or jsonb_array_length(p -> 'lineas') = 0 then
    raise exception 'La remisión no tiene líneas.' using hint = 'lineas';
  end if;

  perform pg_advisory_xact_lock(hashtext('df_remisiones_numero'));
  select coalesce(max(r.numero), 0) + 1 into v_numero from public.remisiones r;

  insert into public.remisiones (
    numero, orden_corte_id, tipo, proceso, tercero_id, fecha, fecha_estimada_regreso,
    lineas, insumos, cierra_envio, observaciones, registrado_por, creado_en
  ) values (
    v_numero, v_orden.id, p ->> 'tipo', p ->> 'proceso', v_ter.id,
    coalesce((p ->> 'fecha')::date, current_date),
    nullif(p ->> 'fechaEstimadaRegreso', '')::date,
    p -> 'lineas',
    case when jsonb_typeof(p -> 'insumos') = 'array' then p -> 'insumos' end,
    (p ->> 'cierraEnvio')::boolean,
    nullif(p ->> 'observaciones', ''),
    coalesce(p ->> 'registradoPor', ''),
    now()
  )
  returning * into v_fila;
  return v_fila;
end $$;

-- ---------- guardar_tercero (solo admin) ----------
-- Las tarifas son privadas (solo admin las ve), por eso los terceros se escriben por esta función.
create or replace function public.guardar_tercero(p jsonb)
returns public.terceros
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_fila public.terceros;
  v_id   text := coalesce(nullif(p ->> 'id', ''), gen_random_uuid()::text);
begin
  perform public.exigir_rol(array['admin']);
  if exists (select 1 from public.terceros t
             where t.tipo = 'SATELITE' and p ->> 'tipo' = 'SATELITE'
               and t.prefijo = upper(p ->> 'prefijo') and t.id <> v_id) then
    raise exception 'El prefijo % ya lo usa otro satélite.', upper(p ->> 'prefijo') using hint = 'prefijo';
  end if;

  insert into public.terceros as t (
    id, tipo, nombre, prefijo, telefono, ciudad, tarifas, dias_estimados, capacidad_semanal, activo, notas
  ) values (
    v_id, p ->> 'tipo', trim(p ->> 'nombre'), nullif(upper(trim(p ->> 'prefijo')), ''),
    nullif(p ->> 'telefono', ''), nullif(p ->> 'ciudad', ''),
    coalesce(p -> 'tarifas', '{}'::jsonb),
    (p ->> 'diasEstimados')::integer, (p ->> 'capacidadSemanal')::integer,
    coalesce((p ->> 'activo')::boolean, true), nullif(p ->> 'notas', '')
  )
  on conflict (id) do update set
    tipo = excluded.tipo, nombre = excluded.nombre, prefijo = excluded.prefijo,
    telefono = excluded.telefono, ciudad = excluded.ciudad, tarifas = excluded.tarifas,
    dias_estimados = excluded.dias_estimados, capacidad_semanal = excluded.capacidad_semanal,
    activo = excluded.activo, notas = excluded.notas
  returning * into v_fila;
  return v_fila;
end $$;

-- ---------- asignar_rol (para la guía de despliegue) ----------
-- Uso en el SQL Editor de Supabase:  select asignar_rol('julian@correo.com', 'admin');
-- Desde la app solo funciona para un admin (las reglas de seguridad de perfiles lo filtran).
create or replace function public.asignar_rol(p_email text, p_rol text)
returns public.perfiles
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_fila public.perfiles;
begin
  update public.perfiles pf set rol = p_rol, activo = true
   where lower(pf.email) = lower(trim(p_email))
  returning * into v_fila;
  if not found then
    raise exception 'No encontré el usuario % (¿ya lo creó en Authentication → Users?).', p_email
      using hint = 'email';
  end if;
  return v_fila;
end $$;

-- ---------- Perfil automático al crear un usuario en Supabase Auth ----------
-- Todo usuario nuevo nace como "vendedor" (solo lectura). El admin le sube el rol después.
create or replace function public.tg_crear_perfil()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.perfiles (usuario_id, email, nombre, rol)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'nombre', split_part(new.email, '@', 1)), 'vendedor')
  on conflict (usuario_id) do nothing;
  return new;
end $$;

drop trigger if exists crear_perfil_al_registrar on auth.users;
create trigger crear_perfil_al_registrar
  after insert on auth.users
  for each row execute function public.tg_crear_perfil();

-- Usuarios que ya existían antes de correr este archivo.
insert into public.perfiles (usuario_id, email, nombre, rol)
select u.id, u.email, split_part(u.email, '@', 1), 'vendedor' from auth.users u
on conflict (usuario_id) do nothing;
