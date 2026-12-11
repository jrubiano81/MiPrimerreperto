-- Datos como los dejaba la versión 1 (con bases), para probar que 0004 los convierte bien.
-- Se corre como dueño de la base DESPUÉS de 0001–0003 y ANTES de 0004 (ver correr.sh).
\set ON_ERROR_STOP on
\set QUIET on

insert into public.terceros (id, tipo, nombre, prefijo, tarifas, activo) values
  ('sat-wa', 'SATELITE', 'Wilkin Abuanza', 'WA', '{"CONFECCION": 7000}', true),
  ('tin-california', 'TINTORERIA', 'Tintorería California', null, '{"TINTORERIA": 4200}', true),
  -- Id de la semilla vieja de la nube, usado en una orden: NO se puede renombrar.
  ('acb-por-definir', 'ACABADOS', 'Acabados (por definir)', null, '{"ACABADO": 0}', true);

insert into public.referencias (cod, nombre, categoria, tallas, consumo_tela_m, precio_mayor, precio_detal) values
  ('SK', 'Skinny', 'PT', '{06,08,10,12,14,16,18,20}', 1.00, 42000, 104990);

insert into public.tonos (cod, nombre, bases, proceso, costo_estimado) values
  ('NG', 'Negro', '{NEGRO}', 'Teñido sólido negro', 4200),
  ('MO', 'Medio Oscuro', '{INDIGO}', 'Stone wash moderado', 3800);

insert into public.telas (id, nombre, base, ancho_m, precio_metro, proveedor) values
  ('tela-velvet-azul', 'Velvet Azul', 'INDIGO', 1.35, 13400, 'Invertex'),
  -- Id de la semilla vieja de la nube, sin usar: se renombra al de la semilla local.
  ('tela-croscros-black', 'CrosCros Black Blue', 'NEGRO', 1.50, 13600, 'Invertex'),
  ('tela-apt', 'Dril APT', 'APT', 1.60, 9000, 'Otro');

insert into public.ordenes_corte (id, numero, satelite_id, consecutivo_satelite, codigo_satelite, fecha, referencia_cod,
                                  curva, tela_id, tela_usada, terceros_planeados) values
  ('orden-1', 1, 'sat-wa', 1, 'WA001', '2026-11-01', 'SK',
   '{"INDIGO":{"06":10,"08":20},"NEGRO":{"06":5,"10":7}}', 'tela-velvet-azul', '{"INDIGO":30.5,"NEGRO":12}',
   '{"ACABADO":"acb-por-definir"}'),
  ('orden-2', 2, 'sat-wa', 2, 'WA002', '2026-11-02', 'SK', '{"APT":{"12":4}}', null, '{}', null);

insert into public.remisiones (id, numero, orden_corte_id, tipo, proceso, tercero_id, fecha, lineas, insumos) values
  ('rem-1', 1, 'orden-1', 'ENVIO', 'CONFECCION', 'sat-wa', '2026-11-02',
   '[{"talla":"06","base":"INDIGO","cantidad":10},{"talla":"08","base":"INDIGO","cantidad":20},
     {"talla":"06","base":"NEGRO","cantidad":5},{"talla":"10","base":"NEGRO","cantidad":7}]',
   '[{"insumo":"Cremallera 12 cm","detalle":"Azul","cantidad":30}]'),
  ('rem-2', 2, 'orden-1', 'RECIBO', 'CONFECCION', 'sat-wa', '2026-11-20',
   '[{"talla":"06","base":"INDIGO","cantidad":9,"defecto":1},{"talla":"06","base":"NEGRO","cantidad":5},
     {"talla":"08","base":"INDIGO","cantidad":20},{"talla":"10","base":"NEGRO","cantidad":7}]', null),
  ('rem-3', 3, 'orden-1', 'ENVIO', 'TINTORERIA', 'tin-california', '2026-11-21',
   '[{"talla":"06","base":"INDIGO","tono":"MO","cantidad":10},{"talla":"06","base":"NEGRO","tono":"NG","cantidad":5}]', null);
