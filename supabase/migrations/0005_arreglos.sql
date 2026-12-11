-- =====================================================================================
-- ERP DF Jeans — 0005 Arreglos y bajas en calidad (contrato v3 de app/src/domain/types.ts, dic 2026)
--
-- Se corre UNA vez, después de 0001–0004. Se puede volver a correr sin daño (cada paso revisa si ya está hecho).
--
-- En calidad cada prenda sale como PRIMERA, SEGUNDA, ARREGLO o BAJA (dañada):
--  * inspecciones_calidad.lineas (jsonb) ahora trae también "arreglo" y "baja" por talla+tono:
--      revisado = primera + segunda + arreglo + baja.
--  * inspecciones_calidad.destinos (jsonb, nuevo): a quién va lo que no pasó, por responsable:
--      [{ "tipo": "ARREGLO"|"BAJA", "terceroId", "proceso", "lineas": [{ "talla", "tono", "cantidad" }], "motivo"? }]
--    Por cada talla+tono: Σ destinos ARREGLO = arreglo de la línea; Σ destinos BAJA = baja de la línea.
--  * remisiones.arreglo (nuevo): la remisión es de ARREGLO (no cuenta en el avance normal ni se paga).
--  * remisiones.inspeccion_id (nuevo): solo en el ENVIO de arreglo, la inspección que lo originó.
--
-- Funciones:
--  * registrar_inspeccion(p jsonb, p_dias_arreglo int) → guarda la inspección y, en la MISMA transacción, crea un
--    ENVIO de arreglo por cada destino ARREGLO (número de remisión consecutivo, regreso = fecha + p_dias_arreglo).
--    Si algo falla no queda nada (ni la inspección ni las remisiones, y no se gasta ningún número).
--  * registrar_remision (v3): acepta "arreglo" e "inspeccionId". A las de arreglo no se les exige que el proceso
--    esté en la ruta ni que el tercero esté activo (el arreglo vuelve al que dañó la prenda). Lo fino (no recibir
--    más de lo que el tercero tiene en arreglo, etc.) lo valida el dominio en el Repo.
--
-- Seguridad: la inspección se registra SOLO por registrar_inspeccion (así un arreglo nunca queda sin su remisión):
-- se quita el INSERT directo a inspecciones_calidad. Pueden registrar calidad admin, producción y bodega.
-- Las bajas y faltantes se cobran a precio por mayor: eso lo calcula el dominio (TypeScript), no SQL.
-- =====================================================================================

-- =====================================================================================
-- 1. Columnas nuevas
-- =====================================================================================

alter table public.remisiones add column if not exists arreglo boolean not null default false;
alter table public.remisiones add column if not exists inspeccion_id text
  references public.inspecciones_calidad (id) on delete restrict;
create index if not exists remisiones_inspeccion_idx on public.remisiones (inspeccion_id) where inspeccion_id is not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'remisiones_inspeccion_solo_envio_arreglo') then
    alter table public.remisiones add constraint remisiones_inspeccion_solo_envio_arreglo
      check (inspeccion_id is null or (arreglo and tipo = 'ENVIO'));
  end if;
end $$;

comment on column public.remisiones.arreglo is
  'Remisión de ARREGLO: prendas que calidad devolvió al tercero que las dañó (ENVIO) o su regreso (RECIBO). No se paga.';
comment on column public.remisiones.inspeccion_id is
  'Solo ENVIO de arreglo: inspección de calidad que lo originó (lo crea registrar_inspeccion).';

alter table public.inspecciones_calidad add column if not exists destinos jsonb not null default '[]'::jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'inspecciones_destinos_lista') then
    alter table public.inspecciones_calidad add constraint inspecciones_destinos_lista
      check (jsonb_typeof(destinos) = 'array');
  end if;
end $$;

comment on column public.inspecciones_calidad.lineas is
  '[{ talla, tono, revisado, primera, segunda, arreglo?, baja? }] — revisado = primera + segunda + arreglo + baja.';
comment on column public.inspecciones_calidad.destinos is
  '[{ tipo: ARREGLO|BAJA, terceroId, proceso, lineas: [{ talla, tono, cantidad }], motivo? }] — por talla+tono, '
  'Σ ARREGLO = arreglo de la línea y Σ BAJA = baja. Cada ARREGLO tiene su ENVIO de arreglo (remisiones.inspeccion_id).';

-- =====================================================================================
-- 2. Remisiones (v3): una función interna que usan registrar_remision y registrar_inspeccion
-- =====================================================================================

-- Entero >= 0 en un valor jsonb (null cuenta como 0 si p_null_cero).
create or replace function public._entero_no_negativo(v jsonb, p_null_cero boolean default false)
returns boolean
language sql immutable
as $$
  select case
    when v is null or jsonb_typeof(v) = 'null' then p_null_cero
    when jsonb_typeof(v) <> 'number' then false
    else (v #>> '{}')::numeric >= 0 and (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric)
  end
$$;

-- Valida e inserta una remisión con su número consecutivo (uso interno: el rol ya se revisó y la orden ya está
-- bloqueada FOR UPDATE por quien llama). Si es ENVIO con insumos del inventario, deja el ENTREGA_TALLER en el kardex.
create or replace function public._insertar_remision(p jsonb, v_orden public.ordenes_corte)
returns public.remisiones
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_ter      public.terceros;
  v_tipo_ok  text;
  v_numero   integer;
  v_fila     public.remisiones;
  v_ins      record;
  v_insumo   public.insumos;
  v_arreglo  boolean := coalesce((p ->> 'arreglo')::boolean, false);
  v_insp_id  text := nullif(p ->> 'inspeccionId', '');
begin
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
  -- El arreglo vuelve a quien dañó la prenda: no se le exige que el proceso siga en la ruta.
  if not v_arreglo and not (v_orden.ruta ? (p ->> 'proceso')) then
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
  -- A un tercero inactivo no se le envía trabajo nuevo; un arreglo sí (es trabajo que él dañó).
  if not v_ter.activo and p ->> 'tipo' = 'ENVIO' and not v_arreglo then
    raise exception '% está inactivo.', v_ter.nombre using hint = 'terceroId';
  end if;
  if jsonb_typeof(p -> 'lineas') is distinct from 'array' or jsonb_array_length(p -> 'lineas') = 0 then
    raise exception 'La remisión no tiene líneas.' using hint = 'lineas';
  end if;

  if v_insp_id is not null then
    if not v_arreglo or p ->> 'tipo' <> 'ENVIO' then
      raise exception 'Solo un ENVIO de arreglo lleva la inspección que lo originó.' using hint = 'inspeccionId';
    end if;
    if not exists (select 1 from public.inspecciones_calidad i
                    where i.id = v_insp_id and i.orden_corte_id = v_orden.id) then
      raise exception 'La inspección de calidad no existe o no es de la orden %.', v_orden.codigo_satelite
        using hint = 'inspeccionId';
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtext('df_remisiones_numero'));
  select coalesce(max(r.numero), 0) + 1 into v_numero from public.remisiones r;

  insert into public.remisiones (
    numero, orden_corte_id, tipo, proceso, tercero_id, fecha, fecha_estimada_regreso,
    lineas, insumos, cierra_envio, arreglo, inspeccion_id, observaciones, registrado_por, creado_en
  ) values (
    v_numero, v_orden.id, p ->> 'tipo', p ->> 'proceso', v_ter.id,
    coalesce((p ->> 'fecha')::date, current_date),
    nullif(p ->> 'fechaEstimadaRegreso', '')::date,
    -- Sin bases: si una app vieja manda "base", se quita.
    case when exists (select 1 from jsonb_array_elements(p -> 'lineas') e where e ? 'base')
         then public._lineas_sin_base(p -> 'lineas') else p -> 'lineas' end,
    case when jsonb_typeof(p -> 'insumos') = 'array' then p -> 'insumos' end,
    (p ->> 'cierraEnvio')::boolean,
    v_arreglo,
    v_insp_id,
    nullif(p ->> 'observaciones', ''),
    coalesce(p ->> 'registradoPor', ''),
    now()
  )
  returning * into v_fila;

  -- Insumos entregados al taller con el envío → salen del inventario (aunque quede negativo: avisa la app).
  if v_fila.tipo = 'ENVIO' and v_fila.insumos is not null then
    for v_ins in
      select e ->> 'insumoId' as insumo_id, (e ->> 'cantidad')::numeric as cantidad, e ->> 'insumo' as nombre
        from jsonb_array_elements(v_fila.insumos) e
       where coalesce(e ->> 'insumoId', '') <> ''
         and coalesce((e ->> 'cantidad')::numeric, 0) > 0  -- lo que va en 0 no se entrega
    loop
      select * into v_insumo from public.insumos i where i.id = v_ins.insumo_id;
      if not found then
        raise exception 'El insumo % no existe en el inventario.', coalesce(v_ins.nombre, v_ins.insumo_id)
          using hint = 'insumos';
      end if;
      perform public._insertar_movimiento(jsonb_build_object(
        'fecha', v_fila.fecha, 'tipo', 'ENTREGA_TALLER', 'material', 'INSUMO', 'materialId', v_insumo.id,
        'cantidad', -v_ins.cantidad, 'costoUnitario', v_insumo.costo_unitario,
        'ordenCorteId', v_orden.id, 'remisionId', v_fila.id, 'terceroId', v_ter.id,
        'documento', 'Remisión ' || v_fila.numero,
        'observaciones', v_orden.codigo_satelite || ' → ' || v_ter.nombre,
        'registradoPor', v_fila.registrado_por));
    end loop;
  end if;

  return v_fila;
end $$;

-- ---------- registrar_remision (v3) ----------
create or replace function public.registrar_remision(p jsonb)
returns public.remisiones
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_orden public.ordenes_corte;
begin
  perform public.exigir_rol(array['admin', 'produccion']);
  -- Bloquear la orden: los movimientos de un mismo lote se registran uno detrás de otro.
  select * into v_orden from public.ordenes_corte o where o.id = p ->> 'ordenCorteId' for update;
  if not found then
    raise exception 'La orden de corte no existe.' using hint = 'ordenCorteId';
  end if;
  return public._insertar_remision(p, v_orden);
end $$;

-- =====================================================================================
-- 3. registrar_inspeccion: inspección + ENVIOS de arreglo, todo o nada
-- =====================================================================================
-- p: NuevaInspeccion (camelCase, igual que la app). p_dias_arreglo: DIAS_ARREGLO de types.ts (5).
create or replace function public.registrar_inspeccion(p jsonb, p_dias_arreglo integer default 5)
returns public.inspecciones_calidad
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_orden     public.ordenes_corte;
  v_insp      public.inspecciones_calidad;
  v_lineas    jsonb := p -> 'lineas';
  v_destinos  jsonb := coalesce(nullif(p -> 'destinos', 'null'::jsonb), '[]'::jsonb);
  v_fecha     date;
  l           record;
  d           record;
  dl          record;
  v_hay       boolean := false;
  v_ter       public.terceros;
  v_lineas_d  jsonb;
  v_total     integer;
  v_falla     text;
begin
  perform public.exigir_rol(array['admin', 'produccion', 'bodega']);

  select * into v_orden from public.ordenes_corte o where o.id = p ->> 'ordenCorteId' for update;
  if not found then
    raise exception 'La orden de corte no existe.' using hint = 'ordenCorteId';
  end if;
  if v_orden.anulada is not null then
    raise exception 'La orden % está anulada: no se pueden registrar movimientos.', v_orden.codigo_satelite
      using hint = 'ordenCorteId';
  end if;
  if coalesce(trim(p ->> 'revisadoPor'), '') = '' then
    raise exception 'Escriba quién revisó.' using hint = 'revisadoPor';
  end if;
  v_fecha := coalesce(nullif(p ->> 'fecha', '')::date, current_date);
  if p_dias_arreglo is null or p_dias_arreglo < 0 then
    raise exception 'Días de arreglo inválidos.' using hint = 'diasArreglo';
  end if;

  -- ---------- Líneas: revisado = primera + segunda + arreglo + baja ----------
  if jsonb_typeof(v_lineas) is distinct from 'array' or jsonb_array_length(v_lineas) = 0 then
    raise exception 'La revisión no tiene líneas.' using hint = 'lineas';
  end if;
  for l in select e, x.ord from jsonb_array_elements(v_lineas) with ordinality as x(e, ord) loop
    if coalesce(l.e ->> 'talla', '') = '' then
      raise exception 'Línea %: falta la talla.', l.ord using hint = 'lineas';
    end if;
    if not (public._entero_no_negativo(l.e -> 'revisado') and public._entero_no_negativo(l.e -> 'primera')
            and public._entero_no_negativo(l.e -> 'segunda')
            and public._entero_no_negativo(l.e -> 'arreglo', true) and public._entero_no_negativo(l.e -> 'baja', true)) then
      raise exception 'Talla % %: las cantidades deben ser números enteros de 0 o más.', l.e ->> 'talla', coalesce(l.e ->> 'tono', '')
        using hint = 'lineas';
    end if;
    if (l.e ->> 'revisado')::int <> (l.e ->> 'primera')::int + (l.e ->> 'segunda')::int
                                   + coalesce((l.e ->> 'arreglo')::int, 0) + coalesce((l.e ->> 'baja')::int, 0) then
      raise exception 'Talla % %: revisadas (%) debe ser primera + segunda + arreglo + baja.',
        l.e ->> 'talla', coalesce(l.e ->> 'tono', ''), l.e ->> 'revisado' using hint = 'lineas';
    end if;
    if (l.e ->> 'revisado')::int > 0 then v_hay := true; end if;
  end loop;
  if not v_hay then
    raise exception 'Escriba al menos una talla con prendas revisadas.' using hint = 'lineas';
  end if;

  -- ---------- Destinos: tipo, tercero y proceso válidos; cantidades enteras >= 0 ----------
  if jsonb_typeof(v_destinos) <> 'array' then
    raise exception 'Los destinos de calidad deben ser una lista.' using hint = 'destinos';
  end if;
  for d in select e, x.ord from jsonb_array_elements(v_destinos) with ordinality as x(e, ord) loop
    if coalesce(d.e ->> 'tipo', '') not in ('ARREGLO', 'BAJA') then
      raise exception 'Destino %: indique si es ARREGLO o BAJA.', d.ord using hint = 'destinos';
    end if;
    if coalesce(d.e ->> 'proceso', '') not in ('CONFECCION', 'TINTORERIA', 'GARRA', 'ACABADO') then
      raise exception 'Destino %: indique el proceso donde se dañó.', d.ord using hint = 'destinos';
    end if;
    select * into v_ter from public.terceros t where t.id = d.e ->> 'terceroId';
    if not found then
      raise exception 'Destino %: elija el tercero responsable.', d.ord using hint = 'destinos';
    end if;
    if jsonb_typeof(d.e -> 'lineas') is distinct from 'array' then
      raise exception 'Destino % (%): las prendas deben ser una lista.', d.ord, v_ter.nombre using hint = 'destinos';
    end if;
    for dl in select e from jsonb_array_elements(d.e -> 'lineas') e loop
      if coalesce(dl.e ->> 'talla', '') = '' or not public._entero_no_negativo(dl.e -> 'cantidad') then
        raise exception 'Destino % (%): cada línea lleva talla y una cantidad entera de 0 o más.', d.ord, v_ter.nombre
          using hint = 'destinos';
      end if;
    end loop;
  end loop;

  -- ---------- Cuadre: por talla+tono, Σ ARREGLO = arreglo y Σ BAJA = baja ----------
  with lin as (
    select e ->> 'talla' as talla, coalesce(e ->> 'tono', '') as tono,
           sum(coalesce((e ->> 'arreglo')::int, 0)) as arreglo, sum(coalesce((e ->> 'baja')::int, 0)) as baja
      from jsonb_array_elements(v_lineas) e group by 1, 2
  ), des as (
    select l2 ->> 'talla' as talla, coalesce(l2 ->> 'tono', '') as tono,
           sum(case when d2 ->> 'tipo' = 'ARREGLO' then (l2 ->> 'cantidad')::int else 0 end) as arreglo,
           sum(case when d2 ->> 'tipo' = 'BAJA' then (l2 ->> 'cantidad')::int else 0 end) as baja
      from jsonb_array_elements(v_destinos) d2, jsonb_array_elements(d2 -> 'lineas') l2 group by 1, 2
  )
  select format('Talla %s %s: %s', coalesce(lin.talla, des.talla), coalesce(lin.tono, des.tono),
           case when coalesce(lin.arreglo, 0) <> coalesce(des.arreglo, 0)
                then format('hay %s para arreglo pero los responsables suman %s.', coalesce(lin.arreglo, 0), coalesce(des.arreglo, 0))
                else format('hay %s de baja pero los responsables suman %s.', coalesce(lin.baja, 0), coalesce(des.baja, 0)) end)
    into v_falla
    from lin full join des on des.talla = lin.talla and des.tono = lin.tono
   where coalesce(lin.arreglo, 0) <> coalesce(des.arreglo, 0) or coalesce(lin.baja, 0) <> coalesce(des.baja, 0)
   limit 1;
  if v_falla is not null then
    raise exception '%', v_falla using hint = 'destinos';
  end if;

  -- ---------- Guardar la inspección ----------
  insert into public.inspecciones_calidad (
    orden_corte_id, fecha, lineas, motivos, responsable_id, destinos, revisado_por, observaciones, creado_en
  ) values (
    v_orden.id, v_fecha, v_lineas,
    case when jsonb_typeof(p -> 'motivos') = 'object' then p -> 'motivos' else '{}'::jsonb end,
    nullif(p ->> 'responsableId', ''),
    v_destinos,
    trim(p ->> 'revisadoPor'),
    nullif(p ->> 'observaciones', ''),
    now()
  )
  returning * into v_insp;

  -- ---------- Un ENVIO de arreglo por destino ARREGLO (mismo orden de la lista → números seguidos) ----------
  -- Las líneas en 0 no van; un destino sin prendas no crea remisión (igual que el repo local).
  for d in select e, x.ord from jsonb_array_elements(v_destinos) with ordinality as x(e, ord)
            where e ->> 'tipo' = 'ARREGLO' order by x.ord loop
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'talla', e ->> 'talla', 'tono', nullif(e ->> 'tono', ''), 'cantidad', (e ->> 'cantidad')::int)) order by o2), '[]'::jsonb),
           coalesce(sum((e ->> 'cantidad')::int), 0)
      into v_lineas_d, v_total
      from jsonb_array_elements(d.e -> 'lineas') with ordinality as y(e, o2)
     where (e ->> 'cantidad')::int > 0;
    continue when v_total = 0;
    perform public._insertar_remision(jsonb_build_object(
      'ordenCorteId', v_orden.id,
      'tipo', 'ENVIO',
      'proceso', d.e ->> 'proceso',
      'terceroId', d.e ->> 'terceroId',
      'fecha', v_fecha,
      'fechaEstimadaRegreso', v_fecha + p_dias_arreglo,
      'lineas', v_lineas_d,
      'arreglo', true,
      'inspeccionId', v_insp.id,
      -- Mismo texto que el repo local: "Arreglo por costura (3 prendas) devuelto por calidad."
      'observaciones', 'Arreglo'
                       || coalesce(' por ' || case d.e ->> 'motivo'
                            when 'COSTURA' then 'costura' when 'MANCHA' then 'mancha' when 'TONO' then 'tono'
                            when 'TALLA' then 'talla' when 'GARRA' then 'garra' when 'BOTON' then 'botón'
                            when 'CREMALLERA' then 'cremallera' when 'OTRO' then 'otro motivo'
                            else nullif(d.e ->> 'motivo', '') end, '')
                       || format(' (%s %s) devuelto por calidad.', v_total, case when v_total = 1 then 'prenda' else 'prendas' end),
      'registradoPor', v_insp.revisado_por
    ), v_orden);
  end loop;

  return v_insp;
end $$;

-- =====================================================================================
-- 4. Seguridad
-- =====================================================================================

-- La inspección se registra SOLO con registrar_inspeccion (crea sus arreglos en la misma operación).
-- El admin sigue pudiendo corregir o borrar (políticas de 0003); una inspección con arreglos no se borra
-- mientras existan sus remisiones (llave foránea).
revoke insert on public.inspecciones_calidad from authenticated;
drop policy if exists inspecciones_crear on public.inspecciones_calidad;

revoke all on function public._entero_no_negativo(jsonb, boolean) from public, anon, authenticated;
revoke all on function public._insertar_remision(jsonb, public.ordenes_corte) from public, anon, authenticated;
revoke all on function public.registrar_inspeccion(jsonb, integer) from public, anon, authenticated;
grant execute on function public.registrar_inspeccion(jsonb, integer) to authenticated;
-- registrar_remision conserva el permiso de 0003 (create or replace con la misma firma).
