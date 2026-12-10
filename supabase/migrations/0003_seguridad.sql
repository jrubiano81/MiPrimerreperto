-- =====================================================================================
-- ERP DF Jeans — 0003 Seguridad por rol (RLS)
--
-- Roles (tabla perfiles, se asignan con: select asignar_rol('correo', 'rol');)
--   admin       → todo: maestros, tarifas, órdenes, movimientos, calidad, ingresos, usuarios.
--   produccion  → crea y edita órdenes de corte y remisiones (envíos/recibos). NO ve tarifas (ni pagos).
--   bodega      → calidad e ingresos a bodega; ve órdenes y remisiones para poder revisar.
--   vendedor    → solo lectura de órdenes de corte e ingresos a bodega (y de maestros, sin tarifas).
--
-- Las tarifas de los terceros (y con ellas la liquidación de pagos) solo las ve el admin:
--   * la columna terceros.tarifas no se puede leer directamente (permiso por columna);
--   * el admin las lee por la vista terceros_tarifas; para los demás esa vista sale vacía.
-- =====================================================================================

-- ---------- RLS en todas las tablas ----------
alter table public.terceros             enable row level security;
alter table public.referencias          enable row level security;
alter table public.tonos                enable row level security;
alter table public.telas                enable row level security;
alter table public.perfiles             enable row level security;
alter table public.ordenes_corte        enable row level security;
alter table public.remisiones           enable row level security;
alter table public.inspecciones_calidad enable row level security;
alter table public.ingresos_bodega      enable row level security;

-- ---------- Permisos base: nada para anónimos; a los usuarios, solo lo justo ----------
-- (Supabase da por defecto TODO a anon y authenticated; aquí se quita y se da solo lo necesario.)
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant usage on schema public to authenticated;
grant select on public.referencias, public.tonos, public.telas, public.perfiles,
                public.ordenes_corte, public.remisiones, public.inspecciones_calidad, public.ingresos_bodega
  to authenticated;
grant insert, update, delete on public.referencias, public.tonos, public.telas, public.perfiles
  to authenticated;
-- Órdenes y remisiones se CREAN solo por las funciones (consecutivo atómico). La orden se puede editar/anular,
-- nunca borrar.
grant update on public.ordenes_corte to authenticated;
grant update, delete on public.remisiones to authenticated;
grant insert, update, delete on public.inspecciones_calidad, public.ingresos_bodega to authenticated;

-- Terceros: se leen todas las columnas MENOS tarifas. Se escriben solo con guardar_tercero() (admin).
grant select (id, tipo, nombre, prefijo, telefono, ciudad, dias_estimados, capacidad_semanal, activo, notas, creado_en)
  on public.terceros to authenticated;

-- ---------- Funciones que puede llamar la app (todas revisan el rol por dentro) ----------
grant execute on function public.rol_actual() to authenticated;
grant execute on function public.crear_orden_corte(jsonb) to authenticated;
grant execute on function public.registrar_remision(jsonb) to authenticated;
grant execute on function public.reasignar_satelite(text, text, text, text) to authenticated;
grant execute on function public.guardar_tercero(jsonb) to authenticated;
grant execute on function public.asignar_rol(text, text) to authenticated;
grant execute on function public.formatear_codigo_satelite(text, integer) to authenticated;
-- exigir_rol, _insertar_orden, _bloquear_satelite y los triggers quedan solo para uso interno.

-- ---------- Políticas ----------

-- Maestros: todos los usuarios con rol los leen; solo admin los cambia.
create policy terceros_leer on public.terceros
  for select to authenticated using (public.rol_actual() is not null);

create policy referencias_leer on public.referencias
  for select to authenticated using (public.rol_actual() is not null);
create policy referencias_admin on public.referencias
  for all to authenticated using (public.rol_actual() = 'admin') with check (public.rol_actual() = 'admin');

create policy tonos_leer on public.tonos
  for select to authenticated using (public.rol_actual() is not null);
create policy tonos_admin on public.tonos
  for all to authenticated using (public.rol_actual() = 'admin') with check (public.rol_actual() = 'admin');

create policy telas_leer on public.telas
  for select to authenticated using (public.rol_actual() is not null);
create policy telas_admin on public.telas
  for all to authenticated using (public.rol_actual() = 'admin') with check (public.rol_actual() = 'admin');

-- Perfiles: cada quien ve el suyo; el admin ve y cambia todos.
create policy perfiles_propio on public.perfiles
  for select to authenticated using (usuario_id = auth.uid() or public.rol_actual() = 'admin');
create policy perfiles_admin on public.perfiles
  for all to authenticated using (public.rol_actual() = 'admin') with check (public.rol_actual() = 'admin');

-- Órdenes de corte: todos leen; admin y producción editan/anulan (los triggers protegen código y borrado).
create policy ordenes_leer on public.ordenes_corte
  for select to authenticated using (public.rol_actual() is not null);
create policy ordenes_editar on public.ordenes_corte
  for update to authenticated
  using (public.rol_actual() in ('admin', 'produccion'))
  with check (public.rol_actual() in ('admin', 'produccion'));

-- Remisiones: admin, producción y bodega leen (el vendedor no). Corregir o borrar: solo admin.
create policy remisiones_leer on public.remisiones
  for select to authenticated using (public.rol_actual() in ('admin', 'produccion', 'bodega'));
create policy remisiones_corregir on public.remisiones
  for update to authenticated using (public.rol_actual() = 'admin') with check (public.rol_actual() = 'admin');
create policy remisiones_borrar on public.remisiones
  for delete to authenticated using (public.rol_actual() = 'admin');

-- Calidad: admin, producción y bodega leen; admin y bodega registran; solo admin corrige/borra.
create policy inspecciones_leer on public.inspecciones_calidad
  for select to authenticated using (public.rol_actual() in ('admin', 'produccion', 'bodega'));
create policy inspecciones_crear on public.inspecciones_calidad
  for insert to authenticated with check (public.rol_actual() in ('admin', 'bodega'));
create policy inspecciones_corregir on public.inspecciones_calidad
  for update to authenticated using (public.rol_actual() = 'admin') with check (public.rol_actual() = 'admin');
create policy inspecciones_borrar on public.inspecciones_calidad
  for delete to authenticated using (public.rol_actual() = 'admin');

-- Ingresos a bodega: todos leen (el vendedor también); admin y bodega registran; solo admin corrige/borra.
create policy ingresos_leer on public.ingresos_bodega
  for select to authenticated using (public.rol_actual() is not null);
create policy ingresos_crear on public.ingresos_bodega
  for insert to authenticated with check (public.rol_actual() in ('admin', 'bodega'));
create policy ingresos_corregir on public.ingresos_bodega
  for update to authenticated using (public.rol_actual() = 'admin') with check (public.rol_actual() = 'admin');
create policy ingresos_borrar on public.ingresos_bodega
  for delete to authenticated using (public.rol_actual() = 'admin');

-- ---------- Tarifas: solo admin (vista) ----------
-- La vista corre con permisos de su dueño (lee la columna tarifas), pero filtra: solo devuelve filas al admin.
create view public.terceros_tarifas with (security_barrier = true) as
  select t.id, t.tarifas from public.terceros t where public.rol_actual() = 'admin';
revoke all on public.terceros_tarifas from anon;
grant select on public.terceros_tarifas to authenticated;

-- ---------- Tiempo real (la app se recarga cuando otro usuario guarda) ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.terceros, public.referencias, public.tonos, public.telas, public.ordenes_corte,
      public.remisiones, public.inspecciones_calidad, public.ingresos_bodega;
  end if;
end $$;
