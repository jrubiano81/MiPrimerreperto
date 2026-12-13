#!/usr/bin/env node
// Genera supabase/seed.sql a partir de la semilla local (app/src/data/seed.ts) y del catálogo de códigos de barras
// (app/src/data/codigosCatalogo.ts). Así la nube y el modo local tienen EXACTAMENTE los mismos ids.
// Uso (desde la raíz del repo, Node 22+):  node --experimental-strip-types --no-warnings supabase/generar_seed.mjs
import { writeFileSync } from 'node:fs'
import { register } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// La semilla importa módulos del dominio sin extensión (como Vite): se prueba con '.ts' si Node no los encuentra.
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(especificador, contexto, siguiente) {
    try { return await siguiente(especificador, contexto) } catch (e) {
      if (e?.code === 'ERR_MODULE_NOT_FOUND' && /^\\.{1,2}\\//.test(especificador) && !/\\.[a-z]+$/.test(especificador)) {
        return siguiente(especificador + '.ts', contexto)
      }
      throw e
    }
  }`))

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const { maestrosIniciales } = await import(join(raiz, 'app/src/data/seed.ts'))
const { CODIGOS_CATALOGO } = await import(join(raiz, 'app/src/data/codigosCatalogo.ts'))
const m = maestrosIniciales()

const txt = (v) => (v === undefined || v === null ? 'null' : `'${String(v).replace(/'/g, "''")}'`)
const n = (v) => (v === undefined || v === null ? 'null' : String(Number(v)))
const b = (v) => (v ? 'true' : 'false')
const json = (v) => `${txt(JSON.stringify(v))}::jsonb`
const arr = (v) => (v && v.length ? `array[${v.map(txt).join(', ')}]::text[]` : `'{}'::text[]`)
const filas = (xs, f) => xs.map((x) => `  (${f(x).join(', ')})`).join(',\n')

const sql = `-- =====================================================================================
-- ERP DF Jeans — Semilla con datos reales (docs/memoria-negocio.md) — contrato v4
-- GENERADO por supabase/generar_seed.mjs desde app/src/data/seed.ts y app/src/data/codigosCatalogo.ts.
-- No se edita a mano: cambie la semilla local y vuelva a generar.
--
-- Se corre DESPUÉS de las migraciones 0001–0004. Se puede correr varias veces: lo que ya existe no se toca
-- (a las referencias sin ficha técnica y a las telas sin color se les completa lo que falte).
-- Punto de venta (v4): las cajas y el precio de segunda se cargan solo si ya se corrió 0006 (si no, se saltan:
-- vuelva a correr esta semilla después de 0006).
-- Cargue los códigos de barras del catálogo ANTES del primer ingreso a bodega.
-- =====================================================================================

-- ---------- Terceros (${m.terceros.length}) ----------
insert into public.terceros (id, tipo, nombre, prefijo, ciudad, tarifas, dias_estimados, capacidad_semanal, activo, notas)
select * from (values
${filas(m.terceros, (t) => [txt(t.id), txt(t.tipo), txt(t.nombre), txt(t.prefijo), txt(t.ciudad), json(t.tarifas ?? {}),
  `${n(t.diasEstimados)}::integer`, `${n(t.capacidadSemanal)}::integer`, b(t.activo), txt(t.notas)])}
) v (id, tipo, nombre, prefijo, ciudad, tarifas, dias_estimados, capacidad_semanal, activo, notas)
-- Si ya existe con otro id (semilla vieja), no se duplica.
where not exists (select 1 from public.terceros t where t.id <> v.id and t.tipo = v.tipo and lower(t.nombre) = lower(v.nombre))
on conflict do nothing;

-- ---------- Telas (${m.telas.length}) ----------
insert into public.telas (id, nombre, color, ancho_m, precio_metro, proveedor, composicion, stock_minimo_m, activo)
select * from (values
${filas(m.telas, (t) => [txt(t.id), txt(t.nombre), txt(t.color), `${n(t.anchoM)}::numeric`, `${n(t.precioMetro)}::integer`,
  txt(t.proveedor), txt(t.composicion), `${n(t.stockMinimoM)}::numeric`, b(t.activo)])}
) v (id, nombre, color, ancho_m, precio_metro, proveedor, composicion, stock_minimo_m, activo)
where not exists (select 1 from public.telas t where t.id <> v.id and lower(t.nombre) = lower(v.nombre))
on conflict (id) do update set
  color = coalesce(telas.color, excluded.color),
  composicion = coalesce(telas.composicion, excluded.composicion),
  stock_minimo_m = coalesce(telas.stock_minimo_m, excluded.stock_minimo_m);

-- ---------- Tonos (${m.tonos.length}): salen de tintorería; cualquier tono activo sale de cualquier tela ----------
insert into public.tonos (cod, nombre, proceso, costo_estimado, activo) values
${filas(m.tonos, (t) => [txt(t.cod), txt(t.nombre), txt(t.proceso), n(t.costoEstimado), b(t.activo ?? true)])}
on conflict (cod) do nothing;

-- ---------- Insumos (${m.insumos.length}) ----------
insert into public.insumos (id, nombre, tipo, color, largo_cm, unidad, costo_unitario, proveedor, stock_minimo, se_entrega_en, activo) values
${filas(m.insumos, (i) => [txt(i.id), txt(i.nombre), txt(i.tipo), txt(i.color), n(i.largoCm), txt(i.unidad), n(i.costoUnitario),
  txt(i.proveedor), n(i.stockMinimo), txt(i.seEntregaEn), b(i.activo)])}
on conflict (id) do nothing;

-- ---------- Referencias (${m.referencias.length}) con ficha técnica. Sin precio conocido → 0. ----------
insert into public.referencias (cod, nombre, categoria, tallas, consumo_tela_m, ancho_consumo_m, tela_ids, ficha,
                                precio_mayor, precio_detal, activo) values
${filas(m.referencias, (r) => [txt(r.cod), txt(r.nombre), txt(r.categoria), arr(r.tallas), n(r.consumoTelaM), n(r.anchoConsumoM),
  arr(r.telaIds), json(r.ficha ?? []), n(r.precioMayor ?? 0), n(r.precioDetal ?? 0), b(r.activo)])}
on conflict (cod) do update set
  ficha = case when referencias.ficha = '[]'::jsonb then excluded.ficha else referencias.ficha end,
  tela_ids = case when referencias.tela_ids = '{}'::text[] then excluded.tela_ids else referencias.tela_ids end,
  ancho_consumo_m = coalesce(referencias.ancho_consumo_m, excluded.ancho_consumo_m);

-- ---------- Punto de venta (v4, requiere 0006): precio de segunda y cajas (${(m.cajas ?? []).length}) ----------
do $semilla$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'referencias' and column_name = 'precio_segunda') then
${m.referencias.filter((r) => r.precioSegunda !== undefined).map((r) =>
  `    update public.referencias set precio_segunda = ${n(r.precioSegunda)} where cod = ${txt(r.cod)} and precio_segunda is null;`).join('\n') || '    null; -- (la semilla no trae precios de segunda)'}
  end if;
  if to_regclass('public.cajas') is not null then
${(m.cajas ?? []).length ? `    insert into public.cajas (prefijo, bodega, nombre, activo) values
${filas(m.cajas, (c) => [txt(c.prefijo), txt(c.bodega), txt(c.nombre), b(c.activo)]).replace(/^/gm, '  ')}
    on conflict (prefijo) do nothing;` : '    null;'}
  end if;
end $semilla$;

-- ---------- Códigos de barras del catálogo (${CODIGOS_CATALOGO.length}). Los SKUs nuevos siguen desde el mayor + 1. ----------
insert into public.codigos_barras (sku, codigo) values
${CODIGOS_CATALOGO.map(([sku, codigo]) => `  (${txt(sku)}, ${txt(codigo)})`).join(',\n')}
on conflict do nothing;
`

writeFileSync(join(raiz, 'supabase/seed.sql'), sql)
console.log(`seed.sql: ${m.terceros.length} terceros, ${m.telas.length} telas, ${m.tonos.length} tonos, ` +
  `${m.insumos.length} insumos, ${m.referencias.length} referencias, ${(m.cajas ?? []).length} cajas, ` +
  `${CODIGOS_CATALOGO.length} códigos de barras`)
