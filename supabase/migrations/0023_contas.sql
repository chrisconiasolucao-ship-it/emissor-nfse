-- 0023 — contas (assinantes): cada escritório ou empresário vê só as próprias empresas.
-- Até aqui o sistema era de um escritório só: qualquer papel de escritório via todas as empresas.
-- Agora empresa e usuário pertencem a uma conta; o escritório vê as empresas da sua conta.
-- Acima das contas fica o dono do produto (tabela dono_produto), que gerencia contas pelo servidor.
-- Tudo o que já existe vai para a 1ª conta (CHRISCON). Rodar uma vez; pode rodar de novo sem estragar.

do $$ begin
  create type public.tipo_conta as enum ('escritorio', 'empresario');
exception when duplicate_object then null; end $$;
do $$ begin
  -- teste: cortesia do grupo fechado (emite até cortesia_ate); ativa: paga ou liberada;
  -- suspensa: entra, vê e baixa, mas não emite; encerrada: não entra.
  create type public.situacao_conta as enum ('teste', 'ativa', 'suspensa', 'encerrada');
exception when duplicate_object then null; end $$;

create table if not exists public.conta (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo public.tipo_conta not null default 'escritorio',
  documento text check (documento is null or documento ~ '^(\d{11}|\d{14})$'),
  email text,
  telefone text,
  situacao public.situacao_conta not null default 'teste',
  cortesia_ate date,
  motivo_situacao text,
  observacao text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
drop trigger if exists conta_atualizado on public.conta;
create trigger conta_atualizado before update on public.conta
  for each row execute function app.tocar_atualizado_em();

create table if not exists public.dono_produto (
  usuario_id uuid primary key references auth.users (id) on delete cascade,
  criado_em timestamptz not null default now()
);

-- 1ª conta: a CHRISCON, dona de tudo o que já existe.
insert into public.conta (id, nome, tipo, situacao)
values ('00000000-0000-4000-8000-000000000001', 'CHRISCON', 'escritorio', 'ativa')
on conflict (id) do nothing;

alter table public.empresa add column if not exists conta_id uuid references public.conta (id);
update public.empresa set conta_id = '00000000-0000-4000-8000-000000000001' where conta_id is null;

alter table public.perfil_usuario add column if not exists conta_id uuid references public.conta (id);
update public.perfil_usuario p set conta_id = coalesce(
  (select e.conta_id from public.empresa e where e.id = p.empresa_id), '00000000-0000-4000-8000-000000000001')
 where p.conta_id is null;
alter table public.perfil_usuario alter column conta_id set not null;
create index if not exists perfil_usuario_conta on public.perfil_usuario (conta_id);
create index if not exists empresa_conta on public.empresa (conta_id);

-- O dono do produto é quem hoje administra o escritório (José). Depois, só por este SQL.
insert into public.dono_produto (usuario_id)
select usuario_id from public.perfil_usuario where papel = 'escritorio_admin' and ativo
on conflict do nothing;

-- Funções de alcance ---------------------------------------------------------------------------

create or replace function app.conta_do_usuario() returns uuid
language sql stable security definer set search_path = public as $$
  select conta_id from public.perfil_usuario where usuario_id = auth.uid() and ativo
$$;

create or replace function app.e_dono() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.dono_produto where usuario_id = auth.uid())
$$;

-- Empresa nova criada pela tela fica na conta de quem criou.
alter table public.empresa alter column conta_id set default app.conta_do_usuario();
alter table public.empresa alter column conta_id set not null;

-- Usuário de cliente fica sempre na conta da empresa dele.
create or replace function app.trg_perfil_conta() returns trigger language plpgsql
security definer set search_path = public as $$
begin
  if new.empresa_id is not null then
    new.conta_id := (select conta_id from public.empresa where id = new.empresa_id);
  end if;
  if new.conta_id is null then
    raise exception 'usuário sem conta' using errcode = '23502';
  end if;
  return new;
end $$;
drop trigger if exists perfil_conta on public.perfil_usuario;
create trigger perfil_conta before insert or update of empresa_id, conta_id on public.perfil_usuario
  for each row execute function app.trg_perfil_conta();

-- Empresa não muda de conta pela tela.
create or replace function app.trg_empresa_conta_fixa() returns trigger language plpgsql as $$
begin
  if auth.role() = 'authenticated' and new.conta_id is distinct from old.conta_id then
    raise exception 'a empresa não muda de conta' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists empresa_conta_fixa on public.empresa;
create trigger empresa_conta_fixa before update on public.empresa
  for each row execute function app.trg_empresa_conta_fixa();

-- Mesmos nomes de antes, agora presos à conta: todas as policies que usam pode_ver/pode_administrar
-- passam a separar as contas sem precisar mudar.
create or replace function app.pode_ver(p_empresa_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_empresa_id is not null and exists (
    select 1 from public.perfil_usuario p join public.empresa e on e.id = p_empresa_id
     where p.usuario_id = auth.uid() and p.ativo
       and ((p.papel in ('escritorio_admin', 'escritorio_operador') and e.conta_id = p.conta_id)
            or p.empresa_id = p_empresa_id))
$$;

create or replace function app.pode_administrar(p_empresa_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_empresa_id is not null and exists (
    select 1 from public.perfil_usuario p join public.empresa e on e.id = p_empresa_id
     where p.usuario_id = auth.uid() and p.ativo
       and ((p.papel in ('escritorio_admin', 'escritorio_operador') and e.conta_id = p.conta_id)
            or (p.papel = 'cliente_admin' and p.empresa_id = p_empresa_id)))
$$;

create or replace function app.usuario_pode_administrar(p_usuario uuid, p_empresa_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.perfil_usuario p join public.empresa e on e.id = p_empresa_id
     where p.usuario_id = p_usuario and p.ativo
       and ((p.papel in ('escritorio_admin', 'escritorio_operador') and e.conta_id = p.conta_id)
            or (p.papel = 'cliente_admin' and p.empresa_id = p_empresa_id)))
$$;

create or replace function app.usuario_pode_ver(p_usuario uuid, p_empresa_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.perfil_usuario p join public.empresa e on e.id = p_empresa_id
     where p.usuario_id = p_usuario and p.ativo
       and ((p.papel in ('escritorio_admin', 'escritorio_operador') and e.conta_id = p.conta_id)
            or p.empresa_id = p_empresa_id))
$$;

-- A conta pode emitir? teste dentro da cortesia, ou ativa.
create or replace function app.conta_pode_emitir(p_empresa_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select c.situacao = 'ativa' or (c.situacao = 'teste' and (c.cortesia_ate is null or c.cortesia_ate >= (now() at time zone 'America/Sao_Paulo')::date))
      from public.empresa e join public.conta c on c.id = e.conta_id where e.id = p_empresa_id), false)
$$;

revoke all on function app.usuario_pode_administrar(uuid, uuid), app.usuario_pode_ver(uuid, uuid) from public, anon, authenticated;
grant execute on function app.conta_do_usuario(), app.e_dono(), app.conta_pode_emitir(uuid),
  app.pode_ver(uuid), app.pode_administrar(uuid) to authenticated;

-- Conta suspensa, encerrada ou com cortesia vencida não manda nota nova para a fila.
-- Vale para a tela e para o servidor; reenvio de nota que já estava na fila segue normal.
create or replace function app.trg_nota_conta_emite() returns trigger language plpgsql as $$
begin
  if new.situacao = 'na_fila' and (tg_op = 'INSERT' or old.situacao in ('rascunho', 'rejeitada'))
     and not app.conta_pode_emitir(new.empresa_id) then
    raise exception 'A conta desta empresa não está liberada para emitir. Fale com o suporte do emissor.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists nota_conta_emite on public.nota;
create trigger nota_conta_emite before insert or update of situacao on public.nota
  for each row execute function app.trg_nota_conta_emite();

-- Policies que olhavam só "é escritório" -------------------------------------------------------

drop policy if exists empresa_criar on public.empresa;
create policy empresa_criar on public.empresa for insert to authenticated
  with check (app.e_escritorio() and conta_id = app.conta_do_usuario());

drop policy if exists perfil_ler on public.perfil_usuario;
create policy perfil_ler on public.perfil_usuario for select to authenticated
  using (usuario_id = auth.uid()
         or (app.e_escritorio() and conta_id = app.conta_do_usuario())
         or (empresa_id is not null and app.pode_administrar(empresa_id)));

-- Municípios são de todos; só o dono do produto importa a situação.
drop policy if exists municipio_criar on public.municipio_situacao;
drop policy if exists municipio_alterar on public.municipio_situacao;
drop policy if exists municipio_excluir on public.municipio_situacao;
create policy municipio_criar on public.municipio_situacao for insert to authenticated with check (app.e_dono());
create policy municipio_alterar on public.municipio_situacao for update to authenticated
  using (app.e_dono()) with check (app.e_dono());
create policy municipio_excluir on public.municipio_situacao for delete to authenticated using (app.e_dono());

-- Trilha, log de segurança e avisos: da própria conta; o que não tem empresa, só o dono.
drop policy if exists auditoria_ler on public.auditoria;
create policy auditoria_ler on public.auditoria for select to authenticated
  using (app.e_dono() or (empresa_id is not null and app.pode_ver(empresa_id)));

drop policy if exists log_ler on public.log_seguranca;
create policy log_ler on public.log_seguranca for select to authenticated
  using (app.e_dono() or (empresa_id is not null and app.e_escritorio() and app.pode_ver(empresa_id)));

drop policy if exists ancora_ler on public.ancora_auditoria;
create policy ancora_ler on public.ancora_auditoria for select to authenticated using (app.e_dono());

drop policy if exists aviso_ler on public.aviso;
drop policy if exists aviso_marcar on public.aviso;
create policy aviso_ler on public.aviso for select to authenticated
  using (app.e_escritorio() and ((empresa_id is null and app.e_dono()) or (empresa_id is not null and app.pode_ver(empresa_id))));
create policy aviso_marcar on public.aviso for update to authenticated
  using (app.e_escritorio() and ((empresa_id is null and app.e_dono()) or (empresa_id is not null and app.pode_ver(empresa_id))))
  with check (app.e_escritorio() and ((empresa_id is null and app.e_dono()) or (empresa_id is not null and app.pode_ver(empresa_id))));

-- conta: cada um lê a própria; o dono lê todas. Escrita só pelo servidor.
alter table public.conta enable row level security;
alter table public.dono_produto enable row level security;
revoke all on public.conta, public.dono_produto from anon, authenticated;
grant select on public.conta to authenticated;
drop policy if exists conta_ler on public.conta;
create policy conta_ler on public.conta for select to authenticated
  using (id = app.conta_do_usuario() or app.e_dono());
