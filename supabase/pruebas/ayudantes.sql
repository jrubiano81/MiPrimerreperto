-- Ayudantes de las pruebas (funciones temporales de la sesión). Se cargan antes de cada archivo de pruebas.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null

-- Ayudante: ejecuta un SQL y exige que FALLE con un mensaje que contenga el patrón.
create function pg_temp.debe_fallar(p_sql text, p_patron text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm ilike '%' || p_patron || '%' then
      raise notice 'OK (falló como debía): %', sqlerrm;
      return;
    end if;
    raise exception 'Falló con otro mensaje. Esperaba "%", llegó "%"', p_patron, sqlerrm;
  end;
  raise exception 'Debía fallar y no falló: %', p_sql;
end $$;
create function pg_temp.igual(p_real anyelement, p_esperado anyelement, p_que text) returns void language plpgsql as $$
begin
  if p_real is distinct from p_esperado then
    raise exception 'FALLA %: esperaba %, llegó %', p_que, p_esperado, p_real;
  end if;
  raise notice 'OK %: %', p_que, p_real;
end $$;
grant execute on all functions in schema pg_temp to public;
