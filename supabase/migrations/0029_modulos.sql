-- 0029 — módulos do produto: TEU EMISSOR NFSE, TEU RAD e TEU DAS.
-- Cada conta (assinante) recebe os módulos que o dono do produto liberar, cada um com data de fim opcional.
-- Dentro da conta, RAD e DAS são ligados empresa por empresa (o emissor vale para todas, como hoje).
-- Toda conta que já existe ganha o Emissor, então ninguém perde nada. Pode rodar de novo sem estragar.

do $$ begin
  create type public.modulo as enum ('emissor', 'rad', 'das');
exception when duplicate_object then null; end $$;

-- Módulos da conta. Sem linha = módulo não liberado. ate nulo = sem data de fim.
create table if not exists public.conta_modulo (
  conta_id uuid not null references public.conta (id) on delete cascade,
  modulo public.modulo not null,
  liberado boolean not null default true,
  ate date,
  atualizado_em timestamptz not null default now(),
  primary key (conta_id, modulo)
);

-- Módulos da empresa. Emissor: ligado se não houver linha. RAD e DAS: só com linha ligado = true.
create table if not exists public.empresa_modulo (
  empresa_id uuid not null references public.empresa (id) on delete cascade,
  modulo public.modulo not null,
  ligado boolean not null default true,
  atualizado_em timestamptz not null default now(),
  primary key (empresa_id, modulo)
);

insert into public.conta_modulo (conta_id, modulo)
select id, 'emissor' from public.conta
on conflict do nothing;

-- Conta nova (convite ou pedido aprovado) já nasce com o Emissor.
create or replace function app.trg_conta_modulo_inicial() returns trigger language plpgsql
security definer set search_path = public as $$
begin
  insert into public.conta_modulo (conta_id, modulo) values (new.id, 'emissor') on conflict do nothing;
  return new;
end $$;
drop trigger if exists conta_modulo_inicial on public.conta;
create trigger conta_modulo_inicial after insert on public.conta
  for each row execute function app.trg_conta_modulo_inicial();

-- Funções -------------------------------------------------------------------------------------

-- A conta tem o módulo agora? (conta não encerrada, módulo liberado e dentro da data)
create or replace function app.conta_tem_modulo(p_conta_id uuid, p_modulo public.modulo) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select m.liberado and (m.ate is null or m.ate >= (now() at time zone 'America/Sao_Paulo')::date)
      from public.conta_modulo m join public.conta c on c.id = m.conta_id
     where m.conta_id = p_conta_id and m.modulo = p_modulo and c.situacao <> 'encerrada'), false)
$$;

-- O usuário logado tem o módulo? (usado pelo menu e pela trava das páginas)
create or replace function app.tenho_modulo(p_modulo public.modulo) returns boolean
language sql stable security definer set search_path = public as $$
  select app.conta_tem_modulo(app.conta_do_usuario(), p_modulo)
$$;

-- O módulo vale para esta empresa? Conta com o módulo + empresa com ele ligado.
-- RAD e DAS usam isto nas policies: "and app.modulo_liberado(empresa_id, 'rad')".
create or replace function app.modulo_liberado(p_empresa_id uuid, p_modulo public.modulo) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select app.conta_tem_modulo(e.conta_id, p_modulo)
       and coalesce((select em.ligado from public.empresa_modulo em where em.empresa_id = e.id and em.modulo = p_modulo),
                    p_modulo = 'emissor')
      from public.empresa e where e.id = p_empresa_id), false)
$$;

-- Mesma pergunta pela API (o app chama funções do schema public): usada pela trava das páginas.
create or replace function public.fn_tenho_modulo(p_modulo public.modulo) returns boolean
language sql stable security definer set search_path = public as $$
  select app.tenho_modulo(p_modulo)
$$;
revoke all on function public.fn_tenho_modulo(public.modulo) from public, anon;
grant execute on function public.fn_tenho_modulo(public.modulo) to authenticated;

grant execute on function app.conta_tem_modulo(uuid, public.modulo), app.tenho_modulo(public.modulo),
  app.modulo_liberado(uuid, public.modulo) to authenticated;

-- Nota nova só entra na fila se a conta tiver o Emissor (além da regra da 0023: conta ativa ou em cortesia).
create or replace function app.trg_nota_conta_emite() returns trigger language plpgsql as $$
begin
  if new.situacao = 'na_fila' and (tg_op = 'INSERT' or old.situacao in ('rascunho', 'rejeitada')) then
    if not app.conta_pode_emitir(new.empresa_id) then
      raise exception 'A conta desta empresa não está liberada para emitir. Fale com o suporte do emissor.' using errcode = '42501';
    end if;
    if not app.modulo_liberado(new.empresa_id, 'emissor') then
      raise exception 'O módulo TEU EMISSOR NFSE não está liberado para esta empresa. Fale com o suporte do emissor.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- Leitura: cada conta lê os próprios módulos, o dono lê todos. Escrita só pelo servidor.
alter table public.conta_modulo enable row level security;
alter table public.empresa_modulo enable row level security;
revoke all on public.conta_modulo, public.empresa_modulo from anon, authenticated;
grant select on public.conta_modulo, public.empresa_modulo to authenticated;
drop policy if exists conta_modulo_ler on public.conta_modulo;
create policy conta_modulo_ler on public.conta_modulo for select to authenticated
  using (conta_id = app.conta_do_usuario() or app.e_dono());
drop policy if exists empresa_modulo_ler on public.empresa_modulo;
create policy empresa_modulo_ler on public.empresa_modulo for select to authenticated
  using (app.pode_ver(empresa_id));
