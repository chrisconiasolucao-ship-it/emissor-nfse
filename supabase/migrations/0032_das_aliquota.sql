-- 0032 — TEU DAS: alíquota efetiva do Simples para as notas de um mês (pTotTribSN), calculada na apuração de dois
-- meses antes (apurando novembro, RBT12 de dezembro a novembro, alíquota das notas de janeiro).
-- Uma linha por empresa (matriz e cada filial), mês das notas e anexo da atividade (cAtvSN → anexo).
-- Sem linha para o mês, a nota usa a alíquota do cadastro da empresa, como antes. Pode rodar de novo sem estragar.

create table if not exists public.das_aliquota (
  empresa_id uuid not null references public.empresa (id) on delete cascade,
  competencia date not null check (competencia = date_trunc('month', competencia)::date),
  anexo text not null check (anexo in ('I', 'II', 'III', 'IV', 'V', 'V_fator_r')),
  aliquota numeric(7, 4) not null check (aliquota >= 0 and aliquota < 100),
  anexo_aplicado text not null check (anexo_aplicado in ('I', 'II', 'III', 'IV', 'V')),
  rbt12 numeric(18, 2) not null,
  competencia_base date not null,
  origem text not null default 'calculo' check (origem in ('calculo', 'api')),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references auth.users (id),
  primary key (empresa_id, competencia, anexo)
);
comment on table public.das_aliquota is 'Alíquota efetiva do Simples (%) que vai em pTotTribSN nas notas do mês; calculada pelo TEU DAS ou, depois, pela API oficial.';

-- Leitura: quem vê a empresa e tem o TEU DAS ligado nela. Escrita só pelo servidor.
alter table public.das_aliquota enable row level security;
revoke all on public.das_aliquota from anon, authenticated;
grant select on public.das_aliquota to authenticated;
drop policy if exists das_aliquota_ler on public.das_aliquota;
create policy das_aliquota_ler on public.das_aliquota for select to authenticated
  using (app.pode_ver(empresa_id) and app.modulo_liberado(empresa_id, 'das'));
