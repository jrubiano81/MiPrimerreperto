-- =====================================================================================
-- ERP DF Jeans — 0004 Sin bases + inventario de telas e insumos + ficha técnica + códigos de barras
-- (contrato v2 de app/src/domain/types.ts, dic 2026)
--
-- Se corre UNA vez, después de 0001–0003 (si ya había datos, los convierte). Se puede volver a correr sin
-- daño: cada paso revisa si ya está hecho.
--
-- 1. Se QUITAN las bases Índigo/Negro/APT:
--    * ordenes_corte.curva   {"INDIGO":{"06":10},"NEGRO":{"06":5}} → {"06":15}   (suma por talla)
--    * ordenes_corte.tela_usada {"INDIGO":30.5,"NEGRO":10} → 40.5                 (pasa a número)
--    * remisiones.lineas: se quita "base" (y se juntan las líneas de la misma talla y tono)
--    * tonos.bases y telas.base desaparecen. Tonos ganan "activo"; telas ganan color, composición, stock mínimo.
-- 2. Nuevo: insumos, ficha técnica en referencias, rollos de tela (código R0001…), kardex movimientos_material
--    (número consecutivo), consumo de tela e insumos requeridos en la orden, códigos de barras por SKU
--    (77000000001…, se asignan al ingresar a bodega y nunca cambian).
-- 3. Funciones atómicas: registrar_rollos, registrar_consumo_corte, registrar_movimiento_material,
--    asignar_codigos_barras, guardar_tela, guardar_tono, guardar_insumo; se actualizan crear_orden_corte,
--    reasignar_satelite y registrar_remision (entrega de insumos al taller → kardex).
-- 4. Seguridad: inventario lo escriben admin, producción y bodega; los COSTOS (precio de tela, costo de insumo,
--    costo de rollo y de movimiento, costo estimado del tono) solo los ve el admin (vista "costos").
-- =====================================================================================

-- =====================================================================================
-- 1. Conversión: sin bases
-- =====================================================================================

-- Curva por base → por talla. Si ya viene por talla la deja igual (solo suma claves repetidas).
create or replace function public._curva_por_talla(p jsonb)
returns jsonb
language plpgsql immutable
set search_path = public, pg_temp
as $$
declare
  r   record;
  r2  record;
  acc jsonb := '{}'::jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    return '{}'::jsonb;
  end if;
  for r in select key, value from jsonb_each(p) loop
    if jsonb_typeof(r.value) = 'object' then
      for r2 in select key, value from jsonb_each(r.value) loop
        if jsonb_typeof(r2.value) = 'number' then
          acc := jsonb_set(acc, array[r2.key],
                           to_jsonb(coalesce((acc ->> r2.key)::numeric, 0) + (r2.value #>> '{}')::numeric));
        end if;
      end loop;
    elsif jsonb_typeof(r.value) = 'number' then
      acc := jsonb_set(acc, array[r.key],
                       to_jsonb(coalesce((acc ->> r.key)::numeric, 0) + (r.value #>> '{}')::numeric));
    end if;
  end loop;
  return acc;
end $$;

-- Tela usada por base → total. Número → igual. Vacío / sin datos → null.
create or replace function public._tela_usada_total(p jsonb)
returns numeric
language sql immutable
as $$
  select case jsonb_typeof(p)
    when 'number' then (p #>> '{}')::numeric
    when 'object' then (select sum((v #>> '{}')::numeric) from jsonb_each(p) e(k, v) where jsonb_typeof(v) = 'number')
  end
$$;

-- Líneas de remisión sin base: quita "base" y junta las de la misma talla y tono (sumando cantidad y defecto).
create or replace function public._lineas_sin_base(p jsonb)
returns jsonb
language sql immutable
as $$
  select coalesce(jsonb_agg(linea order by ord), '[]'::jsonb) from (
    select min(ord) as ord,
           jsonb_strip_nulls(jsonb_build_object(
             'talla', talla,
             'tono', tono,
             'cantidad', sum(coalesce(cant, 0)),
             'defecto', case when bool_or(def is not null) then sum(coalesce(def, 0)) end)) as linea
      from (
        select e ->> 'talla' as talla, nullif(e ->> 'tono', '') as tono,
               (e ->> 'cantidad')::numeric as cant, (e ->> 'defecto')::numeric as def, x.ord
          from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end)
               with ordinality as x(e, ord)
      ) s
     group by talla, tono
  ) g
$$;

-- Órdenes: curva por talla y tela usada como número.
do $$
begin
  update public.ordenes_corte o
     set curva = public._curva_por_talla(o.curva)
   where exists (select 1 from jsonb_each(o.curva) e where jsonb_typeof(e.value) = 'object');

  if (select data_type from information_schema.columns
       where table_schema = 'public' and table_name = 'ordenes_corte' and column_name = 'tela_usada') = 'jsonb' then
    alter table public.ordenes_corte drop constraint if exists ordenes_corte_tela_usada_check;
    alter table public.ordenes_corte alter column tela_usada drop default;
    alter table public.ordenes_corte alter column tela_usada drop not null;
    alter table public.ordenes_corte
      alter column tela_usada type numeric(12, 3) using public._tela_usada_total(tela_usada);
    alter table public.ordenes_corte
      add constraint ordenes_corte_tela_usada_check check (tela_usada is null or tela_usada >= 0);
  end if;
end $$;

-- Remisiones: líneas sin base.
update public.remisiones r
   set lineas = public._lineas_sin_base(r.lineas)
 where exists (select 1 from jsonb_array_elements(r.lineas) e where e ? 'base');

-- Tonos: sin bases, con "activo".
alter table public.tonos drop column if exists bases;
alter table public.tonos add column if not exists activo boolean not null default true;

-- Telas: sin base; el color sale de la base vieja (Índigo → Azul, Negro → Negra, APT → Cruda (APT)).
alter table public.telas add column if not exists color text;
alter table public.telas add column if not exists composicion text;
alter table public.telas add column if not exists stock_minimo_m numeric(10, 2)
  check (stock_minimo_m is null or stock_minimo_m >= 0);
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'telas' and column_name = 'base') then
    execute $q$
      update public.telas set color = case base when 'INDIGO' then 'Azul' when 'NEGRO' then 'Negra' else 'Cruda (APT)' end
       where color is null
    $q$;
    alter table public.telas drop column base;
  end if;
end $$;

-- Ids de la semilla vieja de la nube → los mismos de la semilla local (solo si aún no se usan en nada).
do $$
begin
  if exists (select 1 from public.telas where id = 'tela-croscros-black')
     and not exists (select 1 from public.telas where id = 'tela-croscros-black-blue')
     and not exists (select 1 from public.ordenes_corte where tela_id = 'tela-croscros-black') then
    update public.telas set id = 'tela-croscros-black-blue' where id = 'tela-croscros-black';
  end if;
  if exists (select 1 from public.terceros where id = 'acb-por-definir')
     and not exists (select 1 from public.terceros where id = 'acab-pendiente')
     and not exists (select 1 from public.remisiones where tercero_id = 'acb-por-definir')
     and not exists (select 1 from public.inspecciones_calidad where responsable_id = 'acb-por-definir')
     and not exists (select 1 from public.ordenes_corte where terceros_planeados::text like '%"acb-por-definir"%') then
    update public.terceros set id = 'acab-pendiente' where id = 'acb-por-definir';
  end if;
end $$;

-- =====================================================================================
-- 2. Tablas y columnas nuevas
-- =====================================================================================

-- ---------- Insumos ----------
create table if not exists public.insumos (
  id              text primary key check (id ~ '^[A-Z0-9][A-Z0-9-]{0,39}$'),
  nombre          text not null check (length(trim(nombre)) > 0),
  tipo            text not null check (tipo in ('CREMALLERA', 'BOTON', 'REMACHE', 'ETIQUETA_TALLA', 'MARQUILLA',
                                                'INSTRUCCION_LAVADO', 'GARRA', 'CARTON', 'BOLSA', 'HILO', 'OTRO')),
  color           text,
  largo_cm        numeric(6, 1) check (largo_cm is null or largo_cm > 0),
  unidad          text not null default 'und' check (unidad in ('und', 'm', 'cono', 'kg')),
  costo_unitario  integer check (costo_unitario is null or costo_unitario >= 0),
  proveedor       text,
  stock_minimo    numeric(12, 3) check (stock_minimo is null or stock_minimo >= 0),
  se_entrega_en   text check (se_entrega_en is null or se_entrega_en in ('CONFECCION', 'TINTORERIA', 'GARRA', 'ACABADO')),
  activo          boolean not null default true,
  creado_en       timestamptz not null default now()
);
comment on table public.insumos is 'Cremalleras, botones, etiquetas, garras, cartones… El stock sale de movimientos_material.';

-- ---------- Referencias: ficha técnica ----------
alter table public.referencias add column if not exists ancho_consumo_m numeric(6, 3)
  check (ancho_consumo_m is null or ancho_consumo_m > 0);
alter table public.referencias add column if not exists tela_ids text[] not null default '{}';
-- [{ "insumoId": "CRE-AZ-12", "cantidad": 1, "tallas": ["06","08","10"], "telaIds": ["tela-…"] }]
alter table public.referencias add column if not exists ficha jsonb not null default '[]'::jsonb
  check (jsonb_typeof(ficha) = 'array');

-- ---------- Orden de corte: consumo por rollo e insumos requeridos ----------
-- [{ "rolloId": "…", "metros": 42.5 }] — lo escribe registrar_consumo_corte (junto con el kardex).
alter table public.ordenes_corte add column if not exists consumo_tela jsonb not null default '[]'::jsonb
  check (jsonb_typeof(consumo_tela) = 'array');
-- [{ "insumoId": "CRE-AZ-12", "cantidad": 60, "seEntregaEn": "CONFECCION" }] — foto de la ficha al crear la orden.
alter table public.ordenes_corte add column if not exists insumos_requeridos jsonb
  check (insumos_requeridos is null or jsonb_typeof(insumos_requeridos) = 'array');

-- ---------- Orden reasignada: enlace a la orden que reemplaza (estaba en el contrato y faltaba en la tabla) ----------
alter table public.ordenes_corte add column if not exists reemplaza_a_id text references public.ordenes_corte (id) on delete restrict;
update public.ordenes_corte n set reemplaza_a_id = v.id
  from public.ordenes_corte v
 where v.anulada ->> 'reemplazadaPorId' = n.id and n.reemplaza_a_id is null;

-- ---------- Ingreso a bodega: observaciones (estaba en el contrato y faltaba en la tabla) ----------
alter table public.ingresos_bodega add column if not exists observaciones text;

-- ---------- Contadores (consecutivos que no se repiten) ----------
create table if not exists public.contadores (
  nombre  text primary key,
  valor   bigint not null default 0
);
comment on table public.contadores is 'Último número entregado por cada consecutivo (rollos, movimientos, códigos de barras). Uso interno.';

-- ---------- Rollos de tela ----------
create table if not exists public.rollos_tela (
  id              text primary key default gen_random_uuid()::text,
  numero          integer not null unique check (numero > 0),
  codigo          text not null unique check (codigo ~ '^R[0-9]{4,}$'),
  tela_id         text not null references public.telas (id) on delete restrict,
  fecha_entrada   date not null default current_date,
  proveedor       text,
  factura         text,
  partida         text,
  metros          numeric(10, 2) not null check (metros > 0),
  ancho_m         numeric(6, 3) not null check (ancho_m > 0 and ancho_m < 5),
  costo_metro     integer check (costo_metro is null or costo_metro >= 0),
  creado_en       timestamptz not null default now(),
  registrado_por  text not null default ''
);
create index if not exists rollos_tela_tela_idx on public.rollos_tela (tela_id);

-- ---------- Kardex de telas e insumos ----------
create table if not exists public.movimientos_material (
  id              text primary key default gen_random_uuid()::text,
  numero          integer not null unique check (numero > 0),
  fecha           date not null default current_date,
  tipo            text not null check (tipo in ('ENTRADA', 'CONSUMO_CORTE', 'ENTREGA_TALLER', 'DEVOLUCION', 'AJUSTE')),
  material        text not null check (material in ('TELA', 'INSUMO')),
  material_id     text not null,
  rollo_id        text references public.rollos_tela (id) on delete restrict,
  cantidad        numeric(12, 3) not null check (cantidad <> 0),
  costo_unitario  integer check (costo_unitario is null or costo_unitario >= 0),
  orden_corte_id  text references public.ordenes_corte (id) on delete restrict,
  remision_id     text references public.remisiones (id) on delete restrict,
  tercero_id      text references public.terceros (id) on delete restrict,
  documento       text,
  observaciones   text,
  registrado_por  text not null default '',
  creado_en       timestamptz not null default now(),
  -- El signo depende del tipo: entra (+), sale (−), ajuste (±).
  constraint movimientos_signo check (
    (tipo in ('ENTRADA', 'DEVOLUCION') and cantidad > 0)
    or (tipo in ('CONSUMO_CORTE', 'ENTREGA_TALLER') and cantidad < 0)
    or tipo = 'AJUSTE'),
  constraint movimientos_rollo_solo_tela check (rollo_id is null or material = 'TELA'),
  constraint movimientos_consumo_con_rollo check (tipo <> 'CONSUMO_CORTE' or (rollo_id is not null and orden_corte_id is not null))
);
create index if not exists movimientos_material_idx on public.movimientos_material (material, material_id);
create index if not exists movimientos_rollo_idx on public.movimientos_material (rollo_id);
create index if not exists movimientos_orden_idx on public.movimientos_material (orden_corte_id);
create index if not exists movimientos_remision_idx on public.movimientos_material (remision_id);

-- El material existe y el rollo es de esa tela.
create or replace function public.tg_movimientos_validar()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.material = 'TELA' then
    if not exists (select 1 from public.telas t where t.id = new.material_id) then
      raise exception 'La tela % no existe.', new.material_id using hint = 'materialId';
    end if;
    if new.rollo_id is not null
       and not exists (select 1 from public.rollos_tela r where r.id = new.rollo_id and r.tela_id = new.material_id) then
      raise exception 'El rollo no es de esa tela.' using hint = 'rolloId';
    end if;
  else
    if not exists (select 1 from public.insumos i where i.id = new.material_id) then
      raise exception 'El insumo % no existe.', new.material_id using hint = 'materialId';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists movimientos_validar on public.movimientos_material;
create trigger movimientos_validar
  before insert or update on public.movimientos_material
  for each row execute function public.tg_movimientos_validar();

-- ---------- Códigos de barras del producto terminado ----------
create table if not exists public.codigos_barras (
  sku        text primary key check (sku ~ '^[A-Z0-9]+-[A-Z0-9]+-[A-Z0-9]+-[A-Z0-9]+(-2DA)?$'),
  codigo     text not null unique check (codigo ~ '^[0-9]{6,18}$'),
  creado_en  timestamptz not null default now()
);
create index if not exists codigos_barras_numero_idx on public.codigos_barras ((codigo::bigint));
comment on table public.codigos_barras is 'Un código Code 128 por SKU (77000000001…). Se asigna al primer ingreso a bodega y nunca cambia.';

create or replace function public.tg_codigos_barras_inmutables()
returns trigger language plpgsql as $$
begin
  raise exception 'El código de barras de % no se puede cambiar ni borrar (ya puede estar impreso).', old.sku
    using hint = 'codigo';
end $$;
drop trigger if exists codigos_barras_inmutables on public.codigos_barras;
create trigger codigos_barras_inmutables
  before update or delete on public.codigos_barras
  for each row execute function public.tg_codigos_barras_inmutables();

-- =====================================================================================
-- 3. Funciones
-- =====================================================================================

-- Siguiente número de un consecutivo. Bloquea la fila del contador (dos personas a la vez esperan su turno)
-- y nunca entrega un número menor o igual al mayor que ya existe en la tabla (por si se cargaron filas a mano).
create or replace function public._siguiente_numero(p_nombre text, p_tabla regclass, p_columna text default 'numero')
returns bigint
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_contador bigint;
  v_max      bigint;
begin
  insert into public.contadores (nombre, valor) values (p_nombre, 0) on conflict (nombre) do nothing;
  select c.valor into v_contador from public.contadores c where c.nombre = p_nombre for update;
  execute format('select coalesce(max(%I), 0) from %s', p_columna, p_tabla) into v_max;
  v_contador := greatest(v_contador, v_max) + 1;
  update public.contadores set valor = v_contador where nombre = p_nombre;
  return v_contador;
end $$;

-- Inserta un movimiento con su número consecutivo (uso interno: ya validado y con rol revisado).
create or replace function public._insertar_movimiento(p jsonb)
returns public.movimientos_material
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_fila public.movimientos_material;
begin
  insert into public.movimientos_material (
    numero, fecha, tipo, material, material_id, rollo_id, cantidad, costo_unitario,
    orden_corte_id, remision_id, tercero_id, documento, observaciones, registrado_por
  ) values (
    public._siguiente_numero('movimientos_material', 'public.movimientos_material'),
    coalesce(nullif(p ->> 'fecha', '')::date, current_date),
    p ->> 'tipo', p ->> 'material', p ->> 'materialId', nullif(p ->> 'rolloId', ''),
    (p ->> 'cantidad')::numeric, (p ->> 'costoUnitario')::numeric::integer,
    nullif(p ->> 'ordenCorteId', ''), nullif(p ->> 'remisionId', ''), nullif(p ->> 'terceroId', ''),
    nullif(p ->> 'documento', ''), nullif(p ->> 'observaciones', ''), coalesce(p ->> 'registradoPor', '')
  )
  returning * into v_fila;
  return v_fila;
end $$;

-- ---------- Órdenes de corte (v2: sin bases, con consumo e insumos requeridos) ----------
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
    coleccion, mercado, descripcion, curva, tela_id, tela_usada, unidad_tela, consumo_tela, insumos_requeridos,
    trazo, fecha_corte, ruta, terceros_planeados, cortado_por, revisado_por, observaciones, estado, anulada,
    reemplaza_a_id, creado_en, creado_por
  ) values (
    v_numero, p_satelite.id, v_consec, public.formatear_codigo_satelite(p_satelite.prefijo, v_consec),
    coalesce((p ->> 'fecha')::date, current_date),
    p ->> 'referenciaCod',
    nullif(p ->> 'coleccion', ''), nullif(p ->> 'mercado', ''), nullif(p ->> 'descripcion', ''),
    -- Una app vieja todavía podría mandar la curva por base: se convierte igual.
    public._curva_por_talla(p -> 'curva'),
    nullif(p ->> 'telaId', ''),
    public._tela_usada_total(p -> 'telaUsada'),
    coalesce(nullif(p ->> 'unidadTela', ''), 'm'),
    case when jsonb_typeof(p -> 'consumoTela') = 'array' then p -> 'consumoTela' else '[]'::jsonb end,
    case when jsonb_typeof(p -> 'insumosRequeridos') = 'array' then p -> 'insumosRequeridos' end,
    coalesce(p -> 'trazo', '{}'::jsonb),
    nullif(p ->> 'fechaCorte', '')::date,
    coalesce(p -> 'ruta', '["CONFECCION","TINTORERIA","ACABADO"]'::jsonb),
    case when jsonb_typeof(p -> 'tercerosPlaneados') = 'object' then p -> 'tercerosPlaneados' end,
    nullif(p ->> 'cortadoPor', ''), nullif(p ->> 'revisadoPor', ''), nullif(p ->> 'observaciones', ''),
    'CORTADO', null, nullif(p ->> 'reemplazaAId', ''), now(),
    coalesce(p ->> 'creadoPor', '')
  )
  returning * into v_fila;
  return v_fila;
end $$;

-- Consumo de tela de una orden (uso interno: la orden ya está bloqueada y el rol revisado).
-- Reemplaza los CONSUMO_CORTE anteriores de la orden, crea uno (−) por rollo y deja consumo_tela y tela_usada.
-- Si un rollo queda en negativo NO falla: el proveedor despachó menos metros de los facturados.
create or replace function public._registrar_consumo(p_orden public.ordenes_corte, p_consumos jsonb, p_por text)
returns public.ordenes_corte
language plpgsql
set search_path = public, pg_temp
as $$
declare
  c        record;
  v_rollo  public.rollos_tela;
  v_precio integer;
  v_tela1  text;
  v_lista  jsonb := '[]'::jsonb;
  v_total  numeric := 0;
  v_fila   public.ordenes_corte;
begin
  if p_consumos is null or jsonb_typeof(p_consumos) <> 'array' then
    raise exception 'El consumo de tela debe ser una lista de rollos.' using hint = 'consumoTela';
  end if;

  delete from public.movimientos_material m
   where m.orden_corte_id = p_orden.id and m.tipo = 'CONSUMO_CORTE';

  for c in
    select e ->> 'rolloId' as rollo_id, (e ->> 'metros')::numeric as metros, x.ord
      from jsonb_array_elements(p_consumos) with ordinality as x(e, ord)
     order by x.ord
  loop
    select * into v_rollo from public.rollos_tela r where r.id = c.rollo_id;
    if not found then
      raise exception 'El rollo % no existe.', coalesce(c.rollo_id, '(vacío)') using hint = 'consumoTela';
    end if;
    if c.metros is null or c.metros <= 0 then
      raise exception 'Escriba los metros que se sacaron del rollo %.', v_rollo.codigo using hint = 'consumoTela';
    end if;
    if v_lista @> jsonb_build_array(jsonb_build_object('rolloId', v_rollo.id)) then
      raise exception 'El rollo % está repetido.', v_rollo.codigo using hint = 'consumoTela';
    end if;
    if p_orden.tela_id is not null and v_rollo.tela_id <> p_orden.tela_id then
      raise exception 'El rollo % es de otra tela (%), no de la tela de la orden %.',
        v_rollo.codigo, (select t.nombre from public.telas t where t.id = v_rollo.tela_id), p_orden.codigo_satelite
        using hint = 'consumoTela';
    end if;
    -- Orden sin tela: todos los rollos deben ser de la misma tela (esa queda como la tela de la orden).
    v_tela1 := coalesce(v_tela1, v_rollo.tela_id);
    if p_orden.tela_id is null and v_rollo.tela_id <> v_tela1 then
      raise exception 'Los rollos deben ser todos de la misma tela.' using hint = 'consumoTela';
    end if;
    select t.precio_metro into v_precio from public.telas t where t.id = v_rollo.tela_id;

    perform public._insertar_movimiento(jsonb_build_object(
      'fecha', coalesce(p_orden.fecha_corte, p_orden.fecha),
      'tipo', 'CONSUMO_CORTE', 'material', 'TELA', 'materialId', v_rollo.tela_id, 'rolloId', v_rollo.id,
      'cantidad', -c.metros, 'costoUnitario', coalesce(v_rollo.costo_metro, v_precio), 'ordenCorteId', p_orden.id,
      'terceroId', p_orden.satelite_id,
      'observaciones', 'Corte ' || p_orden.codigo_satelite || ' · rollo ' || v_rollo.codigo,
      'registradoPor', coalesce(p_por, '')));
    v_lista := v_lista || jsonb_build_array(jsonb_build_object('rolloId', v_rollo.id, 'metros', c.metros));
    v_total := v_total + c.metros;
  end loop;

  update public.ordenes_corte o
     set consumo_tela = v_lista,
         tela_usada = case when jsonb_array_length(v_lista) > 0 then v_total else o.tela_usada end,
         unidad_tela = case when jsonb_array_length(v_lista) > 0 then 'm' else o.unidad_tela end,
         tela_id = coalesce(o.tela_id, (select r.tela_id from public.rollos_tela r
                                         where r.id = v_lista -> 0 ->> 'rolloId'))
   where o.id = p_orden.id
  returning * into v_fila;
  return v_fila;
end $$;

-- crear_orden_corte: igual que antes; si trae consumoTela, también descuenta los rollos.
create or replace function public.crear_orden_corte(p jsonb)
returns public.ordenes_corte
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sat   public.terceros;
  v_orden public.ordenes_corte;
begin
  perform public.exigir_rol(array['admin', 'produccion']);
  if coalesce(p ->> 'sateliteId', '') = '' then
    raise exception 'Elija el satélite.' using hint = 'sateliteId';
  end if;
  if coalesce(p ->> 'referenciaCod', '') = '' then
    raise exception 'Elija la referencia.' using hint = 'referenciaCod';
  end if;
  v_sat := public._bloquear_satelite(p ->> 'sateliteId');
  v_orden := public._insertar_orden(p, v_sat);
  if jsonb_typeof(p -> 'consumoTela') = 'array' and jsonb_array_length(p -> 'consumoTela') > 0 then
    v_orden := public._registrar_consumo(v_orden, p -> 'consumoTela', p ->> 'creadoPor');
  end if;
  return v_orden;
end $$;

-- registrar_consumo_corte: de qué rollos salió la tela de la orden (reemplaza lo anterior).
create or replace function public.registrar_consumo_corte(p_orden_id text, p_consumos jsonb, p_por text)
returns public.ordenes_corte
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_orden public.ordenes_corte;
begin
  perform public.exigir_rol(array['admin', 'produccion']);
  select * into v_orden from public.ordenes_corte o where o.id = p_orden_id for update;
  if not found then
    raise exception 'La orden de corte no existe.' using hint = 'ordenCorteId';
  end if;
  if v_orden.anulada is not null then
    raise exception 'La orden % está anulada.', v_orden.codigo_satelite using hint = 'ordenCorteId';
  end if;
  return public._registrar_consumo(v_orden, coalesce(p_consumos, '[]'::jsonb), p_por);
end $$;

-- reasignar_satelite (v2): copia la orden al otro satélite con su siguiente código y le pasa el consumo de tela.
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
      'consumoTela', v_orden.consumo_tela,
      'insumosRequeridos', v_orden.insumos_requeridos,
      'trazo', v_orden.trazo,
      'fechaCorte', v_orden.fecha_corte,
      'ruta', v_orden.ruta,
      -- Si el satélite viejo iba a poner la garra, ahora la pone el nuevo.
      'tercerosPlaneados', case when v_orden.terceros_planeados ->> 'GARRA' = v_orden.satelite_id
                                then jsonb_set(v_orden.terceros_planeados, '{GARRA}', to_jsonb(v_sat.id))
                                else v_orden.terceros_planeados end,
      'reemplazaAId', v_orden.id,
      'cortadoPor', v_orden.cortado_por,
      'revisadoPor', v_orden.revisado_por,
      'observaciones', concat_ws(' · ', v_orden.observaciones,
                                 'Reasignada desde ' || v_orden.codigo_satelite || ': ' || p_motivo),
      'creadoPor', coalesce(nullif(p_por, ''), v_orden.creado_por)
    ),
    v_sat
  );

  -- La tela se cortó una sola vez: el consumo del kardex pasa a la orden nueva.
  update public.movimientos_material m
     set orden_corte_id = v_nueva.id, tercero_id = v_nueva.satelite_id
   where m.orden_corte_id = v_orden.id and m.tipo = 'CONSUMO_CORTE';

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

-- ---------- registrar_remision (v2): el ENVIO con insumos del inventario los descuenta (ENTREGA_TALLER) ----------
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
  v_ins     record;
  v_insumo  public.insumos;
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
    -- Sin bases: si una app vieja manda "base", se quita.
    case when exists (select 1 from jsonb_array_elements(p -> 'lineas') e where e ? 'base')
         then public._lineas_sin_base(p -> 'lineas') else p -> 'lineas' end,
    case when jsonb_typeof(p -> 'insumos') = 'array' then p -> 'insumos' end,
    (p ->> 'cierraEnvio')::boolean,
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

-- ---------- Rollos de tela ----------
-- p: lista de NuevoRollo [{ telaId, fechaEntrada, proveedor, factura, partida, metros, anchoM, costoMetro, registradoPor }]
-- Cada rollo recibe su código R0001, R0002… (nunca se repite) y una ENTRADA (+metros) en el kardex.
create or replace function public.registrar_rollos(p jsonb)
returns setof public.rollos_tela
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e       jsonb;
  i       integer := 0;
  v_tela  public.telas;
  v_num   bigint;
  v_rollo public.rollos_tela;
begin
  perform public.exigir_rol(array['admin', 'produccion', 'bodega']);
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 then
    raise exception 'No hay rollos para registrar.' using hint = 'rollos';
  end if;

  for e in select x from jsonb_array_elements(p) x loop
    i := i + 1;
    select * into v_tela from public.telas t where t.id = e ->> 'telaId';
    if not found then
      raise exception 'Rollo %: elija la tela.', i using hint = 'telaId';
    end if;
    if coalesce((e ->> 'metros')::numeric, 0) <= 0 then
      raise exception 'Rollo %: escriba los metros (mayor que cero).', i using hint = 'metros';
    end if;
    if coalesce((e ->> 'anchoM')::numeric, 0) <= 0 then
      raise exception 'Rollo %: escriba el ancho medido en metros (ej. 1,50).', i using hint = 'anchoM';
    end if;
    if (e ->> 'anchoM')::numeric >= 5 then
      raise exception 'Rollo %: el ancho % m no es posible: escríbalo en metros (ej. 1,50).', i, e ->> 'anchoM'
        using hint = 'anchoM';
    end if;

    v_num := public._siguiente_numero('rollos_tela', 'public.rollos_tela');
    insert into public.rollos_tela (
      numero, codigo, tela_id, fecha_entrada, proveedor, factura, partida, metros, ancho_m, costo_metro, registrado_por
    ) values (
      v_num, 'R' || lpad(v_num::text, greatest(4, length(v_num::text)), '0'),
      v_tela.id, coalesce(nullif(e ->> 'fechaEntrada', '')::date, current_date),
      coalesce(nullif(e ->> 'proveedor', ''), v_tela.proveedor), nullif(e ->> 'factura', ''),
      nullif(e ->> 'partida', ''), (e ->> 'metros')::numeric, (e ->> 'anchoM')::numeric,
      (e ->> 'costoMetro')::numeric::integer, coalesce(e ->> 'registradoPor', '')
    )
    returning * into v_rollo;

    perform public._insertar_movimiento(jsonb_build_object(
      'fecha', v_rollo.fecha_entrada, 'tipo', 'ENTRADA', 'material', 'TELA', 'materialId', v_tela.id,
      'rolloId', v_rollo.id, 'cantidad', v_rollo.metros, 'costoUnitario', coalesce(v_rollo.costo_metro, v_tela.precio_metro),
      'documento', v_rollo.factura,
      'observaciones', concat_ws(' · ', 'Entrada rollo ' || v_rollo.codigo, 'Partida ' || v_rollo.partida),
      'registradoPor', v_rollo.registrado_por));
    return next v_rollo;
  end loop;
end $$;

-- ---------- Movimiento manual: entrada de insumos, devolución del taller, ajuste por conteo ----------
-- (Los consumos de corte y las entregas a taller los crea el sistema, no se registran a mano.)
create or replace function public.registrar_movimiento_material(p jsonb)
returns public.movimientos_material
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cant numeric := (p ->> 'cantidad')::numeric;
begin
  perform public.exigir_rol(array['admin', 'produccion', 'bodega']);
  if coalesce(p ->> 'tipo', '') not in ('ENTRADA', 'DEVOLUCION', 'AJUSTE') then
    raise exception 'Solo se registran a mano entradas, devoluciones y ajustes.' using hint = 'tipo';
  end if;
  if coalesce(p ->> 'material', '') not in ('TELA', 'INSUMO') then
    raise exception 'Elija si es tela o insumo.' using hint = 'material';
  end if;
  if coalesce(p ->> 'materialId', '') = '' then
    raise exception 'Elija el material.' using hint = 'materialId';
  end if;
  if v_cant is null or v_cant = 0 then
    raise exception 'Escriba la cantidad.' using hint = 'cantidad';
  end if;
  if p ->> 'tipo' in ('ENTRADA', 'DEVOLUCION') and v_cant < 0 then
    raise exception 'La cantidad de una % debe ser positiva.', lower(p ->> 'tipo') using hint = 'cantidad';
  end if;
  if p ->> 'material' = 'TELA' and p ->> 'tipo' = 'ENTRADA' and coalesce(p ->> 'rolloId', '') = '' then
    raise exception 'La tela entra por rollos: use "Registrar rollos".' using hint = 'rolloId';
  end if;
  return public._insertar_movimiento(p);
end $$;

-- ---------- Códigos de barras ----------
-- Uso interno: devuelve el código de cada SKU (en el orden pedido, sin repetir). Los que no tienen reciben el
-- siguiente número de la serie (mayor asignado + 1, desde 77000000001). Bloquea para que dos ingresos a la vez
-- no saquen el mismo número. Nunca cambia un código existente.
create or replace function public._asignar_codigos_barras(p_skus text[])
returns setof public.codigos_barras
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_sku  text;
  v_sig  bigint;
  v_fila public.codigos_barras;
begin
  perform pg_advisory_xact_lock(hashtext('df_codigos_barras'));
  for v_sku in
    select s from (
      select upper(trim(x)) as s, min(ord) as ord
        from unnest(coalesce(p_skus, '{}'::text[])) with ordinality as u(x, ord)
       where coalesce(trim(x), '') <> ''
       group by upper(trim(x))
    ) t order by ord
  loop
    select * into v_fila from public.codigos_barras c where c.sku = v_sku;
    if not found then
      -- Primer número de la serie del catálogo: 77000000001 (PRIMER_CODIGO_BARRAS en types.ts).
      select greatest(coalesce(max(c.codigo::bigint), 0) + 1, 77000000001) into v_sig
        from public.codigos_barras c;
      insert into public.codigos_barras (sku, codigo) values (v_sku, v_sig::text) returning * into v_fila;
    end if;
    return next v_fila;
  end loop;
end $$;

create or replace function public.asignar_codigos_barras(p_skus text[])
returns setof public.codigos_barras
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.exigir_rol(array['admin', 'bodega']);
  return query select * from public._asignar_codigos_barras(p_skus);
end $$;

-- SKU de una línea de ingreso: CATEGORIA-REF-TALLA-TONO; la segunda con '-2DA'.
create or replace function public.sku_inventario(p_categoria text, p_ref text, p_talla text, p_tono text, p_calidad text)
returns text
language sql immutable
as $$
  select upper(p_categoria || '-' || p_ref || '-' || p_talla || '-' || p_tono)
         || case when p_calidad = 'SEGUNDA' then '-2DA' else '' end
$$;

-- Al ingresar a bodega, cada SKU nuevo recibe su código de barras en la misma operación.
create or replace function public.tg_ingresos_asignar_codigos()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_skus text[];
begin
  select array_agg(public.sku_inventario(r.categoria, r.cod, l ->> 'talla', l ->> 'tono', l ->> 'calidad') order by x.ord)
    into v_skus
    from public.ordenes_corte o
    join public.referencias r on r.cod = o.referencia_cod
    cross join lateral jsonb_array_elements(new.lineas) with ordinality as x(l, ord)
   where o.id = new.orden_corte_id
     and coalesce(l ->> 'talla', '') <> '' and coalesce(l ->> 'tono', '') <> ''
     and coalesce((l ->> 'cantidad')::numeric, 0) > 0;
  if v_skus is not null then
    perform public._asignar_codigos_barras(v_skus);
  end if;
  return null;
end $$;
drop trigger if exists ingresos_asignar_codigos on public.ingresos_bodega;
create trigger ingresos_asignar_codigos
  after insert or update of lineas on public.ingresos_bodega
  for each row execute function public.tg_ingresos_asignar_codigos();

-- ---------- Maestros con costo (solo admin): telas, tonos, insumos ----------
create or replace function public.guardar_tela(p jsonb)
returns public.telas
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_fila public.telas;
begin
  perform public.exigir_rol(array['admin']);
  if coalesce(trim(p ->> 'nombre'), '') = '' then
    raise exception 'Escriba el nombre de la tela.' using hint = 'nombre';
  end if;
  insert into public.telas as t (id, nombre, color, ancho_m, precio_metro, proveedor, composicion, stock_minimo_m, activo)
  values (
    coalesce(nullif(p ->> 'id', ''), gen_random_uuid()::text), trim(p ->> 'nombre'), nullif(trim(p ->> 'color'), ''),
    (p ->> 'anchoM')::numeric, (p ->> 'precioMetro')::numeric::integer, nullif(trim(p ->> 'proveedor'), ''),
    nullif(trim(p ->> 'composicion'), ''), (p ->> 'stockMinimoM')::numeric, coalesce((p ->> 'activo')::boolean, true)
  )
  on conflict (id) do update set
    nombre = excluded.nombre, color = excluded.color, ancho_m = excluded.ancho_m,
    precio_metro = excluded.precio_metro, proveedor = excluded.proveedor, composicion = excluded.composicion,
    stock_minimo_m = excluded.stock_minimo_m, activo = excluded.activo
  returning * into v_fila;
  return v_fila;
end $$;

create or replace function public.guardar_tono(p jsonb)
returns public.tonos
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_fila public.tonos;
begin
  perform public.exigir_rol(array['admin']);
  if coalesce(trim(p ->> 'cod'), '') = '' then
    raise exception 'Escriba el código del tono.' using hint = 'cod';
  end if;
  if coalesce(trim(p ->> 'nombre'), '') = '' then
    raise exception 'Escriba el nombre del tono.' using hint = 'nombre';
  end if;
  insert into public.tonos as t (cod, nombre, proceso, costo_estimado, activo)
  values (
    upper(trim(p ->> 'cod')), trim(p ->> 'nombre'), nullif(trim(p ->> 'proceso'), ''),
    (p ->> 'costoEstimado')::numeric::integer, coalesce((p ->> 'activo')::boolean, true)
  )
  on conflict (cod) do update set
    nombre = excluded.nombre, proceso = excluded.proceso, costo_estimado = excluded.costo_estimado,
    activo = excluded.activo
  returning * into v_fila;
  return v_fila;
end $$;

create or replace function public.guardar_insumo(p jsonb)
returns public.insumos
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_fila public.insumos;
begin
  perform public.exigir_rol(array['admin']);
  if coalesce(trim(p ->> 'id'), '') = '' then
    raise exception 'Escriba el código del insumo (ej. CRE-AZ-12).' using hint = 'id';
  end if;
  if coalesce(trim(p ->> 'nombre'), '') = '' then
    raise exception 'Escriba el nombre del insumo.' using hint = 'nombre';
  end if;
  insert into public.insumos as i (
    id, nombre, tipo, color, largo_cm, unidad, costo_unitario, proveedor, stock_minimo, se_entrega_en, activo
  ) values (
    upper(trim(p ->> 'id')), trim(p ->> 'nombre'), coalesce(nullif(p ->> 'tipo', ''), 'OTRO'),
    nullif(trim(p ->> 'color'), ''), (p ->> 'largoCm')::numeric, coalesce(nullif(p ->> 'unidad', ''), 'und'),
    (p ->> 'costoUnitario')::numeric::integer, nullif(trim(p ->> 'proveedor'), ''), (p ->> 'stockMinimo')::numeric,
    nullif(p ->> 'seEntregaEn', ''), coalesce((p ->> 'activo')::boolean, true)
  )
  on conflict (id) do update set
    nombre = excluded.nombre, tipo = excluded.tipo, color = excluded.color, largo_cm = excluded.largo_cm,
    unidad = excluded.unidad, costo_unitario = excluded.costo_unitario, proveedor = excluded.proveedor,
    stock_minimo = excluded.stock_minimo, se_entrega_en = excluded.se_entrega_en, activo = excluded.activo
  returning * into v_fila;
  return v_fila;
end $$;

-- =====================================================================================
-- 4. Seguridad por rol
-- =====================================================================================

alter table public.insumos              enable row level security;
alter table public.contadores           enable row level security;
alter table public.rollos_tela          enable row level security;
alter table public.movimientos_material enable row level security;
alter table public.codigos_barras       enable row level security;

-- Supabase da todo a anon/authenticated en las tablas nuevas: se quita y se da solo lo justo.
revoke all on public.insumos, public.contadores, public.rollos_tela, public.movimientos_material,
              public.codigos_barras from anon, authenticated;

-- Costos solo para el admin: las columnas de costo no se pueden leer directamente.
revoke select on public.telas, public.tonos from authenticated;
grant select (id, nombre, color, ancho_m, proveedor, composicion, stock_minimo_m, activo)
  on public.telas to authenticated;
grant select (cod, nombre, proceso, activo) on public.tonos to authenticated;
grant select (id, nombre, tipo, color, largo_cm, unidad, proveedor, stock_minimo, se_entrega_en, activo, creado_en)
  on public.insumos to authenticated;
grant select (id, numero, codigo, tela_id, fecha_entrada, proveedor, factura, partida, metros, ancho_m,
              creado_en, registrado_por)
  on public.rollos_tela to authenticated;
-- Corregir datos del rollo (no el código, la tela ni los metros: esos van con un ajuste).
grant update (proveedor, factura, partida, ancho_m) on public.rollos_tela to authenticated;
grant select (id, numero, fecha, tipo, material, material_id, rollo_id, cantidad, orden_corte_id, remision_id,
              tercero_id, documento, observaciones, registrado_por, creado_en)
  on public.movimientos_material to authenticated;
grant select on public.codigos_barras to authenticated;
-- Movimientos, rollos y códigos se CREAN solo por funciones (consecutivos atómicos). El kardex no se edita:
-- lo que esté mal se corrige con un AJUSTE.

drop policy if exists insumos_leer on public.insumos;
create policy insumos_leer on public.insumos
  for select to authenticated using (public.rol_actual() is not null);

drop policy if exists rollos_leer on public.rollos_tela;
create policy rollos_leer on public.rollos_tela
  for select to authenticated using (public.rol_actual() in ('admin', 'produccion', 'bodega'));
drop policy if exists rollos_corregir on public.rollos_tela;
create policy rollos_corregir on public.rollos_tela
  for update to authenticated
  using (public.rol_actual() in ('admin', 'produccion', 'bodega'))
  with check (public.rol_actual() in ('admin', 'produccion', 'bodega'));

drop policy if exists movimientos_leer on public.movimientos_material;
create policy movimientos_leer on public.movimientos_material
  for select to authenticated using (public.rol_actual() in ('admin', 'produccion', 'bodega'));

-- El vendedor también lee los códigos (para vender con el lector).
drop policy if exists codigos_leer on public.codigos_barras;
create policy codigos_leer on public.codigos_barras
  for select to authenticated using (public.rol_actual() is not null);
-- contadores: sin políticas → nadie lo lee ni lo escribe desde la app.

-- Vista de costos: el admin la lee; para los demás sale vacía (igual que terceros_tarifas).
create or replace view public.costos with (security_barrier = true) as
  select 'TELA'::text as tabla, t.id, t.precio_metro::numeric as costo from public.telas t
   where public.rol_actual() = 'admin' and t.precio_metro is not null
  union all
  select 'TONO', t.cod, t.costo_estimado::numeric from public.tonos t
   where public.rol_actual() = 'admin' and t.costo_estimado is not null
  union all
  select 'INSUMO', i.id, i.costo_unitario::numeric from public.insumos i
   where public.rol_actual() = 'admin' and i.costo_unitario is not null
  union all
  select 'ROLLO', r.id, r.costo_metro::numeric from public.rollos_tela r
   where public.rol_actual() = 'admin' and r.costo_metro is not null
  union all
  select 'MOVIMIENTO', m.id, m.costo_unitario::numeric from public.movimientos_material m
   where public.rol_actual() = 'admin' and m.costo_unitario is not null;
revoke all on public.costos from anon, authenticated;
grant select on public.costos to authenticated;

-- Funciones: nada para anónimos; la app llama solo las públicas (todas revisan el rol por dentro).
revoke all on function public._curva_por_talla(jsonb) from public, anon, authenticated;
revoke all on function public._tela_usada_total(jsonb) from public, anon, authenticated;
revoke all on function public._lineas_sin_base(jsonb) from public, anon, authenticated;
revoke all on function public._siguiente_numero(text, regclass, text) from public, anon, authenticated;
revoke all on function public._insertar_movimiento(jsonb) from public, anon, authenticated;
revoke all on function public._insertar_orden(jsonb, public.terceros) from public, anon, authenticated;
revoke all on function public._registrar_consumo(public.ordenes_corte, jsonb, text) from public, anon, authenticated;
revoke all on function public._asignar_codigos_barras(text[]) from public, anon, authenticated;
revoke all on function public.tg_movimientos_validar() from public, anon, authenticated;
revoke all on function public.tg_codigos_barras_inmutables() from public, anon, authenticated;
revoke all on function public.tg_ingresos_asignar_codigos() from public, anon, authenticated;
revoke all on function public.registrar_consumo_corte(text, jsonb, text) from public, anon, authenticated;
revoke all on function public.registrar_rollos(jsonb) from public, anon, authenticated;
revoke all on function public.registrar_movimiento_material(jsonb) from public, anon, authenticated;
revoke all on function public.asignar_codigos_barras(text[]) from public, anon, authenticated;
revoke all on function public.sku_inventario(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.guardar_tela(jsonb) from public, anon, authenticated;
revoke all on function public.guardar_tono(jsonb) from public, anon, authenticated;
revoke all on function public.guardar_insumo(jsonb) from public, anon, authenticated;

grant execute on function public.registrar_consumo_corte(text, jsonb, text) to authenticated;
grant execute on function public.registrar_rollos(jsonb) to authenticated;
grant execute on function public.registrar_movimiento_material(jsonb) to authenticated;
grant execute on function public.asignar_codigos_barras(text[]) to authenticated;
grant execute on function public.sku_inventario(text, text, text, text, text) to authenticated;
grant execute on function public.guardar_tela(jsonb) to authenticated;
grant execute on function public.guardar_tono(jsonb) to authenticated;
grant execute on function public.guardar_insumo(jsonb) to authenticated;
-- crear_orden_corte, reasignar_satelite y registrar_remision conservan el permiso de 0003 (create or replace).

-- ---------- Tiempo real ----------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['insumos', 'rollos_tela', 'movimientos_material', 'codigos_barras'] loop
      if not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
