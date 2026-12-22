-- =====================================================================================
-- ERP DF Jeans — 0006 Punto de venta (contrato v4 de app/src/domain/types.ts, dic 2026)
--
-- Se corre UNA vez, después de 0001–0005. Se puede volver a correr sin daño (cada paso revisa si ya está hecho).
--
-- En el Madrugón la señal va y viene: la caja (un celular) vende SIN internet y sincroniza después. Por eso:
--  * Los documentos de la caja (clientes, ventas, abonos, movimientos de caja, cierres, traslados, conteos) llegan con
--    `id` UUID hecho en el celular. Mandar dos veces el mismo id NO duplica: la función devuelve el que ya estaba
--    (así la cola sin internet puede reintentar sin miedo aunque se haya perdido la respuesta).
--  * Ventas M1-0001… y traslados BD-T001…: código único por (caja, consecutivo); si otro documento ya tiene ese
--    código, se rechaza con un mensaje claro (el celular perdió su contador: debe pedir ultimos_consecutivos).
--
-- Tablas: cajas, clientes, ventas (líneas y pagos en jsonb), abonos, movimientos_caja, cierres_caja, traslados,
--         conteos, movimientos_producto. Columna nueva referencias.precio_segunda.
--   ¿Por qué líneas y pagos en jsonb y no en tablas aparte? La venta es un documento que nunca se edita (solo se anula),
--   siempre se lee entero, y llega entero de la cola sin internet: guardarlo en una sola fila hace la inserción
--   idempotente trivial (on conflict (id) do nothing) y es el mismo patrón de remisiones/ingresos. Lo que se consulta
--   en SQL (el crédito de la venta, para el cupo) queda además en su propia columna `credito`.
--
-- Funciones atómicas (todas revisan el rol por dentro y reciben el mismo JSON camelCase de la app):
--   guardar_caja, guardar_cliente, registrar_venta, anular_venta, registrar_abono, registrar_movimiento_caja,
--   registrar_cierre_caja, crear_traslado, recibir_traslado, registrar_conteo, ultimos_consecutivos.
--   * registrar_venta: pagos = total y CRÉDITO dentro del cupo. Bloquea la fila del cliente (FOR UPDATE) para que dos
--     cajas que le fían al mismo cliente al tiempo no se pasen del cupo entre las dos. Los abonos también la bloquean.
--   * recibir_traslado: bloquea el traslado; recibir dos veces se rechaza (salvo el MISMO recibo repetido por la cola,
--     que devuelve el que ya estaba sin crear entradas otra vez).
--   * registrar_cierre_caja: un cierre por caja y día (índice único + bloqueo de la caja).
--
-- Roles:
--   vendedor → vende, ve y crea clientes (sin crédito), registra abonos, base/gastos/retiros y cierre, recibe
--              traslados y hace conteos.
--   bodega   → crea y recibe traslados, hace conteos. Además (pedido del dueño) registra el RECIBO de arreglos.
--   admin    → todo: el ÚNICO que crea cajas, autoriza o cambia el crédito de un cliente y anula ventas.
--   Los usuarios NUEVOS nacen inactivos (sin permisos) hasta que el admin les asigna rol con asignar_rol: desde esta
--   versión el vendedor ya no es solo lectura.
-- =====================================================================================

-- =====================================================================================
-- 1. Columnas y tablas
-- =====================================================================================

alter table public.referencias add column if not exists precio_segunda integer
  check (precio_segunda is null or precio_segunda >= 0);
comment on column public.referencias.precio_segunda is
  'Precio de la SEGUNDA (uno solo, mayor y detal). Vacío = se vende a precio por mayor y la caja avisa.';

-- ---------- Cajas: un celular que vende = una caja ----------
create table if not exists public.cajas (
  prefijo    text primary key check (prefijo ~ '^[A-Z0-9]{1,4}$'),
  bodega     text not null check (length(trim(bodega)) > 0),
  nombre     text not null check (length(trim(nombre)) > 0),
  activo     boolean not null default true,
  creado_en  timestamptz not null default now()
);
comment on table public.cajas is 'Cajas del punto de venta. El prefijo arma los consecutivos sin internet (M1-0001, BD-T001).';

-- ---------- Clientes ----------
create table if not exists public.clientes (
  id                  uuid primary key,
  nombre              text not null check (length(trim(nombre)) > 0),
  telefono            text check (telefono is null or telefono ~ '^[0-9]{7,15}$'),
  tipo                text not null default 'DETAL' check (tipo in ('MAYORISTA', 'DETAL')),
  documento           text,
  ciudad              text,
  -- Crédito autorizado por un administrador (los dos o ninguno).
  credito_cupo        integer check (credito_cupo is null or credito_cupo > 0),
  credito_plazo_dias  integer check (credito_plazo_dias is null or credito_plazo_dias between 1 and 365),
  activo              boolean not null default true,
  notas               text,
  creado_en           timestamptz not null default now(),
  actualizado_en      timestamptz not null default now(),
  constraint clientes_credito_completo check ((credito_cupo is null) = (credito_plazo_dias is null))
);
create index if not exists clientes_telefono_idx on public.clientes (telefono);
comment on table public.clientes is
  'Clientes de la caja (se pueden crear sin internet). El crédito (cupo y plazo) solo lo pone o cambia un admin.';

-- ---------- Ventas ----------
create table if not exists public.ventas (
  id                 uuid primary key,
  codigo             text not null unique,
  caja_prefijo       text not null references public.cajas (prefijo) on delete restrict,
  consecutivo        integer not null check (consecutivo > 0),
  bodega             text not null,
  fecha              date not null,
  cliente_id         uuid references public.clientes (id) on delete restrict,
  tipo_precio        text not null check (tipo_precio in ('MAYOR', 'DETAL')),
  mayor_manual       boolean not null default false,
  -- [{ sku, referenciaCod, talla, tono, calidad, cantidad (±), precioLista, precio, reingresa?, motivoDevolucion?, loteCodigo? }]
  lineas             jsonb not null check (jsonb_typeof(lineas) = 'array' and jsonb_array_length(lineas) > 0),
  -- [{ medio, valor (±), referencia? }]
  pagos              jsonb not null default '[]'::jsonb check (jsonb_typeof(pagos) = 'array'),
  total              integer not null,
  -- Σ pagos CREDITO (lo que el cliente queda debiendo con esta venta).
  credito            integer not null default 0,
  efectivo_recibido  integer check (efectivo_recibido is null or efectivo_recibido >= 0),
  -- Sin llave foránea: la venta original puede venir de otro celular que todavía no ha sincronizado.
  venta_origen_id    uuid,
  anulada            jsonb check (anulada is null or jsonb_typeof(anulada) = 'object'),
  observaciones      text,
  vendedor           text not null check (length(trim(vendedor)) > 0),
  creado_en          timestamptz not null,
  sincronizado_en    timestamptz not null default now(),
  usuario_id         uuid,
  constraint ventas_caja_consecutivo_uk unique (caja_prefijo, consecutivo),
  constraint ventas_codigo_formato check (
    codigo = caja_prefijo || '-' || lpad(consecutivo::text, greatest(4, length(consecutivo::text)), '0')),
  constraint ventas_credito_con_cliente check (credito = 0 or cliente_id is not null)
);
create index if not exists ventas_fecha_idx on public.ventas (fecha);
create index if not exists ventas_bodega_idx on public.ventas (bodega, fecha);
create index if not exists ventas_origen_idx on public.ventas (venta_origen_id) where venta_origen_id is not null;
create index if not exists ventas_cliente_idx on public.ventas (cliente_id) where cliente_id is not null;
comment on table public.ventas is
  'Ventas, cambios y devoluciones de la caja. id UUID del celular; código M1-0001. Solo se anulan (admin), nunca se borran.';

-- ---------- Abonos de cartera ----------
create table if not exists public.abonos (
  id               uuid primary key,
  cliente_id       uuid not null references public.clientes (id) on delete restrict,
  fecha            date not null,
  valor            integer not null check (valor > 0),
  medio            text not null check (medio in ('EFECTIVO', 'NEQUI', 'DAVIPLATA', 'LLAVE')),
  referencia       text,
  caja_prefijo     text references public.cajas (prefijo) on delete restrict,
  observaciones    text,
  registrado_por   text not null check (length(trim(registrado_por)) > 0),
  creado_en        timestamptz not null,
  sincronizado_en  timestamptz not null default now(),
  usuario_id       uuid
);
create index if not exists abonos_cliente_idx on public.abonos (cliente_id);

-- ---------- Base, gastos y retiros de la caja ----------
create table if not exists public.movimientos_caja (
  id               uuid primary key,
  caja_prefijo     text not null references public.cajas (prefijo) on delete restrict,
  fecha            date not null,
  tipo             text not null check (tipo in ('BASE', 'GASTO', 'RETIRO')),
  valor            integer not null check (valor > 0),
  concepto         text not null default '',
  registrado_por   text not null check (length(trim(registrado_por)) > 0),
  creado_en        timestamptz not null,
  sincronizado_en  timestamptz not null default now(),
  usuario_id       uuid
);
create index if not exists movimientos_caja_idx on public.movimientos_caja (caja_prefijo, fecha);
-- Una sola BASE por caja y día.
create unique index if not exists movimientos_caja_una_base_uk on public.movimientos_caja (caja_prefijo, fecha)
  where tipo = 'BASE';

-- ---------- Cierres de caja ----------
create table if not exists public.cierres_caja (
  id                uuid primary key,
  caja_prefijo      text not null references public.cajas (prefijo) on delete restrict,
  fecha             date not null,
  resumen           jsonb not null check (jsonb_typeof(resumen) = 'object'),
  efectivo_contado  integer not null check (efectivo_contado >= 0),
  diferencia        integer not null,
  observaciones     text,
  cerrado_por       text not null check (length(trim(cerrado_por)) > 0),
  creado_en         timestamptz not null,
  sincronizado_en   timestamptz not null default now(),
  usuario_id        uuid,
  constraint cierres_caja_dia_uk unique (caja_prefijo, fecha)
);

-- ---------- Traslados entre sitios ----------
create table if not exists public.traslados (
  id               uuid primary key,
  codigo           text not null unique,
  caja_prefijo     text not null references public.cajas (prefijo) on delete restrict,
  consecutivo      integer not null check (consecutivo > 0),
  fecha            date not null,
  origen           text not null,
  destino          text not null,
  lineas           jsonb not null check (jsonb_typeof(lineas) = 'array' and jsonb_array_length(lineas) > 0),
  estado           text not null default 'EN_CAMINO' check (estado in ('EN_CAMINO', 'RECIBIDO')),
  recibido         jsonb check (recibido is null or jsonb_typeof(recibido) = 'array'),
  enviado_por      text not null check (length(trim(enviado_por)) > 0),
  recibido_por     text,
  recibido_en      timestamptz,
  observaciones    text,
  creado_en        timestamptz not null,
  sincronizado_en  timestamptz not null default now(),
  usuario_id       uuid,
  constraint traslados_caja_consecutivo_uk unique (caja_prefijo, consecutivo),
  constraint traslados_codigo_formato check (
    codigo = caja_prefijo || '-T' || lpad(consecutivo::text, greatest(3, length(consecutivo::text)), '0')),
  constraint traslados_origen_destino check (origen <> destino),
  constraint traslados_recibido_completo check ((estado = 'RECIBIDO') = (recibido is not null and recibido_en is not null))
);
create index if not exists traslados_estado_idx on public.traslados (estado, destino);

-- ---------- Conteos físicos ----------
create table if not exists public.conteos (
  id               uuid primary key,
  bodega           text not null,
  fecha            date not null,
  referencias      text[] not null default '{}',
  inicial          boolean not null default false,
  -- [{ sku, referenciaCod, talla, tono, calidad, sistema, contado }]
  lineas           jsonb not null check (jsonb_typeof(lineas) = 'array'),
  registrado_por   text not null check (length(trim(registrado_por)) > 0),
  creado_en        timestamptz not null,
  sincronizado_en  timestamptz not null default now(),
  usuario_id       uuid
);
create index if not exists conteos_bodega_idx on public.conteos (bodega, fecha);

-- ---------- Kardex de producto terminado (aparte de ingresos y ventas) ----------
create table if not exists public.movimientos_producto (
  id              uuid primary key default gen_random_uuid(),
  fecha           date not null,
  tipo            text not null check (tipo in ('INVENTARIO_INICIAL', 'AJUSTE', 'TRASLADO_SALIDA', 'TRASLADO_ENTRADA')),
  bodega          text not null,
  sku             text not null,
  referencia_cod  text not null,
  talla           text not null,
  tono            text not null default '',
  calidad         text not null check (calidad in ('PRIMERA', 'SEGUNDA')),
  -- Con signo: + entra, − sale.
  cantidad        integer not null check (cantidad <> 0),
  traslado_id     uuid references public.traslados (id) on delete restrict,
  conteo_id       uuid references public.conteos (id) on delete restrict,
  registrado_por  text not null default '',
  creado_en       timestamptz not null default now(),
  constraint movimientos_producto_signo check (
    (tipo = 'TRASLADO_SALIDA' and cantidad < 0) or (tipo = 'TRASLADO_ENTRADA' and cantidad > 0)
    or tipo in ('INVENTARIO_INICIAL', 'AJUSTE')),
  constraint movimientos_producto_documento check (
    (tipo in ('TRASLADO_SALIDA', 'TRASLADO_ENTRADA') and traslado_id is not null)
    or (tipo in ('INVENTARIO_INICIAL', 'AJUSTE') and conteo_id is not null))
);
create index if not exists movimientos_producto_bodega_idx on public.movimientos_producto (bodega, sku);
create index if not exists movimientos_producto_traslado_idx on public.movimientos_producto (traslado_id) where traslado_id is not null;
create index if not exists movimientos_producto_conteo_idx on public.movimientos_producto (conteo_id) where conteo_id is not null;

-- ---------- Documentos que no se borran ----------
create or replace function public.tg_pos_no_borrar()
returns trigger language plpgsql as $$
begin
  raise exception 'Los documentos de la caja no se borran (las ventas se anulan; lo demás se corrige con otro documento).'
    using hint = 'id';
end $$;
do $$
declare
  t text;
begin
  foreach t in array array['ventas', 'abonos', 'movimientos_caja', 'cierres_caja', 'traslados', 'conteos', 'movimientos_producto'] loop
    if not exists (select 1 from pg_trigger where tgname = t || '_no_borrar') then
      execute format('create trigger %I before delete on public.%I for each row execute function public.tg_pos_no_borrar()',
                     t || '_no_borrar', t);
    end if;
  end loop;
end $$;

-- =====================================================================================
-- 2. Ayudantes (uso interno)
-- =====================================================================================

-- Fecha de hoy en Colombia (el servidor de Supabase está en UTC: a las 8 p. m. allá ya es mañana).
create or replace function public._hoy()
returns date language sql stable as $$ select (now() at time zone 'America/Bogota')::date $$;

-- Texto → uuid con mensaje en español.
create or replace function public._a_uuid(p text, p_campo text default 'id')
returns uuid language plpgsql immutable as $$
begin
  if p is null or trim(p) = '' then
    raise exception 'Falta el identificador (%).', p_campo using hint = p_campo;
  end if;
  return trim(p)::uuid;
exception when invalid_text_representation then
  raise exception 'Identificador inválido (%): %.', p_campo, p using hint = p_campo;
end $$;

-- Texto → fecha con mensaje en español (vacío = hoy en Colombia).
create or replace function public._a_fecha(p text, p_campo text default 'fecha')
returns date language plpgsql stable as $$
begin
  if p is null or trim(p) = '' then return public._hoy(); end if;
  if p !~ '^\d{4}-\d{2}-\d{2}' then raise exception 'La fecha no es válida: %.', p using hint = p_campo; end if;
  return left(p, 10)::date;
exception when datetime_field_overflow or invalid_datetime_format then
  raise exception 'La fecha no es válida: %.', p using hint = p_campo;
end $$;

-- Texto → fecha-hora (vacío = ahora).
create or replace function public._a_fecha_hora(p text)
returns timestamptz language plpgsql stable as $$
begin
  if p is null or trim(p) = '' then return now(); end if;
  return p::timestamptz;
exception when others then
  return now();
end $$;

-- Número entero (cualquier signo) en un valor jsonb.
create or replace function public._es_entero(v jsonb)
returns boolean language sql immutable as $$
  select v is not null and jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric = trunc((v #>> '{}')::numeric)
$$;

-- Pesos para los mensajes: 1234567 → '$1.234.567'.
create or replace function public._pesos(p bigint)
returns text language sql immutable as $$
  select case when p < 0 then '-$' else '$' end || regexp_replace(abs(p)::text, '(\d)(?=(\d{3})+$)', '\1.', 'g')
$$;

-- Caja que existe y está activa.
create or replace function public._caja_activa(p_prefijo text)
returns public.cajas language plpgsql stable
set search_path = public, pg_temp
as $$
declare
  v public.cajas;
begin
  select * into v from public.cajas c where c.prefijo = upper(trim(coalesce(p_prefijo, '')));
  if not found then
    raise exception 'La caja % no existe (un administrador la crea en Maestros → Cajas).', coalesce(p_prefijo, '')
      using hint = 'cajaPrefijo';
  end if;
  if not v.activo then
    raise exception 'La caja % está inactiva.', v.prefijo using hint = 'cajaPrefijo';
  end if;
  return v;
end $$;

-- Valida líneas por SKU (traslados, recibos): sku, referencia, talla, calidad, cantidad entera >= p_minimo, sin
-- repetir SKU. p_vacia_ok: se acepta lista vacía (recibo en que no llegó nada).
create or replace function public._validar_lineas_sku(p jsonb, p_campo text, p_minimo integer, p_vacia_ok boolean default false)
returns void language plpgsql immutable as $$
declare
  l record;
  v_rep text;
begin
  if jsonb_typeof(p) is distinct from 'array' then
    raise exception 'Las prendas deben ser una lista.' using hint = p_campo;
  end if;
  if jsonb_array_length(p) = 0 and not p_vacia_ok then
    raise exception 'Agregue al menos una prenda.' using hint = p_campo;
  end if;
  for l in select e, x.ord from jsonb_array_elements(p) with ordinality as x(e, ord) loop
    if coalesce(trim(l.e ->> 'sku'), '') = '' or coalesce(l.e ->> 'referenciaCod', '') = ''
       or coalesce(l.e ->> 'talla', '') = '' then
      raise exception 'Línea %: falta el SKU, la referencia o la talla.', l.ord using hint = p_campo;
    end if;
    if coalesce(l.e ->> 'calidad', '') not in ('PRIMERA', 'SEGUNDA') then
      raise exception '%: la calidad debe ser PRIMERA o SEGUNDA.', l.e ->> 'sku' using hint = p_campo;
    end if;
    if not public._es_entero(l.e -> 'cantidad') or (l.e ->> 'cantidad')::int < p_minimo then
      raise exception '%: la cantidad debe ser un número entero de % o más.', l.e ->> 'sku', p_minimo using hint = p_campo;
    end if;
  end loop;
  select upper(trim(e ->> 'sku')) into v_rep from jsonb_array_elements(p) e
   group by upper(trim(e ->> 'sku')) having count(*) > 1 limit 1;
  if v_rep is not null then
    raise exception 'El SKU % está repetido.', v_rep using hint = p_campo;
  end if;
end $$;

-- Deuda actual de un cliente: ventas a crédito vigentes − abonos (negativo = saldo a favor).
create or replace function public._deuda_cliente(p_cliente uuid)
returns bigint language sql stable
set search_path = public, pg_temp
as $$
  select coalesce((select sum(v.credito) from public.ventas v where v.cliente_id = p_cliente and v.anulada is null), 0)
       - coalesce((select sum(a.valor) from public.abonos a where a.cliente_id = p_cliente), 0)
$$;

-- =====================================================================================
-- 3. Funciones de la caja
-- =====================================================================================

-- ---------- Cajas (solo admin) ----------
create or replace function public.guardar_caja(p jsonb)
returns public.cajas
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_fila public.cajas;
  v_prefijo text := upper(trim(coalesce(p ->> 'prefijo', '')));
begin
  perform public.exigir_rol(array['admin']);
  if v_prefijo !~ '^[A-Z0-9]{1,4}$' then
    raise exception 'El prefijo de la caja va con 1 a 4 letras o números (M1, M2, BD).' using hint = 'prefijo';
  end if;
  if coalesce(trim(p ->> 'bodega'), '') = '' then
    raise exception 'Elija el sitio donde vende la caja.' using hint = 'bodega';
  end if;
  if coalesce(trim(p ->> 'nombre'), '') = '' then
    raise exception 'Escriba el nombre de la caja.' using hint = 'nombre';
  end if;
  insert into public.cajas as c (prefijo, bodega, nombre, activo)
  values (v_prefijo, trim(p ->> 'bodega'), trim(p ->> 'nombre'), coalesce((p ->> 'activo')::boolean, true))
  on conflict (prefijo) do update set bodega = excluded.bodega, nombre = excluded.nombre, activo = excluded.activo
  returning * into v_fila;
  return v_fila;
end $$;

-- ---------- Clientes (admin y vendedor; el crédito solo el admin) ----------
create or replace function public.guardar_cliente(p jsonb)
returns public.clientes
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_rol    text := public.exigir_rol(array['admin', 'vendedor']);
  v_id     uuid := public._a_uuid(p ->> 'id', 'id');
  v_viejo  public.clientes;
  v_fila   public.clientes;
  v_cred   jsonb := case when jsonb_typeof(p -> 'credito') = 'object' then p -> 'credito' end;
  v_cupo   integer;
  v_plazo  integer;
  v_tel    text := nullif(regexp_replace(coalesce(p ->> 'telefono', ''), '\D', '', 'g'), '');
begin
  if coalesce(trim(p ->> 'nombre'), '') = '' then
    raise exception 'Escriba el nombre del cliente.' using hint = 'nombre';
  end if;
  if coalesce(p ->> 'tipo', 'DETAL') not in ('MAYORISTA', 'DETAL') then
    raise exception 'El tipo de cliente debe ser MAYORISTA o DETAL.' using hint = 'tipo';
  end if;
  if v_tel is not null and v_tel !~ '^[0-9]{7,15}$' then
    raise exception 'El teléfono no es válido.' using hint = 'telefono';
  end if;
  if v_cred is not null then
    if not public._es_entero(v_cred -> 'cupo') or (v_cred ->> 'cupo')::int <= 0 then
      raise exception 'El cupo de crédito va en pesos enteros, mayor que 0.' using hint = 'credito';
    end if;
    if not public._es_entero(v_cred -> 'plazoDias') or (v_cred ->> 'plazoDias')::int not between 1 and 365 then
      raise exception 'El plazo del crédito va en días (1 a 365).' using hint = 'credito';
    end if;
    v_cupo := (v_cred ->> 'cupo')::int;
    v_plazo := (v_cred ->> 'plazoDias')::int;
  end if;

  -- Bloquear al cliente: así un cambio de crédito no se cruza con una venta a crédito en curso.
  select * into v_viejo from public.clientes c where c.id = v_id for update;
  if v_rol <> 'admin' and (v_cupo, v_plazo) is distinct from (v_viejo.credito_cupo, v_viejo.credito_plazo_dias) then
    raise exception 'Solo un administrador autoriza o cambia el crédito de un cliente.' using hint = 'credito';
  end if;

  insert into public.clientes as c (id, nombre, telefono, tipo, documento, ciudad, credito_cupo, credito_plazo_dias,
                                    activo, notas, creado_en, actualizado_en)
  values (v_id, trim(p ->> 'nombre'), v_tel, coalesce(p ->> 'tipo', 'DETAL'), nullif(trim(p ->> 'documento'), ''),
          nullif(trim(p ->> 'ciudad'), ''), v_cupo, v_plazo, coalesce((p ->> 'activo')::boolean, true),
          nullif(trim(p ->> 'notas'), ''), public._a_fecha_hora(p ->> 'creadoEn'), now())
  on conflict (id) do update set
    nombre = excluded.nombre, telefono = excluded.telefono, tipo = excluded.tipo, documento = excluded.documento,
    ciudad = excluded.ciudad, credito_cupo = excluded.credito_cupo, credito_plazo_dias = excluded.credito_plazo_dias,
    activo = excluded.activo, notas = excluded.notas, actualizado_en = now()
  returning * into v_fila;
  return v_fila;
end $$;

-- ---------- Venta (admin y vendedor) ----------
-- p: NuevaVenta. Si ya existe una venta con ese id, la devuelve tal cual (reintento de la cola sin internet).
create or replace function public.registrar_venta(p jsonb)
returns public.ventas
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_id       uuid;
  v_fila     public.ventas;
  v_caja     public.cajas;
  v_cli      public.clientes;
  v_cli_id   uuid;
  v_consec   integer;
  v_codigo   text;
  v_total    bigint := 0;
  v_pagos    bigint := 0;
  v_credito  bigint := 0;
  v_deuda    bigint;
  v_rol      text;
  v_ori      public.ventas;
  v_quedan   integer;
  v_mayor    bigint;
  l          record;
begin
  v_rol := public.exigir_rol(array['admin', 'vendedor']);
  v_id := public._a_uuid(p ->> 'id', 'id');

  -- Idempotente: el mismo id no se guarda dos veces.
  select * into v_fila from public.ventas v where v.id = v_id;
  if found then return v_fila; end if;

  v_caja := public._caja_activa(p ->> 'cajaPrefijo');
  if coalesce(p ->> 'bodega', '') <> v_caja.bodega then
    raise exception 'La caja % vende en %, no en %.', v_caja.prefijo, v_caja.bodega, coalesce(p ->> 'bodega', '(vacío)')
      using hint = 'bodega';
  end if;
  if coalesce(trim(p ->> 'vendedor'), '') = '' then
    raise exception 'Escriba quién vende.' using hint = 'vendedor';
  end if;
  if not public._es_entero(p -> 'consecutivo') or (p ->> 'consecutivo')::int <= 0 then
    raise exception 'El consecutivo de la venta no es válido.' using hint = 'consecutivo';
  end if;
  v_consec := (p ->> 'consecutivo')::int;
  v_codigo := v_caja.prefijo || '-' || lpad(v_consec::text, greatest(4, length(v_consec::text)), '0');
  if coalesce(p ->> 'codigo', '') <> v_codigo then
    raise exception 'El código de la venta (%) no cuadra con la caja y el consecutivo (%).', p ->> 'codigo', v_codigo
      using hint = 'codigo';
  end if;
  if exists (select 1 from public.ventas v where v.caja_prefijo = v_caja.prefijo and v.consecutivo = v_consec) then
    raise exception 'El número % ya lo tiene otra venta. Actualice el consecutivo de la caja y vuelva a guardar.', v_codigo
      using hint = 'codigo';
  end if;
  if coalesce(p ->> 'tipoPrecio', '') not in ('MAYOR', 'DETAL') then
    raise exception 'El tipo de precio debe ser MAYOR o DETAL.' using hint = 'tipoPrecio';
  end if;

  -- Líneas: cantidad entera ≠ 0 (− = devuelve), precios enteros ≥ 0. total = Σ cantidad × precio.
  if jsonb_typeof(p -> 'lineas') is distinct from 'array' or jsonb_array_length(p -> 'lineas') = 0 then
    raise exception 'La venta no tiene prendas.' using hint = 'lineas';
  end if;
  for l in select e, x.ord from jsonb_array_elements(p -> 'lineas') with ordinality as x(e, ord) loop
    if coalesce(trim(l.e ->> 'sku'), '') = '' then
      raise exception 'Línea %: falta el SKU.', l.ord using hint = 'lineas';
    end if;
    if coalesce(l.e ->> 'calidad', '') not in ('PRIMERA', 'SEGUNDA') then
      raise exception '%: la calidad debe ser PRIMERA o SEGUNDA.', l.e ->> 'sku' using hint = 'lineas';
    end if;
    if not public._es_entero(l.e -> 'cantidad') or (l.e ->> 'cantidad')::int = 0 then
      raise exception '%: la cantidad debe ser un número entero distinto de 0.', l.e ->> 'sku' using hint = 'lineas';
    end if;
    if not public._es_entero(l.e -> 'precio') or (l.e ->> 'precio')::bigint < 0
       or not public._es_entero(l.e -> 'precioLista') or (l.e ->> 'precioLista')::bigint < 0 then
      raise exception '%: los precios van en pesos enteros, 0 o más.', l.e ->> 'sku' using hint = 'lineas';
    end if;
    -- Dic 2026 (Julián): "sin rebaja, el precio solo lo cambia el admin". Lo que lleva va al precio de lista.
    if v_rol <> 'admin' and (l.e ->> 'cantidad')::int > 0 and (l.e ->> 'precio')::bigint <> (l.e ->> 'precioLista')::bigint then
      raise exception '%: el precio debe ser el de lista (%). Solo un administrador lo cambia.',
        l.e ->> 'sku', public._pesos((l.e ->> 'precioLista')::bigint) using hint = 'lineas';
    end if;
    if v_rol <> 'admin' and (l.e ->> 'cantidad')::int < 0 and (l.e ->> 'precio')::bigint > (l.e ->> 'precioLista')::bigint then
      raise exception '%: la devolución no puede pasar de %.', l.e ->> 'sku', public._pesos((l.e ->> 'precioLista')::bigint)
        using hint = 'lineas';
    end if;
    -- Sin la venta original se recibe a precio por mayor (o el de segunda): así nadie devuelve por más de lo que pagó.
    if v_rol <> 'admin' and (l.e ->> 'cantidad')::int < 0 and coalesce(p ->> 'ventaOrigenId', '') = '' then
      select case when l.e ->> 'calidad' = 'SEGUNDA' and coalesce(r.precio_segunda, 0) > 0 then r.precio_segunda else r.precio_mayor end
        into v_mayor from public.referencias r where r.cod = l.e ->> 'referenciaCod';
      if (l.e ->> 'precio')::bigint > v_mayor then
        raise exception 'Sin la venta original, % se recibe a precio por mayor (%). Solo un administrador lo cambia.',
          l.e ->> 'sku', public._pesos(v_mayor) using hint = 'lineas';
      end if;
    end if;
    v_total := v_total + (l.e ->> 'cantidad')::bigint * (l.e ->> 'precio')::bigint;
  end loop;

  -- Devolución contra la venta original: no se devuelve lo que no llevó, ni dos veces, ni por más de lo que pagó.
  -- La original se BLOQUEA para que dos cajas a la vez no reciban la misma prenda. Si todavía no ha subido (la hizo otro
  -- celular sin señal), no se puede revisar y se deja pasar.
  if coalesce(p ->> 'ventaOrigenId', '') <> '' then
    select * into v_ori from public.ventas v where v.id = public._a_uuid(p ->> 'ventaOrigenId', 'ventaOrigenId') for update;
    if found then
      for l in select upper(trim(e ->> 'sku')) as sku, -sum((e ->> 'cantidad')::int) as n, max((e ->> 'precio')::bigint) as precio
                 from jsonb_array_elements(p -> 'lineas') e where (e ->> 'cantidad')::int < 0 group by 1 loop
        if v_ori.anulada is not null then
          raise exception 'La venta % está anulada: no se le puede devolver.', v_ori.codigo using hint = 'lineas';
        end if;
        select sum((e ->> 'cantidad')::int) into v_quedan from jsonb_array_elements(v_ori.lineas) e
         where upper(trim(e ->> 'sku')) = l.sku and (e ->> 'cantidad')::int > 0;
        if v_quedan is null then
          raise exception '% no venía en la venta %.', l.sku, v_ori.codigo using hint = 'lineas';
        end if;
        v_quedan := v_quedan + coalesce((
          select sum((e ->> 'cantidad')::int) from public.ventas d, jsonb_array_elements(d.lineas) e
           where d.venta_origen_id = v_ori.id and d.anulada is null and d.id <> v_id
             and upper(trim(e ->> 'sku')) = l.sku and (e ->> 'cantidad')::int < 0), 0);
        if l.n > v_quedan then
          raise exception 'De % solo se pueden devolver % de la venta %.', l.sku, greatest(v_quedan, 0), v_ori.codigo using hint = 'lineas';
        end if;
        if l.precio > (select max((e ->> 'precio')::bigint) from jsonb_array_elements(v_ori.lineas) e
                        where upper(trim(e ->> 'sku')) = l.sku and (e ->> 'cantidad')::int > 0) then
          raise exception '% se devuelve máximo a lo que pagó en la venta %.', l.sku, v_ori.codigo using hint = 'lineas';
        end if;
      end loop;
    end if;
  end if;
  if v_rol <> 'admin' and coalesce((p ->> 'mayorManual')::boolean, false) then
    raise exception 'Solo un administrador puede cobrar al por mayor una venta que no llega a 5 prendas o a una curva.'
      using hint = 'tipoPrecio';
  end if;
  if not public._es_entero(p -> 'total') or (p ->> 'total')::bigint <> v_total then
    raise exception 'El total de la venta (%) no cuadra con las prendas (%).',
      public._pesos(coalesce((p ->> 'total')::numeric, 0)::bigint), public._pesos(v_total) using hint = 'total';
  end if;

  -- Pagos: medios válidos, valores enteros ≠ 0, Σ = total.
  if jsonb_typeof(coalesce(p -> 'pagos', '[]'::jsonb)) <> 'array' then
    raise exception 'Los pagos deben ser una lista.' using hint = 'pagos';
  end if;
  for l in select e from jsonb_array_elements(coalesce(p -> 'pagos', '[]'::jsonb)) e loop
    if coalesce(l.e ->> 'medio', '') not in ('EFECTIVO', 'NEQUI', 'DAVIPLATA', 'LLAVE', 'CREDITO') then
      raise exception 'Medio de pago inválido: %.', coalesce(l.e ->> 'medio', '(vacío)') using hint = 'pagos';
    end if;
    if not public._es_entero(l.e -> 'valor') or (l.e ->> 'valor')::bigint = 0 then
      raise exception 'Cada pago va en pesos enteros, distinto de 0.' using hint = 'pagos';
    end if;
    v_pagos := v_pagos + (l.e ->> 'valor')::bigint;
    if l.e ->> 'medio' = 'CREDITO' then v_credito := v_credito + (l.e ->> 'valor')::bigint; end if;
  end loop;
  if v_pagos <> v_total then
    raise exception 'Los pagos suman % y el total es %.', public._pesos(v_pagos), public._pesos(v_total) using hint = 'pagos';
  end if;

  -- Cliente. Con crédito: se BLOQUEA su fila para que dos cajas a la vez no se pasen del cupo entre las dos.
  if coalesce(p ->> 'clienteId', '') <> '' then
    v_cli_id := public._a_uuid(p ->> 'clienteId', 'clienteId');
    select * into v_cli from public.clientes c where c.id = v_cli_id for update;
    if not found then
      raise exception 'El cliente no existe.' using hint = 'clienteId';
    end if;
  end if;
  if v_credito <> 0 and v_cli_id is null then
    raise exception 'Para vender a crédito elija el cliente.' using hint = 'clienteId';
  end if;
  if v_credito > 0 then
    if not v_cli.activo then
      raise exception '% está inactivo: no se le puede fiar.', v_cli.nombre using hint = 'clienteId';
    end if;
    if v_cli.credito_cupo is null then
      raise exception '% no tiene crédito autorizado.', v_cli.nombre using hint = 'pagos';
    end if;
    v_deuda := public._deuda_cliente(v_cli.id);
    if v_deuda + v_credito > v_cli.credito_cupo then
      raise exception 'Crédito: % debe % y el cupo es %; con esta venta quedaría debiendo %.',
        v_cli.nombre, public._pesos(v_deuda), public._pesos(v_cli.credito_cupo), public._pesos(v_deuda + v_credito)
        using hint = 'pagos';
    end if;
  end if;

  insert into public.ventas (
    id, codigo, caja_prefijo, consecutivo, bodega, fecha, cliente_id, tipo_precio, mayor_manual, lineas, pagos,
    total, credito, efectivo_recibido, venta_origen_id, observaciones, vendedor, creado_en, sincronizado_en, usuario_id
  ) values (
    v_id, v_codigo, v_caja.prefijo, v_consec, v_caja.bodega, public._a_fecha(p ->> 'fecha'), v_cli_id,
    p ->> 'tipoPrecio', coalesce((p ->> 'mayorManual')::boolean, false), p -> 'lineas',
    coalesce(p -> 'pagos', '[]'::jsonb), v_total, v_credito,
    case when public._es_entero(p -> 'efectivoRecibido') then (p ->> 'efectivoRecibido')::int end,
    case when coalesce(p ->> 'ventaOrigenId', '') <> '' then public._a_uuid(p ->> 'ventaOrigenId', 'ventaOrigenId') end,
    nullif(trim(p ->> 'observaciones'), ''), trim(p ->> 'vendedor'), public._a_fecha_hora(p ->> 'creadoEn'), now(),
    auth.uid()
  )
  on conflict (id) do nothing
  returning * into v_fila;
  if not found then
    -- Otra sesión la guardó en este mismo instante (reintento simultáneo): se devuelve esa.
    select * into v_fila from public.ventas v where v.id = v_id;
  end if;
  return v_fila;
end $$;

-- ---------- Anular venta (solo admin) ----------
create or replace function public.anular_venta(p_id uuid, p_motivo text, p_por text)
returns public.ventas
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_fila public.ventas;
begin
  perform public.exigir_rol(array['admin']);
  if coalesce(trim(p_motivo), '') = '' then
    raise exception 'Escriba el motivo de la anulación.' using hint = 'motivo';
  end if;
  if coalesce(trim(p_por), '') = '' then
    raise exception 'Escriba quién anula la venta.' using hint = 'por';
  end if;
  select * into v_fila from public.ventas v where v.id = p_id for update;
  if not found then
    raise exception 'La venta no existe.' using hint = 'id';
  end if;
  if v_fila.anulada is not null then
    raise exception 'La venta % ya está anulada.', v_fila.codigo using hint = 'id';
  end if;
  update public.ventas v
     set anulada = jsonb_build_object('fecha', to_jsonb(now()), 'motivo', trim(p_motivo), 'por', trim(p_por))
   where v.id = p_id
  returning * into v_fila;
  return v_fila;
end $$;

-- ---------- Abono de cartera (admin y vendedor) ----------
create or replace function public.registrar_abono(p jsonb)
returns public.abonos
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_id    uuid;
  v_fila  public.abonos;
  v_cli   public.clientes;
  v_caja  text;
begin
  perform public.exigir_rol(array['admin', 'vendedor']);
  v_id := public._a_uuid(p ->> 'id', 'id');
  select * into v_fila from public.abonos a where a.id = v_id;
  if found then return v_fila; end if;

  -- Se bloquea al cliente igual que en la venta a crédito (la deuda se calcula con ventas y abonos).
  select * into v_cli from public.clientes c where c.id = public._a_uuid(p ->> 'clienteId', 'clienteId') for update;
  if not found then
    raise exception 'El cliente no existe.' using hint = 'clienteId';
  end if;
  if not public._es_entero(p -> 'valor') or (p ->> 'valor')::bigint <= 0 then
    raise exception 'El abono va en pesos enteros, mayor que 0.' using hint = 'valor';
  end if;
  if coalesce(p ->> 'medio', '') not in ('EFECTIVO', 'NEQUI', 'DAVIPLATA', 'LLAVE') then
    raise exception 'Medio de pago del abono inválido (efectivo, Nequi, Daviplata o llave).' using hint = 'medio';
  end if;
  if coalesce(trim(p ->> 'registradoPor'), '') = '' then
    raise exception 'Escriba quién recibe el abono.' using hint = 'registradoPor';
  end if;
  if coalesce(p ->> 'cajaPrefijo', '') <> '' then
    select c.prefijo into v_caja from public.cajas c where c.prefijo = upper(trim(p ->> 'cajaPrefijo'));
    if not found then
      raise exception 'La caja % no existe.', p ->> 'cajaPrefijo' using hint = 'cajaPrefijo';
    end if;
  end if;

  insert into public.abonos (id, cliente_id, fecha, valor, medio, referencia, caja_prefijo, observaciones,
                             registrado_por, creado_en, sincronizado_en, usuario_id)
  values (v_id, v_cli.id, public._a_fecha(p ->> 'fecha'), (p ->> 'valor')::int, p ->> 'medio',
          nullif(trim(p ->> 'referencia'), ''), v_caja, nullif(trim(p ->> 'observaciones'), ''),
          trim(p ->> 'registradoPor'), public._a_fecha_hora(p ->> 'creadoEn'), now(), auth.uid())
  on conflict (id) do nothing
  returning * into v_fila;
  if not found then select * into v_fila from public.abonos a where a.id = v_id; end if;
  return v_fila;
end $$;

-- ---------- Base, gasto o retiro de la caja (admin y vendedor) ----------
create or replace function public.registrar_movimiento_caja(p jsonb)
returns public.movimientos_caja
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_id    uuid;
  v_fila  public.movimientos_caja;
  v_caja  public.cajas;
  v_fecha date;
begin
  perform public.exigir_rol(array['admin', 'vendedor']);
  v_id := public._a_uuid(p ->> 'id', 'id');
  select * into v_fila from public.movimientos_caja m where m.id = v_id;
  if found then return v_fila; end if;

  v_caja := public._caja_activa(p ->> 'cajaPrefijo');
  v_fecha := public._a_fecha(p ->> 'fecha');
  if coalesce(p ->> 'tipo', '') not in ('BASE', 'GASTO', 'RETIRO') then
    raise exception 'El movimiento de caja debe ser BASE, GASTO o RETIRO.' using hint = 'tipo';
  end if;
  if not public._es_entero(p -> 'valor') or (p ->> 'valor')::bigint <= 0 then
    raise exception 'El valor va en pesos enteros, mayor que 0.' using hint = 'valor';
  end if;
  if p ->> 'tipo' in ('GASTO', 'RETIRO') and coalesce(trim(p ->> 'concepto'), '') = '' then
    raise exception 'Escriba en qué se gastó o quién retiró.' using hint = 'concepto';
  end if;
  if coalesce(trim(p ->> 'registradoPor'), '') = '' then
    raise exception 'Escriba quién registra.' using hint = 'registradoPor';
  end if;
  if p ->> 'tipo' = 'BASE' and exists (select 1 from public.movimientos_caja m
                                        where m.caja_prefijo = v_caja.prefijo and m.fecha = v_fecha and m.tipo = 'BASE') then
    raise exception 'La caja % ya tiene base el %.', v_caja.prefijo, v_fecha using hint = 'tipo';
  end if;

  insert into public.movimientos_caja (id, caja_prefijo, fecha, tipo, valor, concepto, registrado_por, creado_en,
                                       sincronizado_en, usuario_id)
  values (v_id, v_caja.prefijo, v_fecha, p ->> 'tipo', (p ->> 'valor')::int, coalesce(trim(p ->> 'concepto'), ''),
          trim(p ->> 'registradoPor'), public._a_fecha_hora(p ->> 'creadoEn'), now(), auth.uid())
  on conflict (id) do nothing
  returning * into v_fila;
  if not found then select * into v_fila from public.movimientos_caja m where m.id = v_id; end if;
  return v_fila;
end $$;

-- ---------- Cierre de caja (admin y vendedor): uno por caja y día ----------
create or replace function public.registrar_cierre_caja(p jsonb)
returns public.cierres_caja
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_id       uuid;
  v_fila     public.cierres_caja;
  v_caja     public.cajas;
  v_fecha    date;
  v_otro     public.cierres_caja;
  v_esperado bigint;
begin
  perform public.exigir_rol(array['admin', 'vendedor']);
  v_id := public._a_uuid(p ->> 'id', 'id');
  select * into v_fila from public.cierres_caja c where c.id = v_id;
  if found then return v_fila; end if;

  v_caja := public._caja_activa(p ->> 'cajaPrefijo');
  -- Bloquear la caja: dos cierres del mismo día a la vez, uno espera y el otro se rechaza.
  perform 1 from public.cajas c where c.prefijo = v_caja.prefijo for update;
  v_fecha := public._a_fecha(p ->> 'fecha');
  select * into v_otro from public.cierres_caja c where c.caja_prefijo = v_caja.prefijo and c.fecha = v_fecha;
  if found then
    raise exception 'La caja % ya se cerró el % (lo cerró %).', v_caja.prefijo, v_fecha, v_otro.cerrado_por
      using hint = 'fecha';
  end if;
  if jsonb_typeof(p -> 'resumen') is distinct from 'object' or not public._es_entero(p -> 'resumen' -> 'efectivoEsperado') then
    raise exception 'Falta el resumen del cuadre.' using hint = 'resumen';
  end if;
  if not public._es_entero(p -> 'efectivoContado') or (p ->> 'efectivoContado')::bigint < 0 then
    raise exception 'El efectivo contado va en pesos enteros, 0 o más.' using hint = 'efectivoContado';
  end if;
  v_esperado := (p -> 'resumen' ->> 'efectivoEsperado')::bigint;
  if not public._es_entero(p -> 'diferencia')
     or (p ->> 'diferencia')::bigint <> (p ->> 'efectivoContado')::bigint - v_esperado then
    raise exception 'La diferencia debe ser contado − esperado (%).',
      public._pesos((p ->> 'efectivoContado')::bigint - v_esperado) using hint = 'diferencia';
  end if;
  if coalesce(trim(p ->> 'cerradoPor'), '') = '' then
    raise exception 'Escriba quién cierra la caja.' using hint = 'cerradoPor';
  end if;

  insert into public.cierres_caja (id, caja_prefijo, fecha, resumen, efectivo_contado, diferencia, observaciones,
                                   cerrado_por, creado_en, sincronizado_en, usuario_id)
  values (v_id, v_caja.prefijo, v_fecha, p -> 'resumen', (p ->> 'efectivoContado')::int, (p ->> 'diferencia')::int,
          nullif(trim(p ->> 'observaciones'), ''), trim(p ->> 'cerradoPor'), public._a_fecha_hora(p ->> 'creadoEn'),
          now(), auth.uid())
  on conflict (id) do nothing
  returning * into v_fila;
  if not found then select * into v_fila from public.cierres_caja c where c.id = v_id; end if;
  return v_fila;
end $$;

-- ---------- Traslado (admin y bodega): EN_CAMINO + TRASLADO_SALIDA (−) por línea en el origen ----------
create or replace function public.crear_traslado(p jsonb)
returns public.traslados
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_id      uuid;
  v_fila    public.traslados;
  v_caja    public.cajas;
  v_consec  integer;
  v_codigo  text;
  l         record;
begin
  perform public.exigir_rol(array['admin', 'bodega', 'vendedor']);
  v_id := public._a_uuid(p ->> 'id', 'id');
  select * into v_fila from public.traslados t where t.id = v_id;
  if found then return v_fila; end if;

  v_caja := public._caja_activa(p ->> 'cajaPrefijo');
  if not public._es_entero(p -> 'consecutivo') or (p ->> 'consecutivo')::int <= 0 then
    raise exception 'El consecutivo del traslado no es válido.' using hint = 'consecutivo';
  end if;
  v_consec := (p ->> 'consecutivo')::int;
  v_codigo := v_caja.prefijo || '-T' || lpad(v_consec::text, greatest(3, length(v_consec::text)), '0');
  if coalesce(p ->> 'codigo', '') <> v_codigo then
    raise exception 'El código del traslado (%) no cuadra con la caja y el consecutivo (%).', p ->> 'codigo', v_codigo
      using hint = 'codigo';
  end if;
  if exists (select 1 from public.traslados t where t.caja_prefijo = v_caja.prefijo and t.consecutivo = v_consec) then
    raise exception 'El número % ya lo tiene otro traslado. Actualice el consecutivo de la caja y vuelva a guardar.', v_codigo
      using hint = 'codigo';
  end if;
  if coalesce(trim(p ->> 'origen'), '') = '' or coalesce(trim(p ->> 'destino'), '') = '' then
    raise exception 'Elija de dónde sale y adónde va.' using hint = 'destino';
  end if;
  if p ->> 'origen' = p ->> 'destino' then
    raise exception 'El origen y el destino deben ser distintos.' using hint = 'destino';
  end if;
  if coalesce(trim(p ->> 'enviadoPor'), '') = '' then
    raise exception 'Escriba quién envía.' using hint = 'enviadoPor';
  end if;
  perform public._validar_lineas_sku(p -> 'lineas', 'lineas', 1);

  insert into public.traslados (id, codigo, caja_prefijo, consecutivo, fecha, origen, destino, lineas, estado,
                                enviado_por, observaciones, creado_en, sincronizado_en, usuario_id)
  values (v_id, v_codigo, v_caja.prefijo, v_consec, public._a_fecha(p ->> 'fecha'), p ->> 'origen', p ->> 'destino',
          p -> 'lineas', 'EN_CAMINO', trim(p ->> 'enviadoPor'), nullif(trim(p ->> 'observaciones'), ''),
          public._a_fecha_hora(p ->> 'creadoEn'), now(), auth.uid())
  on conflict (id) do nothing
  returning * into v_fila;
  if not found then
    select * into v_fila from public.traslados t where t.id = v_id;
    return v_fila;
  end if;

  -- Sale del origen al enviar (aunque el stock quede negativo: la app avisa, no bloquea).
  for l in select e from jsonb_array_elements(v_fila.lineas) e loop
    insert into public.movimientos_producto (fecha, tipo, bodega, sku, referencia_cod, talla, tono, calidad, cantidad,
                                             traslado_id, registrado_por)
    values (v_fila.fecha, 'TRASLADO_SALIDA', v_fila.origen, upper(trim(l.e ->> 'sku')), l.e ->> 'referenciaCod',
            l.e ->> 'talla', coalesce(l.e ->> 'tono', ''), l.e ->> 'calidad', -(l.e ->> 'cantidad')::int,
            v_fila.id, v_fila.enviado_por);
  end loop;
  return v_fila;
end $$;

-- ---------- Recibir traslado (admin, bodega y vendedor): RECIBIDO + TRASLADO_ENTRADA (+) en el destino ----------
-- Recibir dos veces se rechaza. Excepción: el MISMO recibo (mismas prendas y misma persona) repetido por la cola sin
-- internet devuelve el traslado tal como quedó, sin crear entradas otra vez.
create or replace function public.recibir_traslado(p_id uuid, p_recibido jsonb, p_por text)
returns public.traslados
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_fila  public.traslados;
  l       record;
  v_env   jsonb;
begin
  perform public.exigir_rol(array['admin', 'bodega', 'vendedor']);
  -- Bloqueo: si dos celulares reciben a la vez, el segundo espera y luego ve que ya está RECIBIDO.
  select * into v_fila from public.traslados t where t.id = p_id for update;
  if not found then
    raise exception 'El traslado no existe.' using hint = 'id';
  end if;
  if v_fila.estado = 'RECIBIDO' then
    if v_fila.recibido = coalesce(p_recibido, '[]'::jsonb) and v_fila.recibido_por = trim(coalesce(p_por, '')) then
      return v_fila;
    end if;
    raise exception 'El traslado % ya se recibió (lo recibió % el %).', v_fila.codigo, v_fila.recibido_por,
      to_char(v_fila.recibido_en at time zone 'America/Bogota', 'YYYY-MM-DD HH24:MI') using hint = 'id';
  end if;
  if coalesce(trim(p_por), '') = '' then
    raise exception 'Escriba quién recibe.' using hint = 'por';
  end if;
  perform public._validar_lineas_sku(coalesce(p_recibido, '[]'::jsonb), 'recibido', 0, true);
  for l in select e from jsonb_array_elements(coalesce(p_recibido, '[]'::jsonb)) e loop
    select x into v_env from jsonb_array_elements(v_fila.lineas) x
     where upper(trim(x ->> 'sku')) = upper(trim(l.e ->> 'sku')) limit 1;
    if v_env is null then
      raise exception '% no venía en el traslado %.', l.e ->> 'sku', v_fila.codigo using hint = 'recibido';
    end if;
    if (l.e ->> 'cantidad')::int > (v_env ->> 'cantidad')::int then
      raise exception '%: llegaron % y solo se enviaron %.', l.e ->> 'sku', l.e ->> 'cantidad', v_env ->> 'cantidad'
        using hint = 'recibido';
    end if;
  end loop;

  update public.traslados t
     set estado = 'RECIBIDO', recibido = coalesce(p_recibido, '[]'::jsonb), recibido_por = trim(p_por), recibido_en = now()
   where t.id = p_id
  returning * into v_fila;

  for l in select e from jsonb_array_elements(v_fila.recibido) e where (e ->> 'cantidad')::int > 0 loop
    insert into public.movimientos_producto (fecha, tipo, bodega, sku, referencia_cod, talla, tono, calidad, cantidad,
                                             traslado_id, registrado_por)
    values (public._hoy(), 'TRASLADO_ENTRADA', v_fila.destino, upper(trim(l.e ->> 'sku')), l.e ->> 'referenciaCod',
            l.e ->> 'talla', coalesce(l.e ->> 'tono', ''), l.e ->> 'calidad', (l.e ->> 'cantidad')::int,
            v_fila.id, v_fila.recibido_por);
  end loop;
  return v_fila;
end $$;

-- ---------- Conteo físico (admin, bodega y vendedor) + un movimiento por diferencia ----------
-- INVENTARIO_INICIAL si es el conteo inicial del sitio; si no, AJUSTE. cantidad = contado − sistema.
create or replace function public.registrar_conteo(p jsonb)
returns public.conteos
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_id    uuid;
  v_fila  public.conteos;
  l       record;
  v_rep   text;
begin
  perform public.exigir_rol(array['admin', 'bodega', 'vendedor']);
  v_id := public._a_uuid(p ->> 'id', 'id');
  select * into v_fila from public.conteos c where c.id = v_id;
  if found then return v_fila; end if;

  if coalesce(trim(p ->> 'bodega'), '') = '' then
    raise exception 'Elija el sitio que se contó.' using hint = 'bodega';
  end if;
  if coalesce(trim(p ->> 'registradoPor'), '') = '' then
    raise exception 'Escriba quién contó.' using hint = 'registradoPor';
  end if;
  if jsonb_typeof(p -> 'lineas') is distinct from 'array' or jsonb_array_length(p -> 'lineas') = 0 then
    raise exception 'El conteo no tiene prendas.' using hint = 'lineas';
  end if;
  for l in select e, x.ord from jsonb_array_elements(p -> 'lineas') with ordinality as x(e, ord) loop
    if coalesce(trim(l.e ->> 'sku'), '') = '' or coalesce(l.e ->> 'referenciaCod', '') = '' or coalesce(l.e ->> 'talla', '') = '' then
      raise exception 'Línea %: falta el SKU, la referencia o la talla.', l.ord using hint = 'lineas';
    end if;
    if coalesce(l.e ->> 'calidad', '') not in ('PRIMERA', 'SEGUNDA') then
      raise exception '%: la calidad debe ser PRIMERA o SEGUNDA.', l.e ->> 'sku' using hint = 'lineas';
    end if;
    if not public._es_entero(l.e -> 'sistema') or not public._es_entero(l.e -> 'contado') or (l.e ->> 'contado')::int < 0 then
      raise exception '%: lo contado y lo del sistema van en números enteros (contado 0 o más).', l.e ->> 'sku'
        using hint = 'lineas';
    end if;
  end loop;
  select upper(trim(e ->> 'sku')) into v_rep from jsonb_array_elements(p -> 'lineas') e
   group by upper(trim(e ->> 'sku')) having count(*) > 1 limit 1;
  if v_rep is not null then
    raise exception 'El SKU % está repetido en el conteo.', v_rep using hint = 'lineas';
  end if;

  insert into public.conteos (id, bodega, fecha, referencias, inicial, lineas, registrado_por, creado_en,
                              sincronizado_en, usuario_id)
  values (v_id, trim(p ->> 'bodega'), public._a_fecha(p ->> 'fecha'),
          coalesce((select array_agg(x) from jsonb_array_elements_text(
                      case when jsonb_typeof(p -> 'referencias') = 'array' then p -> 'referencias' else '[]'::jsonb end) x),
                   '{}'::text[]),
          coalesce((p ->> 'inicial')::boolean, false), p -> 'lineas', trim(p ->> 'registradoPor'),
          public._a_fecha_hora(p ->> 'creadoEn'), now(), auth.uid())
  on conflict (id) do nothing
  returning * into v_fila;
  if not found then
    select * into v_fila from public.conteos c where c.id = v_id;
    return v_fila;
  end if;

  for l in select e from jsonb_array_elements(v_fila.lineas) e
            where (e ->> 'contado')::int - (e ->> 'sistema')::int <> 0 loop
    insert into public.movimientos_producto (fecha, tipo, bodega, sku, referencia_cod, talla, tono, calidad, cantidad,
                                             conteo_id, registrado_por)
    values (v_fila.fecha, case when v_fila.inicial then 'INVENTARIO_INICIAL' else 'AJUSTE' end, v_fila.bodega,
            upper(trim(l.e ->> 'sku')), l.e ->> 'referenciaCod', l.e ->> 'talla', coalesce(l.e ->> 'tono', ''),
            l.e ->> 'calidad', (l.e ->> 'contado')::int - (l.e ->> 'sistema')::int, v_fila.id, v_fila.registrado_por);
  end loop;
  return v_fila;
end $$;

-- ---------- Mayor consecutivo guardado de una caja (para un celular que perdió su contador) ----------
create or replace function public.ultimos_consecutivos(p_caja text)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  perform public.exigir_rol(array['admin', 'produccion', 'bodega', 'vendedor']);
  return jsonb_build_object(
    'ventas', coalesce((select max(v.consecutivo) from public.ventas v where v.caja_prefijo = upper(trim(p_caja))), 0),
    'traslados', coalesce((select max(t.consecutivo) from public.traslados t where t.caja_prefijo = upper(trim(p_caja))), 0));
end $$;

-- =====================================================================================
-- 4. Bodega también registra el RECIBO de arreglos (pedido del dueño, dic 2026)
-- =====================================================================================
create or replace function public.registrar_remision(p jsonb)
returns public.remisiones
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_orden public.ordenes_corte;
  v_rol   text;
begin
  v_rol := public.exigir_rol(array['admin', 'produccion', 'bodega']);
  if v_rol = 'bodega' and not (coalesce((p ->> 'arreglo')::boolean, false) and p ->> 'tipo' = 'RECIBO') then
    raise exception 'Su rol (bodega) solo puede registrar el recibo de arreglos.' using hint = 'usuario';
  end if;
  -- Bloquear la orden: los movimientos de un mismo lote se registran uno detrás de otro.
  select * into v_orden from public.ordenes_corte o where o.id = p ->> 'ordenCorteId' for update;
  if not found then
    raise exception 'La orden de corte no existe.' using hint = 'ordenCorteId';
  end if;
  return public._insertar_remision(p, v_orden);
end $$;

-- =====================================================================================
-- 5. Usuarios nuevos: nacen SIN permisos hasta que el admin les asigna rol (el vendedor ya no es solo lectura)
-- =====================================================================================
create or replace function public.tg_crear_perfil()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.perfiles (usuario_id, email, nombre, rol, activo)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'nombre', split_part(new.email, '@', 1)), 'vendedor', false)
  on conflict (usuario_id) do nothing;
  return new;
end $$;
alter table public.perfiles alter column activo set default false;
comment on table public.perfiles is
  'Rol de cada usuario: admin (todo), produccion (órdenes y movimientos), bodega (calidad, ingresos, traslados, conteos '
  'y recibo de arreglos), vendedor (caja: ventas, clientes, abonos, cuadre, recibir traslados, conteos). Un usuario '
  'nuevo queda inactivo hasta que el admin corre asignar_rol.';

-- =====================================================================================
-- 6. Seguridad por rol
-- =====================================================================================

alter table public.cajas                enable row level security;
alter table public.clientes             enable row level security;
alter table public.ventas               enable row level security;
alter table public.abonos               enable row level security;
alter table public.movimientos_caja     enable row level security;
alter table public.cierres_caja         enable row level security;
alter table public.traslados            enable row level security;
alter table public.conteos              enable row level security;
alter table public.movimientos_producto enable row level security;

-- Nada directo: todo se ESCRIBE por las funciones (validan, son idempotentes y bloquean). Solo se lee.
revoke all on public.cajas, public.clientes, public.ventas, public.abonos, public.movimientos_caja, public.cierres_caja,
              public.traslados, public.conteos, public.movimientos_producto from anon, authenticated;
grant select on public.cajas, public.clientes, public.ventas, public.abonos, public.movimientos_caja, public.cierres_caja,
                public.traslados, public.conteos, public.movimientos_producto to authenticated;
-- referencias.precio_segunda: referencias ya se lee completa (select en 0003) y la escribe el admin (política).

-- Cajas, ventas, traslados, conteos y kardex de producto: todos los roles leen (el stock los necesita).
drop policy if exists cajas_leer on public.cajas;
create policy cajas_leer on public.cajas for select to authenticated using (public.rol_actual() is not null);
drop policy if exists ventas_leer on public.ventas;
create policy ventas_leer on public.ventas for select to authenticated using (public.rol_actual() is not null);
drop policy if exists traslados_leer on public.traslados;
create policy traslados_leer on public.traslados for select to authenticated using (public.rol_actual() is not null);
drop policy if exists conteos_leer on public.conteos;
create policy conteos_leer on public.conteos for select to authenticated using (public.rol_actual() is not null);
drop policy if exists movimientos_producto_leer on public.movimientos_producto;
create policy movimientos_producto_leer on public.movimientos_producto
  for select to authenticated using (public.rol_actual() is not null);
-- Clientes, cartera y plata de la caja: admin y vendedor.
drop policy if exists clientes_leer on public.clientes;
create policy clientes_leer on public.clientes
  for select to authenticated using (public.rol_actual() in ('admin', 'vendedor'));
drop policy if exists abonos_leer on public.abonos;
create policy abonos_leer on public.abonos
  for select to authenticated using (public.rol_actual() in ('admin', 'vendedor'));
drop policy if exists movimientos_caja_leer on public.movimientos_caja;
create policy movimientos_caja_leer on public.movimientos_caja
  for select to authenticated using (public.rol_actual() in ('admin', 'vendedor'));
drop policy if exists cierres_caja_leer on public.cierres_caja;
create policy cierres_caja_leer on public.cierres_caja
  for select to authenticated using (public.rol_actual() in ('admin', 'vendedor'));

-- Funciones internas: nadie de afuera.
revoke all on function public.tg_pos_no_borrar() from public, anon, authenticated;
revoke all on function public._hoy() from public, anon, authenticated;
revoke all on function public._a_uuid(text, text) from public, anon, authenticated;
revoke all on function public._a_fecha(text, text) from public, anon, authenticated;
revoke all on function public._a_fecha_hora(text) from public, anon, authenticated;
revoke all on function public._es_entero(jsonb) from public, anon, authenticated;
revoke all on function public._pesos(bigint) from public, anon, authenticated;
revoke all on function public._caja_activa(text) from public, anon, authenticated;
revoke all on function public._validar_lineas_sku(jsonb, text, integer, boolean) from public, anon, authenticated;
revoke all on function public._deuda_cliente(uuid) from public, anon, authenticated;
revoke all on function public.tg_crear_perfil() from public, anon, authenticated;
-- Funciones de la app (cada una revisa el rol por dentro).
revoke all on function public.guardar_caja(jsonb) from public, anon, authenticated;
revoke all on function public.guardar_cliente(jsonb) from public, anon, authenticated;
revoke all on function public.registrar_venta(jsonb) from public, anon, authenticated;
revoke all on function public.anular_venta(uuid, text, text) from public, anon, authenticated;
revoke all on function public.registrar_abono(jsonb) from public, anon, authenticated;
revoke all on function public.registrar_movimiento_caja(jsonb) from public, anon, authenticated;
revoke all on function public.registrar_cierre_caja(jsonb) from public, anon, authenticated;
revoke all on function public.crear_traslado(jsonb) from public, anon, authenticated;
revoke all on function public.recibir_traslado(uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.registrar_conteo(jsonb) from public, anon, authenticated;
revoke all on function public.ultimos_consecutivos(text) from public, anon, authenticated;
grant execute on function public.guardar_caja(jsonb) to authenticated;
grant execute on function public.guardar_cliente(jsonb) to authenticated;
grant execute on function public.registrar_venta(jsonb) to authenticated;
grant execute on function public.anular_venta(uuid, text, text) to authenticated;
grant execute on function public.registrar_abono(jsonb) to authenticated;
grant execute on function public.registrar_movimiento_caja(jsonb) to authenticated;
grant execute on function public.registrar_cierre_caja(jsonb) to authenticated;
grant execute on function public.crear_traslado(jsonb) to authenticated;
grant execute on function public.recibir_traslado(uuid, jsonb, text) to authenticated;
grant execute on function public.registrar_conteo(jsonb) to authenticated;
grant execute on function public.ultimos_consecutivos(text) to authenticated;
-- registrar_remision conserva el permiso de 0003 (create or replace con la misma firma).

-- ---------- Tiempo real ----------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['cajas', 'clientes', 'ventas', 'abonos', 'movimientos_caja', 'cierres_caja', 'traslados',
                             'conteos', 'movimientos_producto'] loop
      if not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
