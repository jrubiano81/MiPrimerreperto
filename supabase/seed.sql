-- =====================================================================================
-- ERP DF Jeans — Semilla con datos reales (docs/memoria-negocio.md, 10 dic 2026)
-- Se puede correr varias veces: lo que ya existe no se toca (on conflict do nothing).
-- Pendientes marcados en "notas": nombres por confirmar, taller de acabados, 2 satélites que faltan.
-- =====================================================================================

-- ---------- Terceros ----------
insert into public.terceros (id, tipo, nombre, prefijo, ciudad, tarifas, dias_estimados, activo, notas) values
  ('sat-wa',  'SATELITE', 'Wilkin Abuanza',   'WA',  'Bogotá', '{"CONFECCION": 7000}', 30, true,
   'Principal. Pantalón/falda/short $7.000 (incluye garra). 15–30 días. Pago por lote. Confirmar apellido: Abuanza o Aubanza.'),
  ('sat-wig', 'SATELITE', 'Wilintong Gamez',  'WIG', 'Bogotá', '{"CONFECCION": 7000}', 30, true,
   'Principal. Mismas condiciones: $7.000 (incluye garra). 15–30 días. Pago por lote.'),
  ('sat-wim', 'SATELITE', 'Wilmar Gamez',     'WIM', 'Bogotá', '{"CONFECCION": 7000}', 30, true,
   'Lotes específicos o cuando hay cupo. Confirmar nombre: Wilmar o Wilmer.'),
  ('sat-jsq', 'SATELITE', 'José Quiroga',     'JSQ', 'Bogotá', '{"CONFECCION": 7500}', 30, true,
   'Chaquetería (Flecos, Pretinas) $7.500; también pantalón.'),
  ('tin-california', 'TINTORERIA', 'Tintorería California', null, 'Bogotá', '{"TINTORERIA": 4200}', 8, true,
   'Proveedor único. $4.200/prenda base (lavandería $3.800–$5.000 según proceso). 3–8 días. Pago por lote procesado.'),
  ('acb-por-definir', 'ACABADOS', 'Acabados (por definir)', null, 'Bogotá', '{"ACABADO": 0}', null, true,
   'PENDIENTE confirmar taller y tarifa (remate, botón, etiqueta, cartón). Kondory dejó $297 temporal; antes en sede costaba $2.907.')
on conflict (id) do nothing;

-- ---------- Referencias (15 bases de corte). Sin precio conocido → 0. ----------
insert into public.referencias (cod, nombre, categoria, tallas, consumo_tela_m, precio_mayor, precio_detal, activo) values
  ('SK', 'Skinny',            'PT', '{06,08,10,12,14,16,18,20}', 1.00, 42000, 104990, true),
  ('AC', 'Americano Cross',   'PT', '{06,08,10,12,14,16,18,20}', 1.14, 43000, 104990, true),
  ('BC', 'Bota Campana',      'PT', '{06,08,10,12,14,16}',       1.14, 48000, 114990, true),
  ('BR', 'Bota Recta Rígido', 'PT', '{06,08,10,12,14,16}',       1.14, 48000, 124990, true),
  ('PL', 'Palazzo Licrado',   'PT', '{06,08,10,12,14,16}',       1.20, 51000, 124990, true),
  ('WL', 'Wideleg',           'PT', '{06,08,10,12,14,16}',       1.20, 48000, 124990, true),
  ('BG', 'Baggy',             'PT', '{06,08,10,12,14,16}',       null,     0,      0, true),
  ('OB', 'Overol Baggy',      'PT', '{06,08,10,12,14,16}',       null,     0,      0, true),
  ('BF', 'Bota Recta Flecos', 'PT', '{06,08,10,12,14,16}',       null,     0,      0, true),
  ('FL', 'Falda Larga',       'FA', '{06,08,10,12,14}',          1.14, 46000, 124990, true),
  ('FC', 'Falda Corta',       'FA', '{06,08,10,12,14}',          null, 31000,  74990, true),
  ('SF', 'Short Flecos',      'SH', '{06,08,10,12,14,16}',       null, 31000,  74990, true),
  ('SB', 'Short Bota',        'SH', '{06,08,10,12,14,16}',       null, 31000,  74990, true),
  -- Chaquetas: consumo 0,85–0,95 m → se deja 0,90 (promedio).
  ('CF', 'Chaqueta Flecos',   'CH', '{S,M,L,XL}',                0.90, 39000, 109990, true),
  ('CP', 'Chaqueta Pretinas', 'CH', '{S,M,L,XL}',                0.90, 39000, 109990, true)
on conflict (cod) do nothing;

-- ---------- Tonos (salen de tintorería). Costo estimado = valor mínimo del rango. ----------
insert into public.tonos (cod, nombre, bases, proceso, costo_estimado) values
  ('NG',  'Negro',                    '{NEGRO}',  'Teñido sólido negro',            4200),
  ('GR',  'Gris',                     '{NEGRO}',  'Stone wash + teñido gris',       4200),
  ('GF',  'Gris Frosteado',           '{NEGRO}',  'Bleach + teñido gris frío',      4200),
  ('IN',  'Industrial',               '{INDIGO}', 'Stone wash estándar',            3800),
  ('MO',  'Medio Oscuro',             '{INDIGO}', 'Stone wash moderado',            3800),
  ('ME',  'Medio',                    '{INDIGO}', 'Stone wash + enzimático',        3800),
  ('MC',  'Medio Claro',              '{INDIGO}', 'Enzimático + suavizado',         3800),
  ('FM',  'Frosteado Medio',          '{INDIGO}', 'Bleach parcial + stone',         4200),
  ('FB',  'Frosteado Matizado Bebé',  '{INDIGO}', 'Bleach suave + tono azul bebé',  4500),
  ('FV',  'Frosteado Matizado Verde', '{INDIGO}', 'Bleach + tintura verde oliva',   4500),
  ('VE',  'Verdoso',                  '{INDIGO}', 'Teñido verde + stone',           4200),
  ('FA2', 'Frosteado Achocolatado',   '{INDIGO}', 'Bleach + tintura marrón',        4500)
on conflict (cod) do nothing;

-- ---------- Telas (Invertex, proveedor principal) ----------
insert into public.telas (id, nombre, base, ancho_m, precio_metro, proveedor, activo) values
  ('tela-magnun-negra-115',  'Magnun Negra 11.5 Onz', 'NEGRO',  1.70, 12600, 'Invertex', true),
  ('tela-magnun-azul-105',   'Magnun Azul 10.5 Onz',  'INDIGO', 1.70, 12600, 'Invertex', true),
  ('tela-magnun-azul-1275',  'Magnun Azul 12.75 Onz', 'INDIGO', 1.70, 12600, 'Invertex', true),
  ('tela-velvet-azul',       'Velvet Azul',           'INDIGO', 1.35, 13400, 'Invertex', true),
  ('tela-oslo',              'Oslo',                  'INDIGO', 1.50, 14600, 'Invertex', true),
  ('tela-croscros-black',    'CrosCros Black Blue',   'NEGRO',  1.50, 13600, 'Invertex', true),
  ('tela-croscros-azul',     'CrosCros Azul',         'INDIGO', 1.50, 13600, 'Invertex', true),
  ('tela-london-azul',       'London Azul',           'INDIGO', 1.50, 14600, 'Invertex', true)
on conflict (id) do nothing;
