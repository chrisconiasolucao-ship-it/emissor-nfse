-- 0024 — pedido de acesso: a pessoa se cadastra sozinha na página pública /cadastro e espera a liberação
-- do dono do produto. O pedido NÃO cria usuário no Supabase Auth (o cadastro aberto continua desligado);
-- só na aprovação nasce a conta, o usuário e o link para criar a senha.

create table if not exists public.pedido_acesso (
  id uuid primary key default gen_random_uuid(),
  tipo public.tipo_conta not null,
  nome_conta text not null,
  documento text check (documento is null or documento ~ '^(\d{11}|\d{14})$'),
  responsavel text not null,
  email text not null,
  telefone text,
  mensagem text,
  situacao text not null default 'pendente' check (situacao in ('pendente', 'aprovado', 'recusado')),
  conta_id uuid references public.conta (id),
  ip inet,
  criado_em timestamptz not null default now(),
  decidido_em timestamptz,
  decidido_por uuid
);
create index if not exists pedido_acesso_pendente on public.pedido_acesso (criado_em desc) where situacao = 'pendente';
create unique index if not exists pedido_acesso_email_pendente on public.pedido_acesso (lower(email)) where situacao = 'pendente';
create index if not exists pedido_acesso_ip on public.pedido_acesso (ip, criado_em desc);

-- Só o servidor (service role) grava e lê; a tela pública não toca na tabela.
alter table public.pedido_acesso enable row level security;
revoke all on public.pedido_acesso from anon, authenticated;
