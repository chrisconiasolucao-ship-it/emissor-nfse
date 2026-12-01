-- 0031 — TEU DAS, parte 1: histórico de receitas e folha para o RBT12 e o fator R.
-- (0030 fica com o TEU RAD.) Um mês por linha; vem digitado, do extrato do PGDAS-D ou das notas emitidas.
-- O anexo de cada nota sai do cAtvSN do serviço ou da empresa (0019), então não há coluna nova de anexo.
-- Pode rodar de novo sem estragar.

alter table public.empresa add column if not exists das_inicio_atividade date;
comment on column public.empresa.das_inicio_atividade is 'Início de atividade, para o RBT12 proporcional dos primeiros 12 meses (LC 123, art. 18, §§ 1º e 2º).';

create table if not exists public.das_historico (
  empresa_id uuid not null references public.empresa (id) on delete cascade,
  competencia date not null check (competencia = date_trunc('month', competencia)::date),
  receita numeric(18, 2) not null default 0 check (receita >= 0),
  -- salários, pró-labore e encargos do mês (fator R); nulo = não informado
  folha numeric(18, 2) check (folha is null or folha >= 0),
  origem text not null default 'manual' check (origem in ('manual', 'pgdas', 'notas')),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references auth.users (id),
  primary key (empresa_id, competencia)
);

-- Leitura: quem vê a empresa e tem o TEU DAS ligado nela. Escrita só pelo servidor (que confere o escritório).
alter table public.das_historico enable row level security;
revoke all on public.das_historico from anon, authenticated;
grant select on public.das_historico to authenticated;
drop policy if exists das_historico_ler on public.das_historico;
create policy das_historico_ler on public.das_historico for select to authenticated
  using (app.pode_ver(empresa_id) and app.modulo_liberado(empresa_id, 'das'));
