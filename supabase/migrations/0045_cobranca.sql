-- 0045 — cobrança da mensalidade pelo Asaas (23/12/2026).
-- Quem paga é decidido pelo dono do produto, empresa por empresa:
--   * sem linha em cobranca_empresa = sem cobrança: nada muda para ela, nunca trava por pagamento;
--   * cobranca.tipo 'empresa'    = a própria empresa paga (dentro de um escritório ou contratando direto);
--   * cobranca.tipo 'escritorio' = o escritório paga uma mensalidade só pelas empresas marcadas.
-- Atraso maior que a tolerância trava a emissão SÓ das empresas daquela cobrança, e só se ela estiver marcada para
-- travar. Consultar, baixar e cancelar continuam. Ao rodar este SQL ninguém passa a ser cobrado. Pode rodar de novo.

create table if not exists public.cobranca_faixa (
  ate_empresas integer primary key check (ate_empresas between 1 and 100000),
  valor numeric(10, 2) not null check (valor > 0),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.cobranca (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.conta (id),
  tipo text not null check (tipo in ('empresa', 'escritorio')),
  -- criando: falta terminar no Asaas (dá para tentar de novo sem duplicar); cancelada: não cobra mais
  situacao text not null default 'criando' check (situacao in ('criando', 'ativa', 'cancelada')),
  pagador_nome text not null,
  pagador_documento text not null check (pagador_documento ~ '^(\d{11}|\d{14})$'),
  pagador_email text not null,
  pagador_telefone text,
  valor numeric(10, 2) not null check (valor > 0),
  primeiro_vencimento date not null,
  trava_atraso boolean not null default true,
  tolerancia_dias integer not null default 10 check (tolerancia_dias between 0 and 90),
  -- prazo combinado: até esta data não trava, mesmo atrasada
  prazo_ate date,
  asaas_cliente_id text,
  asaas_assinatura_id text unique,
  conferida_em timestamptz,
  cancelada_em timestamptz,
  criado_por uuid,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists cobranca_conta on public.cobranca (conta_id);
-- o escritório tem no máximo uma mensalidade própria valendo
create unique index if not exists cobranca_um_escritorio on public.cobranca (conta_id) where tipo = 'escritorio' and situacao <> 'cancelada';
drop trigger if exists cobranca_atualizado on public.cobranca;
create trigger cobranca_atualizado before update on public.cobranca
  for each row execute function app.tocar_atualizado_em();

-- Empresas que cada cobrança paga. Chave na empresa: nunca duas cobranças para a mesma empresa.
create table if not exists public.cobranca_empresa (
  empresa_id uuid primary key references public.empresa (id),
  cobranca_id uuid not null references public.cobranca (id) on delete cascade,
  criado_em timestamptz not null default now()
);
create index if not exists cobranca_empresa_cobranca on public.cobranca_empresa (cobranca_id);

-- Cópia das cobranças mensais que estão no Asaas (o Asaas é quem manda).
create table if not exists public.cobranca_fatura (
  asaas_id text primary key,
  cobranca_id uuid not null references public.cobranca (id) on delete cascade,
  situacao text not null,
  valor numeric(10, 2) not null,
  vencimento date not null,
  pago_em date,
  link text,
  atualizado_em timestamptz not null default now()
);
create index if not exists cobranca_fatura_cobranca on public.cobranca_fatura (cobranca_id, vencimento);

-- Só o servidor lê e grava (as telas mostram a cada um só o que é dele).
alter table public.cobranca_faixa enable row level security;
alter table public.cobranca enable row level security;
alter table public.cobranca_empresa enable row level security;
alter table public.cobranca_fatura enable row level security;
revoke all on public.cobranca_faixa, public.cobranca, public.cobranca_empresa, public.cobranca_fatura from anon, authenticated;
grant all on public.cobranca_faixa, public.cobranca, public.cobranca_empresa, public.cobranca_fatura to service_role;

-- A empresa está travada por mensalidade atrasada? Mesma regra de src/lib/cobranca/regras.ts (travada).
create or replace function app.empresa_travada_por_atraso(p_empresa_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from public.cobranca_empresa ce
      join public.cobranca c on c.id = ce.cobranca_id
      join public.cobranca_fatura f on f.cobranca_id = c.id
     where ce.empresa_id = p_empresa_id
       and c.situacao = 'ativa' and c.trava_atraso
       and (c.prazo_ate is null or c.prazo_ate < (now() at time zone 'America/Sao_Paulo')::date)
       and f.situacao in ('OVERDUE', 'DUNNING_REQUESTED')
       and f.vencimento + c.tolerancia_dias < (now() at time zone 'America/Sao_Paulo')::date)
$$;
revoke all on function app.empresa_travada_por_atraso(uuid) from public, anon;
grant execute on function app.empresa_travada_por_atraso(uuid) to authenticated, service_role;

create or replace function app.trg_nota_mensalidade() returns trigger language plpgsql as $$
begin
  if new.situacao = 'na_fila' and (tg_op = 'INSERT' or old.situacao in ('rascunho', 'rejeitada'))
     and app.empresa_travada_por_atraso(new.empresa_id) then
    raise exception 'A mensalidade do Teu Emissor desta empresa está em atraso e a emissão está parada. Assim que o pagamento cair, a emissão volta sozinha.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists nota_mensalidade on public.nota;
create trigger nota_mensalidade before insert or update of situacao on public.nota
  for each row execute function app.trg_nota_mensalidade();

notify pgrst, 'reload schema';
