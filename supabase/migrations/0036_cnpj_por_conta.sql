-- 0036 — o mesmo CNPJ pode estar em escritórios (contas) diferentes.
-- Antes: empresa.cnpj era único no sistema todo, e um escritório não conseguia cadastrar uma empresa
-- que já estava em outro escritório ("Já existe empresa com o CNPJ ...").
-- Agora: único dentro de cada conta. Cada escritório tem a sua cópia, com notas, tomadores, certificado
-- e importações próprios; o RLS por conta (0023/0025) continua separando um do outro.
--
-- Numeração da DPS: o número da DPS é do CNPJ na Receita, não da conta. Se duas contas emitirem pelo
-- mesmo CNPJ, o próximo número pula qualquer DPS que já exista no banco (de qualquer conta). O que foi
-- emitido fora do banco (outro programa) continua tratado pelo worker (0022: renumera e volta para a fila).

do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.empresa'::regclass and contype = 'u'
       and conkey = array[(select attnum from pg_attribute where attrelid = 'public.empresa'::regclass and attname = 'cnpj')]::smallint[]
  loop
    execute format('alter table public.empresa drop constraint %I', c);
  end loop;
end $$;

create unique index if not exists empresa_cnpj_por_conta on public.empresa (conta_id, cnpj);
create index if not exists empresa_cnpj on public.empresa (cnpj);

-- Próximo número livre da empresa: avança proximo_ndps e pula números cuja DPS já está em alguma nota.
create or replace function app.proximo_ndps_livre(p_empresa_id uuid)
returns table (serie_dps varchar, numero_dps bigint, id_dps varchar) language plpgsql security definer set search_path = public as $$
declare e public.empresa; v_num bigint; v_id varchar(45);
begin
  loop
    update public.empresa set proximo_ndps = proximo_ndps + 1 where id = p_empresa_id returning * into e;
    v_num := e.proximo_ndps - 1;
    v_id := app.montar_id_dps(e.cod_municipio, e.cnpj, e.serie_dps, v_num);
    exit when not exists (select 1 from public.nota n where n.id_dps = v_id);
  end loop;
  return query select e.serie_dps::varchar, v_num, v_id::varchar;
end $$;
revoke all on function app.proximo_ndps_livre(uuid) from public, anon, authenticated;

create or replace function public.fn_pegar_proxima_nota()
returns setof public.nota language plpgsql security definer set search_path = public as $$
declare v public.nota; l record;
begin
  select n.* into v from public.nota n
    join public.empresa em on em.id = n.empresa_id
   where n.situacao = 'na_fila'
     and (n.proxima_tentativa_em is null or n.proxima_tentativa_em <= now())
     and not em.pausada and em.ativa
   order by n.proxima_tentativa_em nulls first, n.enfileirada_em
   for update of n skip locked
   limit 1;
  if not found then
    return;
  end if;
  if v.numero_dps is null then
    select * into l from app.proximo_ndps_livre(v.empresa_id);
    update public.nota set serie_dps = l.serie_dps, numero_dps = l.numero_dps, id_dps = l.id_dps
     where empresa_id = v.empresa_id and id = v.id;
  end if;
  return query
    update public.nota set situacao = 'enviando' where empresa_id = v.empresa_id and id = v.id returning *;
end $$;

create or replace function public.fn_renumerar_dps(p_empresa_id uuid, p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare l record;
begin
  perform 1 from public.nota where empresa_id = p_empresa_id and id = p_id and situacao = 'enviando' for update;
  if not found then
    raise exception 'só nota em envio pode ser renumerada' using errcode = 'P0001';
  end if;
  select * into l from app.proximo_ndps_livre(p_empresa_id);
  update public.nota set serie_dps = l.serie_dps, numero_dps = l.numero_dps, id_dps = l.id_dps,
         situacao = 'na_fila', proxima_tentativa_em = null
   where empresa_id = p_empresa_id and id = p_id;
  return l.id_dps;
end $$;

revoke all on function public.fn_renumerar_dps(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_renumerar_dps(uuid, uuid) to service_role;
