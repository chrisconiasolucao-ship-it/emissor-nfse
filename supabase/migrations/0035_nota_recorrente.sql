-- 0035 — notas recorrentes agendadas (pedido do José, 04/12/2026).
-- Cada recorrência é um "molde" de nota de um tomador: valor fixo, serviço, dia e hora do mês (horário de
-- Brasília). O worker de emissão (pg_cron a cada minuto) cria a nota da competência do mês quando chega a hora
-- e a manda para a fila normal (mesma numeração de DPS, certificado e conferências). Depois de autorizada, a
-- nota pode ir por e-mail ao tomador. Escrita só pelo servidor (service role), depois de conferir quem pede.

alter type public.origem_nota add value if not exists 'recorrente';

create table if not exists public.nota_recorrente (
  empresa_id uuid not null references public.empresa (id),
  id uuid not null default gen_random_uuid(),
  tomador_id uuid not null,
  servico_id uuid,
  codigo_tributacao_nacional char(6) not null,
  codigo_nbs varchar(9),
  descricao text not null check (length(trim(descricao)) > 0),
  cod_municipio_prestacao char(7) not null,
  valor_servico numeric(18, 2) not null check (valor_servico > 0),
  iss_retido boolean not null default false,
  aliquota_iss numeric(7, 4),
  pct_ret_inss numeric(5, 2) check (pct_ret_inss is null or (pct_ret_inss > 0 and pct_ret_inss < 100)),
  pct_ret_irrf numeric(5, 2) check (pct_ret_irrf is null or (pct_ret_irrf > 0 and pct_ret_irrf < 100)),
  pct_ret_csll numeric(5, 2) check (pct_ret_csll is null or (pct_ret_csll > 0 and pct_ret_csll < 100)),
  pct_ret_pis numeric(5, 2) check (pct_ret_pis is null or (pct_ret_pis > 0 and pct_ret_pis < 100)),
  pct_ret_cofins numeric(5, 2) check (pct_ret_cofins is null or (pct_ret_cofins > 0 and pct_ret_cofins < 100)),
  -- agenda: dia do mês (31 = último dia nos meses mais curtos) e hora em Brasília
  dia smallint not null check (dia between 1 and 31),
  hora time not null,
  inicio date not null check (inicio = date_trunc('month', inicio)::date),
  fim date check (fim is null or (fim = date_trunc('month', fim)::date and fim >= inicio)),
  ativa boolean not null default true,
  enviar_email boolean not null default true,
  -- próxima execução (null = encerrada ou pausada) e o que aconteceu na última
  proxima_em timestamptz,
  ultima_competencia date,
  ultima_nota_id uuid,
  ultimo_erro text,
  ultimo_erro_em timestamptz,
  criado_por uuid,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  primary key (empresa_id, id),
  foreign key (empresa_id, tomador_id) references public.tomador (empresa_id, id),
  foreign key (empresa_id, servico_id) references public.servico (empresa_id, id) on delete set null (servico_id),
  check (not iss_retido or aliquota_iss is not null)
);
create index if not exists nota_recorrente_proxima on public.nota_recorrente (proxima_em) where ativa and proxima_em is not null;

drop trigger if exists nota_recorrente_atualizado on public.nota_recorrente;
create trigger nota_recorrente_atualizado before update on public.nota_recorrente
  for each row execute function app.tocar_atualizado_em();
drop trigger if exists auditar on public.nota_recorrente;
create trigger auditar after insert or update or delete on public.nota_recorrente
  for each row execute function app.trg_auditar_mudanca();

alter table public.nota_recorrente enable row level security;
revoke all on public.nota_recorrente from anon, authenticated;
grant select on public.nota_recorrente to authenticated;
drop policy if exists recorrente_ler on public.nota_recorrente;
create policy recorrente_ler on public.nota_recorrente for select to authenticated using (app.pode_ver(empresa_id));

-- A nota sabe de qual recorrência veio; uma nota só por recorrência e competência (nunca duplica).
alter table public.nota add column if not exists recorrencia_id uuid;
do $$ begin
  alter table public.nota add constraint nota_recorrencia_fk
    foreign key (empresa_id, recorrencia_id) references public.nota_recorrente (empresa_id, id);
exception when duplicate_object then null; end $$;
create unique index if not exists nota_recorrencia_unica on public.nota (empresa_id, recorrencia_id, competencia)
  where recorrencia_id is not null;

-- Aviso ao escritório quando a nota agendada não pôde ser criada, foi rejeitada ou o e-mail falhou.
alter table public.aviso drop constraint if exists aviso_tipo_check;
alter table public.aviso add constraint aviso_tipo_check check (tipo in (
  'emissao_cliente', 'cancelamento', 'substituicao', 'certificado_vencendo', 'certificado_invalido',
  'empresa_pausada', 'municipios_desatualizados', 'falha_copia', 'auditoria_quebrada', 'recorrente'));

comment on table public.nota_recorrente is 'Notas recorrentes agendadas: molde da nota mensal de um tomador, com dia e hora da emissão automática.';
