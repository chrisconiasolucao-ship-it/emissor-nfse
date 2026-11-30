-- 0027 — emitir com o certificado do responsável (e-CPF) ou de um procurador.
-- A NFS-e Nacional aceita que a DPS seja assinada e enviada com o certificado de quem representa a empresa:
--   * responsável legal / sócio (e-CPF ou e-CNPJ dele), ou
--   * procurador com procuração eletrônica (ex.: o escritório contábil, um certificado para várias empresas).
-- Antes, cada empresa guardava só o próprio e-CNPJ. Agora:
--   * certificado (por empresa) ganha "tipo" (empresa ou responsavel) e cpf_titular (e-CPF);
--   * certificado_conta guarda os certificados de procurador da conta (um para várias empresas);
--   * empresa.certificado_uso escolhe qual vale: o próprio (padrão, como antes) ou o do procurador.
-- Arquivo e senha continuam cifrados (AES-256-GCM, chave fora do banco) e a tela não lê essas colunas.
-- Nada muda para as empresas já cadastradas: todas ficam com "proprio". Pode rodar mais de uma vez.

-- 1. certificado da empresa: pode ser o e-CNPJ dela ou o certificado do responsável legal
alter table public.certificado add column if not exists tipo text not null default 'empresa';
alter table public.certificado add column if not exists cpf_titular char(11);
alter table public.certificado drop constraint if exists certificado_tipo_valido;
alter table public.certificado add constraint certificado_tipo_valido check (tipo in ('empresa', 'responsavel'));
alter table public.certificado drop constraint if exists certificado_cpf_valido;
alter table public.certificado add constraint certificado_cpf_valido check (cpf_titular is null or cpf_titular ~ '^\d{11}$');
grant select (tipo, cpf_titular) on public.certificado to authenticated;

-- 2. certificados de procurador, da conta (escritório)
create table if not exists public.certificado_conta (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.conta (id),
  apelido text,
  storage_path text not null,
  pfx_cripto jsonb not null,
  senha_cripto jsonb not null,
  sha256 char(64) not null,
  titular text not null,
  cnpj_titular char(14) check (cnpj_titular is null or cnpj_titular ~ '^\d{14}$'),
  cpf_titular char(11) check (cpf_titular is null or cpf_titular ~ '^\d{11}$'),
  valido_de timestamptz not null,
  valido_ate timestamptz not null,
  ativo boolean not null default true,
  enviado_por uuid not null,
  enviado_em timestamptz not null default now(),
  alerta_30_em timestamptz,
  alerta_15_em timestamptz
);
create index if not exists certificado_conta_conta on public.certificado_conta (conta_id) where ativo;

alter table public.certificado_conta enable row level security;
-- tela: só metadados, só da própria conta (escritório). Gravação só pelo servidor.
revoke all on public.certificado_conta from anon, authenticated;
grant select (id, conta_id, apelido, titular, cnpj_titular, cpf_titular, valido_de, valido_ate, ativo, enviado_por, enviado_em)
  on public.certificado_conta to authenticated;
drop policy if exists certificado_conta_ler on public.certificado_conta;
create policy certificado_conta_ler on public.certificado_conta for select to authenticated
  using (conta_id = app.conta_do_usuario() and app.e_escritorio());

drop trigger if exists auditar on public.certificado_conta;
create trigger auditar after insert or update or delete on public.certificado_conta
  for each row execute function app.trg_auditar_mudanca();

-- 3. qual certificado a empresa usa para emitir, cancelar e buscar no ADN
alter table public.empresa add column if not exists certificado_uso text not null default 'proprio';
alter table public.empresa drop constraint if exists empresa_certificado_uso_valido;
alter table public.empresa add constraint empresa_certificado_uso_valido check (certificado_uso in ('proprio', 'procurador'));
alter table public.empresa add column if not exists certificado_conta_id uuid references public.certificado_conta (id);
alter table public.empresa drop constraint if exists empresa_procurador_escolhido;
alter table public.empresa add constraint empresa_procurador_escolhido
  check (certificado_uso = 'proprio' or certificado_conta_id is not null);

-- o procurador escolhido tem de ser da mesma conta da empresa
create or replace function app.trg_empresa_procurador_mesma_conta() returns trigger language plpgsql
security definer set search_path = public as $$
begin
  if new.certificado_conta_id is not null and not exists (
    select 1 from public.certificado_conta c where c.id = new.certificado_conta_id and c.conta_id = new.conta_id
  ) then
    raise exception 'o certificado do procurador é de outra conta' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists empresa_procurador_mesma_conta on public.empresa;
create trigger empresa_procurador_mesma_conta before insert or update of certificado_conta_id, conta_id on public.empresa
  for each row execute function app.trg_empresa_procurador_mesma_conta();
