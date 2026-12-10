-- =====================================================================================
-- ERP DF Jeans — 0001 Esquema
-- Tablas en snake_case que reflejan app/src/domain/types.ts (el contrato).
-- Correr en orden: 0001_esquema.sql → 0002_funciones.sql → 0003_seguridad.sql → seed.sql
--
-- Reglas de oro que la base de datos protege por sí sola:
--  * Cada satélite tiene prefijo único (2 a 4 letras mayúsculas: WA, WIG, WIM, JSQ…).
--  * El código del satélite (WA001) nunca se repite: UNIQUE (satelite_id, consecutivo_satelite) y UNIQUE codigo.
--  * Una orden de corte NUNCA se borra (solo se anula) y su satélite/consecutivo/código/número no cambian.
--  * El prefijo de un satélite que ya tiene órdenes no se puede cambiar (los códigos impresos quedarían mal).
-- =====================================================================================

-- gen_random_uuid() viene incluido en Postgres 13+ (no hace falta extensión).

-- ---------- Maestros ----------

create table public.terceros (
  id                 text primary key default gen_random_uuid()::text,
  tipo               text not null check (tipo in ('SATELITE', 'TINTORERIA', 'ACABADOS')),
  nombre             text not null check (length(trim(nombre)) > 0),
  prefijo            text check (prefijo is null or prefijo ~ '^[A-Z]{2,4}$'),
  telefono           text,
  ciudad             text,
  -- { "CONFECCION": 7000, "GARRA": 0 } — tarifa por prenda (COP) por proceso
  tarifas            jsonb not null default '{}'::jsonb check (jsonb_typeof(tarifas) = 'object'),
  dias_estimados     integer check (dias_estimados is null or dias_estimados >= 0),
  capacidad_semanal  integer check (capacidad_semanal is null or capacidad_semanal >= 0),
  activo             boolean not null default true,
  notas              text,
  creado_en          timestamptz not null default now(),
  -- Un satélite siempre tiene prefijo (sin él no hay consecutivo).
  constraint terceros_satelite_con_prefijo check (tipo <> 'SATELITE' or prefijo is not null)
);
comment on table public.terceros is 'Satélites (confección/garra), tintorerías y talleres de acabados.';

-- Prefijo único ENTRE SATÉLITES.
create unique index terceros_prefijo_satelite_uk on public.terceros (prefijo) where tipo = 'SATELITE';

create table public.referencias (
  cod              text primary key check (cod ~ '^[A-Z0-9]{1,6}$'),
  nombre           text not null,
  categoria        text not null check (categoria in ('PT', 'FA', 'SH', 'CH')),
  tallas           text[] not null default '{}',
  consumo_tela_m   numeric(6, 3),
  precio_mayor     integer not null default 0 check (precio_mayor >= 0),
  precio_detal     integer not null default 0 check (precio_detal >= 0),
  activo           boolean not null default true
);

create table public.tonos (
  cod             text primary key check (cod ~ '^[A-Z0-9]{1,6}$'),
  nombre          text not null,
  bases           text[] not null default '{}' check (bases <@ array['INDIGO', 'NEGRO', 'APT']::text[]),
  proceso         text,
  costo_estimado  integer check (costo_estimado is null or costo_estimado >= 0)
);

create table public.telas (
  id            text primary key default gen_random_uuid()::text,
  nombre        text not null,
  base          text not null check (base in ('INDIGO', 'NEGRO', 'APT')),
  ancho_m       numeric(6, 3),
  precio_metro  integer check (precio_metro is null or precio_metro >= 0),
  proveedor     text,
  activo        boolean not null default true
);

-- ---------- Usuarios (usuario de Supabase Auth → rol) ----------

create table public.perfiles (
  usuario_id  uuid primary key references auth.users (id) on delete cascade,
  email       text,
  nombre      text,
  rol         text not null default 'vendedor' check (rol in ('admin', 'produccion', 'bodega', 'vendedor')),
  activo      boolean not null default true,
  creado_en   timestamptz not null default now()
);
comment on table public.perfiles is
  'Rol de cada usuario: admin (todo), produccion (órdenes y movimientos), bodega (calidad e ingresos), vendedor (solo lectura).';
create index perfiles_email_idx on public.perfiles (lower(email));

-- ---------- Orden de corte (= lote) ----------

create table public.ordenes_corte (
  id                   text primary key default gen_random_uuid()::text,
  numero               integer not null unique check (numero > 0),
  satelite_id          text not null references public.terceros (id) on delete restrict,
  consecutivo_satelite integer not null check (consecutivo_satelite > 0),
  codigo_satelite      text not null unique check (codigo_satelite ~ '^[A-Z]{2,4}[0-9]{3,}$'),
  fecha                date not null,
  referencia_cod       text not null references public.referencias (cod) on delete restrict,
  coleccion            text,
  mercado              text,
  descripcion          text,
  curva                jsonb not null default '{}'::jsonb check (jsonb_typeof(curva) = 'object'),
  tela_id              text references public.telas (id) on delete restrict,
  tela_usada           jsonb not null default '{}'::jsonb check (jsonb_typeof(tela_usada) = 'object'),
  unidad_tela          text not null default 'm' check (unidad_tela in ('m', 'kg')),
  trazo                jsonb not null default '{}'::jsonb check (jsonb_typeof(trazo) = 'object'),
  fecha_corte          date,
  ruta                 jsonb not null default '["CONFECCION","TINTORERIA","ACABADO"]'::jsonb
                         check (jsonb_typeof(ruta) = 'array'),
  terceros_planeados   jsonb check (terceros_planeados is null or jsonb_typeof(terceros_planeados) = 'object'),
  cortado_por          text,
  revisado_por         text,
  observaciones        text,
  estado               text not null default 'CORTADO'
                         check (estado in ('CORTADO', 'EN_PROCESO', 'EN_CALIDAD', 'TERMINADO', 'ANULADO')),
  -- { "fecha": "...", "motivo": "...", "por": "...", "reemplazadaPorId": "..." } o null
  anulada              jsonb check (anulada is null or jsonb_typeof(anulada) = 'object'),
  creado_en            timestamptz not null default now(),
  creado_por           text not null default '',
  constraint ordenes_corte_satelite_consecutivo_uk unique (satelite_id, consecutivo_satelite)
);
create index ordenes_corte_satelite_idx on public.ordenes_corte (satelite_id);
create index ordenes_corte_fecha_idx on public.ordenes_corte (fecha);

-- ---------- Remisiones (envíos y recibos a terceros) ----------

create table public.remisiones (
  id                       text primary key default gen_random_uuid()::text,
  numero                   integer not null unique check (numero > 0),
  orden_corte_id           text not null references public.ordenes_corte (id) on delete restrict,
  tipo                     text not null check (tipo in ('ENVIO', 'RECIBO')),
  proceso                  text not null check (proceso in ('CONFECCION', 'TINTORERIA', 'GARRA', 'ACABADO')),
  tercero_id               text not null references public.terceros (id) on delete restrict,
  fecha                    date not null,
  fecha_estimada_regreso   date,
  lineas                   jsonb not null default '[]'::jsonb check (jsonb_typeof(lineas) = 'array'),
  insumos                  jsonb check (insumos is null or jsonb_typeof(insumos) = 'array'),
  cierra_envio             boolean,
  observaciones            text,
  registrado_por           text not null default '',
  creado_en                timestamptz not null default now()
);
create index remisiones_orden_idx on public.remisiones (orden_corte_id);
create index remisiones_tercero_idx on public.remisiones (tercero_id);

-- ---------- Calidad e ingreso a bodega ----------

create table public.inspecciones_calidad (
  id              text primary key default gen_random_uuid()::text,
  orden_corte_id  text not null references public.ordenes_corte (id) on delete restrict,
  fecha           date not null,
  lineas          jsonb not null default '[]'::jsonb check (jsonb_typeof(lineas) = 'array'),
  motivos         jsonb not null default '{}'::jsonb check (jsonb_typeof(motivos) = 'object'),
  responsable_id  text references public.terceros (id) on delete restrict,
  revisado_por    text not null default '',
  observaciones   text,
  creado_en       timestamptz not null default now()
);
create index inspecciones_orden_idx on public.inspecciones_calidad (orden_corte_id);

create table public.ingresos_bodega (
  id              text primary key default gen_random_uuid()::text,
  orden_corte_id  text not null references public.ordenes_corte (id) on delete restrict,
  fecha           date not null,
  bodega          text not null default 'BODEGA',
  lineas          jsonb not null default '[]'::jsonb check (jsonb_typeof(lineas) = 'array'),
  registrado_por  text not null default '',
  creado_en       timestamptz not null default now()
);
create index ingresos_orden_idx on public.ingresos_bodega (orden_corte_id);

-- =====================================================================================
-- Triggers de protección
-- =====================================================================================

-- El prefijo (y el tipo) de un satélite que ya tiene órdenes no se puede cambiar.
create or replace function public.tg_terceros_proteger_prefijo()
returns trigger language plpgsql as $$
begin
  if (new.prefijo is distinct from old.prefijo or new.tipo is distinct from old.tipo or new.id <> old.id)
     and exists (select 1 from public.ordenes_corte o where o.satelite_id = old.id) then
    raise exception 'No se puede cambiar el prefijo de % (%): ya tiene órdenes de corte con ese código.',
      old.nombre, old.prefijo
      using hint = 'prefijo';
  end if;
  return new;
end $$;

create trigger terceros_proteger_prefijo
  before update on public.terceros
  for each row execute function public.tg_terceros_proteger_prefijo();

-- Las órdenes de corte no se borran: se anulan.
create or replace function public.tg_ordenes_no_borrar()
returns trigger language plpgsql as $$
begin
  raise exception 'Las órdenes de corte no se borran: se anulan (el código % queda usado).', old.codigo_satelite
    using hint = 'id';
end $$;

create trigger ordenes_corte_no_borrar
  before delete on public.ordenes_corte
  for each row execute function public.tg_ordenes_no_borrar();

-- El satélite, el consecutivo, el código y el número de una orden no cambian nunca.
-- Una orden anulada no se puede "desanular".
create or replace function public.tg_ordenes_inmutables()
returns trigger language plpgsql as $$
begin
  if new.id <> old.id
     or new.satelite_id <> old.satelite_id
     or new.consecutivo_satelite <> old.consecutivo_satelite
     or new.codigo_satelite <> old.codigo_satelite
     or new.numero <> old.numero then
    raise exception 'No se puede cambiar el satélite, el consecutivo, el código ni el número de la orden %. Para cambiar de satélite use "reasignar".',
      old.codigo_satelite
      using hint = 'sateliteId';
  end if;
  if old.anulada is not null and new.anulada is distinct from old.anulada then
    raise exception 'La orden % ya está anulada y no se puede reactivar.', old.codigo_satelite
      using hint = 'anulada';
  end if;
  if old.anulada is not null and new.estado <> 'ANULADO' then
    raise exception 'La orden % está anulada.', old.codigo_satelite using hint = 'estado';
  end if;
  return new;
end $$;

create trigger ordenes_corte_inmutables
  before update on public.ordenes_corte
  for each row execute function public.tg_ordenes_inmutables();
