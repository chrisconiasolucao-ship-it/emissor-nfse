-- 0048 — TEU DAS: credencial da Receita da própria empresa (para quem não deu procuração ao escritório).
-- A do escritório (receita_credencial, SQL 0040) continua valendo para todas as empresas com procuração.
-- Uma por CNPJ básico dentro da conta: matriz e filiais declaram juntas, pela matriz.
-- O Client Secret é cifrado pelo servidor, como o do escritório. Pode rodar de novo sem estragar.

create table if not exists public.receita_credencial_empresa (
  conta_id uuid not null references public.conta (id),
  cnpj_base text not null check (cnpj_base ~ '^[0-9]{8}$'),
  empresa_id uuid not null references public.empresa (id) on delete cascade,
  documento_autor text not null check (documento_autor ~ '^[0-9]{14}$' and left(documento_autor, 8) = cnpj_base),
  client_id text not null check (length(trim(client_id)) between 4 and 200),
  client_secret_cripto jsonb not null,
  valido_ate date,
  ultimo_teste_em timestamptz,
  ultimo_teste_ok boolean,
  atualizado_por uuid not null,
  atualizado_em timestamptz not null default now(),
  primary key (conta_id, cnpj_base)
);
create index if not exists receita_credencial_empresa_empresa on public.receita_credencial_empresa (empresa_id);
comment on table public.receita_credencial_empresa is 'Credencial da API da Receita (Receita Integra) da própria empresa; segredo cifrado (AES-256-GCM, CERT_MASTER_KEY).';
-- ninguém lê pela API pública: a tela lê pelo servidor, sem devolver o segredo
alter table public.receita_credencial_empresa enable row level security;
revoke all on public.receita_credencial_empresa from anon, authenticated;
