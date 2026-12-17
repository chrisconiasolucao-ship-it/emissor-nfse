-- 0040 — TEU DAS pela API do PGDAS-D 2027 (Receita Integra, no ar em 01/02/2027 para o PA de janeiro/2027).
-- 1) receita_credencial: Client ID e Client Secret do escritório (um por conta), o segredo cifrado pelo servidor.
-- 2) das_declaracao: cada conferência, transmissão, guia e consulta feita na Receita, com o que foi mandado e o que voltou.
-- 3) bucket "das": PDFs da declaração, do recibo, da MAED e do DAS (só o servidor lê e grava).
-- Pode rodar de novo sem estragar.

-- 1. credencial do escritório
create table if not exists public.receita_credencial (
  conta_id uuid primary key references public.conta (id),
  documento_autor text not null check (documento_autor ~ '^([0-9]{11}|[0-9]{14})$'),
  client_id text not null check (length(trim(client_id)) between 4 and 200),
  client_secret_cripto jsonb not null,
  valido_ate date,
  ultimo_teste_em timestamptz,
  ultimo_teste_ok boolean,
  atualizado_por uuid not null,
  atualizado_em timestamptz not null default now()
);
comment on table public.receita_credencial is 'Credencial da API da Receita (Receita Integra) do escritório; segredo cifrado (AES-256-GCM, CERT_MASTER_KEY).';
-- ninguém lê pela API pública: a tela lê pelo servidor, sem devolver o segredo
alter table public.receita_credencial enable row level security;
revoke all on public.receita_credencial from anon, authenticated;

-- 2. histórico das chamadas ao PGDAS-D
create table if not exists public.das_declaracao (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresa (id) on delete cascade,
  competencia date not null check (competencia = date_trunc('month', competencia)::date),
  operacao text not null check (operacao in ('conferencia', 'transmissao', 'guia', 'consulta')),
  situacao text not null check (situacao in ('ok', 'erro')),
  cnpj_contribuinte text not null,
  tipo_declaracao smallint check (tipo_declaracao in (1, 2)),
  numero_declaracao text,
  transmitida_em timestamptz,
  enviado jsonb,
  valores_receita jsonb,
  valores_nossos jsonb,
  mensagens jsonb,
  arquivos jsonb not null default '{}'::jsonb,
  guia jsonb,
  erro text,
  criado_por uuid references auth.users (id),
  criado_em timestamptz not null default now()
);
create index if not exists das_declaracao_empresa_mes on public.das_declaracao (empresa_id, competencia, criado_em desc);
comment on table public.das_declaracao is 'TEU DAS: conferências, transmissões, guias e consultas feitas na API do PGDAS-D 2027.';

alter table public.das_declaracao enable row level security;
revoke all on public.das_declaracao from anon, authenticated;
grant select on public.das_declaracao to authenticated;
drop policy if exists das_declaracao_ler on public.das_declaracao;
create policy das_declaracao_ler on public.das_declaracao for select to authenticated
  using (app.pode_ver(empresa_id) and app.modulo_liberado(empresa_id, 'das'));

-- 3. PDFs: bucket privado, sem política para anon/authenticated (download passa pelo servidor)
insert into storage.buckets (id, name, public, file_size_limit)
values ('das', 'das', false, 10485760)
on conflict (id) do nothing;
