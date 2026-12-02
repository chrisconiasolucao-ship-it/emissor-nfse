-- 0033 — relatório de faturamento assinado digitalmente (PAdES, certificado ICP-Brasil).
-- O cliente pede o faturamento assinado; o contador aprova numa tela de pedidos (ou deixa a empresa liberada
-- automaticamente) e o PDF sai com duas assinaturas: a da empresa (o certificado que ela já usa para emitir)
-- e a do contador (cadastro do contador no painel do escritório, um para todas as empresas da conta).
-- O PDF assinado fica no bucket privado "documentos" ({empresa_id}/faturamento-assinado/...), baixado só pelo
-- servidor. Nada muda para quem não usar. Pode rodar mais de uma vez.

-- 1. certificados da conta ganham "finalidade": procurador (emitir nota) ou contador (assinar relatórios).
--    Os que já existem continuam como procurador.
alter table public.certificado_conta add column if not exists finalidade text not null default 'procurador';
alter table public.certificado_conta drop constraint if exists certificado_conta_finalidade_valida;
alter table public.certificado_conta add constraint certificado_conta_finalidade_valida check (finalidade in ('procurador', 'contador'));
grant select (finalidade) on public.certificado_conta to authenticated;

-- 2. cadastro do contador do escritório (um por conta, vale para todas as empresas)
create table if not exists public.assinatura_contador (
  conta_id uuid primary key references public.conta (id),
  certificado_conta_id uuid not null references public.certificado_conta (id),
  nome text not null check (length(trim(nome)) between 3 and 120),
  crc text not null check (length(trim(crc)) between 3 and 30),
  atualizado_por uuid not null,
  atualizado_em timestamptz not null default now()
);
alter table public.assinatura_contador enable row level security;
revoke all on public.assinatura_contador from anon, authenticated;
grant select on public.assinatura_contador to authenticated;
drop policy if exists assinatura_contador_ler on public.assinatura_contador;
create policy assinatura_contador_ler on public.assinatura_contador for select to authenticated
  using (conta_id = app.conta_do_usuario() and app.e_escritorio());

-- o certificado escolhido tem de ser da mesma conta
create or replace function app.trg_assinatura_contador_mesma_conta() returns trigger language plpgsql
security definer set search_path = public as $$
begin
  if not exists (select 1 from public.certificado_conta c where c.id = new.certificado_conta_id and c.conta_id = new.conta_id) then
    raise exception 'o certificado do contador é de outra conta' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists assinatura_contador_mesma_conta on public.assinatura_contador;
create trigger assinatura_contador_mesma_conta before insert or update on public.assinatura_contador
  for each row execute function app.trg_assinatura_contador_mesma_conta();

-- 3. empresa liberada: o pedido do cliente já sai assinado, sem passar pelo contador
alter table public.empresa add column if not exists faturamento_assinado_auto boolean not null default false;

-- 4. pedidos de faturamento assinado
create table if not exists public.pedido_assinatura (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.conta (id),
  empresa_id uuid not null references public.empresa (id),
  relatorio text not null default 'faturamento' check (relatorio in ('faturamento')),
  ano int not null check (ano between 2020 and 2100),
  situacao text not null default 'pendente' check (situacao in ('pendente', 'assinado', 'recusado', 'erro')),
  pedido_por uuid not null,
  pedido_por_nome text,
  pedido_em timestamptz not null default now(),
  decidido_por uuid,
  decidido_por_nome text,
  decidido_em timestamptz,
  automatico boolean not null default false,
  motivo text,
  erro text,
  storage_path text,
  sha256 char(64),
  total text,
  assinaturas jsonb
);
-- período por competência (AAAA-MM), ex.: 2025-11 a 2026-11; "ano" fica como o ano da competência final
alter table public.pedido_assinatura add column if not exists competencia_de text;
alter table public.pedido_assinatura add column if not exists competencia_ate text;
update public.pedido_assinatura set competencia_de = ano || '-01', competencia_ate = ano || '-12' where competencia_de is null;
alter table public.pedido_assinatura alter column competencia_de set not null;
alter table public.pedido_assinatura alter column competencia_ate set not null;
alter table public.pedido_assinatura drop constraint if exists pedido_assinatura_periodo_valido;
alter table public.pedido_assinatura add constraint pedido_assinatura_periodo_valido
  check (competencia_de ~ '^\d{4}-(0[1-9]|1[0-2])$' and competencia_ate ~ '^\d{4}-(0[1-9]|1[0-2])$' and competencia_de <= competencia_ate);

create index if not exists pedido_assinatura_conta on public.pedido_assinatura (conta_id, situacao, pedido_em desc);
create index if not exists pedido_assinatura_empresa on public.pedido_assinatura (empresa_id, pedido_em desc);
-- um pedido aberto por empresa e ano (o cliente não enche a fila apertando de novo)
drop index if exists public.pedido_assinatura_um_pendente;
create unique index if not exists pedido_assinatura_um_pendente_periodo on public.pedido_assinatura (empresa_id, competencia_de, competencia_ate) where situacao = 'pendente';

alter table public.pedido_assinatura enable row level security;
revoke all on public.pedido_assinatura from anon, authenticated;
grant select on public.pedido_assinatura to authenticated;
-- escritório vê os da conta; cliente vê os da empresa dele. Gravação só pelo servidor.
drop policy if exists pedido_assinatura_ler on public.pedido_assinatura;
create policy pedido_assinatura_ler on public.pedido_assinatura for select to authenticated
  using (app.pode_ver(empresa_id));

drop trigger if exists auditar on public.pedido_assinatura;
create trigger auditar after insert or update or delete on public.pedido_assinatura
  for each row execute function app.trg_auditar_mudanca();
