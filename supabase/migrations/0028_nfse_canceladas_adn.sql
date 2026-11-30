-- 0028 — NFS-e importadas: canceladas/substituídas pelos eventos do ADN e tributos lidos do XML.
-- O documento é imutável (0005), então a situação e os valores ficam em tabelas ao lado:
--   nfse_evento_adn  eventos do ADN (cancelamento, substituição, cancelamento por ofício...) por chave da NFS-e;
--   nfse_valores     valores lidos do XML (ISS, retido ou não, retenções federais, líquido) por documento;
--   nfse_importada   visão das NFS-e importadas (ADN ou XML) já com a situação e os valores.
-- Pode rodar mais de uma vez.

create table if not exists public.nfse_evento_adn (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresa (id),
  chave_nfse varchar(50) not null,
  codigo text not null,                        -- tpEvento sem o "e": 101101, 105102, 105104, 305101...
  efeito text not null check (efeito in ('cancelada', 'substituida', 'nenhum')),
  chave_substituta varchar(50),
  ocorrido_em timestamptz,
  nsu bigint,
  documento_id uuid references public.documento (id),
  criado_em timestamptz not null default now(),
  unique (empresa_id, chave_nfse, codigo)
);
create index if not exists nfse_evento_adn_chave on public.nfse_evento_adn (chave_nfse) where efeito <> 'nenhum';
comment on table public.nfse_evento_adn is 'Eventos de NFS-e trazidos do ADN. efeito cancelada/substituida tira a nota dos totais.';

create table if not exists public.nfse_valores (
  documento_id uuid primary key references public.documento (id),
  empresa_id uuid not null references public.empresa (id),
  chave_acesso varchar(50),
  emitida_em timestamptz,
  cod_municipio text,                          -- município de incidência do ISS
  valor_servico numeric(18, 2),
  base_calculo numeric(18, 2),
  aliquota numeric(7, 4),
  valor_iss numeric(18, 2),                    -- vISSQN da NFS-e
  iss_retido boolean,
  ret_inss numeric(18, 2),
  ret_irrf numeric(18, 2),
  ret_csll numeric(18, 2),
  ret_pis numeric(18, 2),
  ret_cofins numeric(18, 2),
  total_retido numeric(18, 2),                 -- vTotalRet (ISS retido + federais)
  valor_liquido numeric(18, 2),
  chave_substituida varchar(50),               -- subst/chSubstda: esta nota substituiu aquela
  erro text,                                   -- XML que não deu para ler (não tenta de novo)
  lido_em timestamptz not null default now()
);
create index if not exists nfse_valores_chave on public.nfse_valores (chave_acesso);
create index if not exists nfse_valores_substituida on public.nfse_valores (chave_substituida) where chave_substituida is not null;

alter table public.adn_cursor add column if not exists eventos_nsu bigint not null default 0;
comment on column public.adn_cursor.eventos_nsu is 'Até onde a fila do ADN já foi relida atrás de eventos (cancelamentos). Menor que ultimo_nsu = falta reler.';

alter table public.nfse_evento_adn enable row level security;
alter table public.nfse_valores enable row level security;
grant select on public.nfse_evento_adn, public.nfse_valores to authenticated;
drop policy if exists nfse_evento_adn_ler on public.nfse_evento_adn;
create policy nfse_evento_adn_ler on public.nfse_evento_adn for select to authenticated using (app.pode_ver(empresa_id));
drop policy if exists nfse_valores_ler on public.nfse_valores;
create policy nfse_valores_ler on public.nfse_valores for select to authenticated using (app.pode_ver(empresa_id));

-- Situação de uma chave de NFS-e pelos eventos e substituições conhecidos (autorizada quando não há nada).
create or replace function public.fn_situacao_nfse(p_chave text) returns text
language sql stable security invoker set search_path = public as $$
  select case
    when p_chave is null then 'autorizada'
    when exists (select 1 from public.nfse_evento_adn e where e.chave_nfse = p_chave and e.efeito = 'cancelada') then 'cancelada'
    when exists (select 1 from public.nfse_evento_adn e where e.chave_nfse = p_chave and e.efeito = 'substituida')
      or exists (select 1 from public.nfse_valores s where s.chave_substituida = p_chave) then 'substituida'
    else 'autorizada'
  end
$$;
grant execute on function public.fn_situacao_nfse(text) to authenticated, service_role;

drop view if exists public.nfse_importada;
create view public.nfse_importada with (security_invoker = true) as
select
  d.id, d.empresa_id, d.papel, d.outra_parte, d.outra_parte_documento, d.numero_nfse, d.competencia, d.valor,
  d.nome_original, d.storage_path, d.sha256, d.criado_em,
  k.chave_acesso,
  v.emitida_em, v.cod_municipio, v.base_calculo, v.aliquota, v.valor_iss, v.iss_retido,
  v.ret_inss, v.ret_irrf, v.ret_csll, v.ret_pis, v.ret_cofins, v.total_retido, v.valor_liquido,
  (v.documento_id is not null and v.erro is null) as lida,
  public.fn_situacao_nfse(k.chave_acesso) as situacao
from public.documento d
left join public.nfse_valores v on v.documento_id = d.id
cross join lateral (
  select coalesce(v.chave_acesso, case when d.nome_original ~ '^[0-9]{50}\.xml$' then left(d.nome_original, 50) end)::varchar(50) as chave_acesso
) k
where d.tipo = 'xml_origem';
grant select on public.nfse_importada to authenticated;
comment on view public.nfse_importada is 'NFS-e importadas (ADN ou XML) com situação (autorizada, cancelada, substituida) e tributos lidos do XML.';

-- Documentos XML de NFS-e ainda sem valores lidos (o worker do ADN lê aos poucos). Só o servidor usa.
create or replace function public.fn_documentos_sem_valores(p_empresa uuid, p_limite int default 200)
returns table (id uuid, empresa_id uuid, storage_path text)
language sql stable security definer set search_path = public as $$
  select d.id, d.empresa_id, d.storage_path from public.documento d
  where d.empresa_id = p_empresa and d.tipo in ('xml_origem', 'xml_autorizado')
    and not exists (select 1 from public.nfse_valores v where v.documento_id = d.id)
  order by d.criado_em
  limit greatest(1, least(p_limite, 1000))
$$;
revoke all on function public.fn_documentos_sem_valores(uuid, int) from public, anon, authenticated;
grant execute on function public.fn_documentos_sem_valores(uuid, int) to service_role;
