-- 0037 — troca de escritório: só uma conta emite por empresa (CNPJ).
-- Depende da 0036 (mesmo CNPJ em contas diferentes).
--
-- Quando um escritório (B) cadastra uma empresa que já está em outra conta (A):
--   * abre uma "troca" pendente com prazo de 5 dias e avisa o A (Desativar emissão aqui / Contestar);
--   * o A libera ou desativa a empresa: a emissão passa para o B na hora;
--   * venceu o prazo e o B usa o certificado da própria empresa (e-CNPJ ou e-CPF do responsável):
--     a emissão passa para o B sozinha (robô de hora em hora);
--   * venceu o prazo e o B emite com certificado de procurador, ou o A contestou: o dono do produto decide.
-- Quem perde a emissão continua vendo e baixando as notas antigas, mas não emite nem busca no ADN.
-- Nenhum dado passa de uma conta para a outra. Pode rodar mais de uma vez.

-- 1. emissão encerrada (só o servidor muda)
alter table public.empresa add column if not exists emissao_encerrada_em timestamptz;
alter table public.empresa add column if not exists emissao_encerrada_motivo text;

create or replace function app.trg_empresa_emissao_encerrada() returns trigger language plpgsql as $$
begin
  if auth.role() = 'authenticated'
     and (new.emissao_encerrada_em is distinct from old.emissao_encerrada_em
          or new.emissao_encerrada_motivo is distinct from old.emissao_encerrada_motivo) then
    raise exception 'só o sistema encerra ou devolve a emissão de uma empresa' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists empresa_emissao_encerrada on public.empresa;
create trigger empresa_emissao_encerrada before update on public.empresa
  for each row execute function app.trg_empresa_emissao_encerrada();

-- 2. trocas
create table if not exists public.troca_escritorio (
  id uuid primary key default gen_random_uuid(),
  cnpj char(14) not null,
  empresa_origem_id uuid not null references public.empresa (id),
  conta_origem_id uuid not null references public.conta (id),
  empresa_destino_id uuid not null references public.empresa (id),
  conta_destino_id uuid not null references public.conta (id),
  situacao text not null default 'pendente'
    check (situacao in ('pendente', 'contestada', 'aguardando_dono', 'concluida', 'recusada')),
  pedido_em timestamptz not null default now(),
  prazo_em timestamptz not null default now() + interval '5 days',
  contestada_em timestamptz,
  resolvida_em timestamptz,
  resolvida_por uuid,
  como text check (como in ('liberada', 'desativada', 'prazo', 'dono')),
  unique (empresa_origem_id, empresa_destino_id)
);
create index if not exists troca_origem on public.troca_escritorio (empresa_origem_id);
create index if not exists troca_destino on public.troca_escritorio (empresa_destino_id);
create index if not exists troca_aberta on public.troca_escritorio (prazo_em) where situacao = 'pendente';

-- cada lado vê a troca da própria empresa (sem nome do outro escritório); o dono vê todas. Escrita só pelo servidor.
alter table public.troca_escritorio enable row level security;
revoke all on public.troca_escritorio from anon, authenticated;
grant select on public.troca_escritorio to authenticated;
drop policy if exists troca_ler on public.troca_escritorio;
create policy troca_ler on public.troca_escritorio for select to authenticated
  using (app.e_dono() or (app.e_escritorio() and (app.pode_ver(empresa_origem_id) or app.pode_ver(empresa_destino_id))));

-- 3. aviso novo (mantém 'recorrente', da 0035 das notas agendadas; onde a 0035 ainda não rodou, rode ela antes desta)
do $$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.aviso'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%tipo%'
  loop
    execute format('alter table public.aviso drop constraint %I', c);
  end loop;
end $$;
alter table public.aviso add constraint aviso_tipo_check check (tipo in (
  'emissao_cliente', 'cancelamento', 'substituicao', 'certificado_vencendo', 'certificado_invalido',
  'empresa_pausada', 'municipios_desatualizados', 'falha_copia', 'auditoria_quebrada', 'recorrente', 'troca_escritorio'));

-- 4. abrir: chamado pelo servidor depois de cadastrar (ou mudar o CNPJ de) uma empresa
create or replace function public.fn_abrir_troca_escritorio(p_empresa_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare d public.empresa; o public.empresa; t uuid; n integer := 0;
begin
  select * into d from public.empresa where id = p_empresa_id;
  if not found or d.emissao_encerrada_em is not null then
    return 0;
  end if;
  for o in
    select * from public.empresa
     where cnpj = d.cnpj and conta_id <> d.conta_id and emissao_encerrada_em is null
  loop
    insert into public.troca_escritorio (cnpj, empresa_origem_id, conta_origem_id, empresa_destino_id, conta_destino_id)
    values (d.cnpj, o.id, o.conta_id, d.id, d.conta_id)
    on conflict (empresa_origem_id, empresa_destino_id) do nothing
    returning id into t;
    if t is null then
      continue;
    end if;
    n := n + 1;
    if not o.ativa then
      -- o escritório antigo já tinha desativado a empresa: passa na hora
      perform public.fn_concluir_troca_escritorio(t, 'desativada', null);
    else
      perform public.fn_avisar(o.id, 'troca_escritorio', null,
        'Outro escritório do TEU EMISSOR cadastrou ' || o.razao_social || ' e pediu para assumir a emissão. '
        || 'Se vocês não responderem até ' || to_char((now() + interval '5 days') at time zone 'America/Sao_Paulo', 'DD/MM/YYYY')
        || ', a emissão aqui será encerrada. Abra a empresa para liberar ou contestar.', null);
    end if;
    t := null;
  end loop;
  return n;
end $$;

-- 5. concluir: a emissão sai da origem e fica com o destino
create or replace function public.fn_concluir_troca_escritorio(p_troca_id uuid, p_como text, p_quem uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.troca_escritorio; o public.empresa;
begin
  select * into t from public.troca_escritorio where id = p_troca_id and situacao in ('pendente', 'contestada', 'aguardando_dono') for update;
  if not found then
    raise exception 'troca não encontrada ou já resolvida' using errcode = 'P0001';
  end if;
  if p_quem is not null then
    perform set_config('app.quem', p_quem::text, true);
  end if;
  update public.troca_escritorio set situacao = 'concluida', como = p_como, resolvida_em = now(), resolvida_por = p_quem
   where id = t.id;
  update public.empresa
     set emissao_encerrada_em = now(),
         emissao_encerrada_motivo = 'A emissão desta empresa passou para outro escritório em '
           || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || '.'
   where id = t.empresa_origem_id and emissao_encerrada_em is null
   returning * into o;
  -- notas que estavam esperando na fila da origem voltam para rascunho
  update public.nota set situacao = 'rascunho', proxima_tentativa_em = null, enfileirada_em = null
   where empresa_id = t.empresa_origem_id and situacao = 'na_fila' and numero_dps is null;
  perform public.fn_avisar(t.empresa_origem_id, 'troca_escritorio', null,
    'A emissão de ' || coalesce(o.razao_social, 'uma empresa') || ' passou para outro escritório. Vocês continuam vendo e baixando as notas antigas.', p_quem);
  perform public.fn_avisar(t.empresa_destino_id, 'troca_escritorio', null,
    'A emissão de ' || coalesce(o.razao_social, 'uma empresa') || ' agora é só deste escritório no TEU EMISSOR.', p_quem);
end $$;

-- 6. o dono mantém no escritório antigo: quem perde é o destino
create or replace function public.fn_recusar_troca_escritorio(p_troca_id uuid, p_quem uuid)
returns void language plpgsql security definer set search_path = public as $$
declare t public.troca_escritorio; d public.empresa;
begin
  select * into t from public.troca_escritorio where id = p_troca_id and situacao in ('pendente', 'contestada', 'aguardando_dono') for update;
  if not found then
    raise exception 'troca não encontrada ou já resolvida' using errcode = 'P0001';
  end if;
  perform set_config('app.quem', p_quem::text, true);
  update public.troca_escritorio set situacao = 'recusada', como = 'dono', resolvida_em = now(), resolvida_por = p_quem
   where id = t.id;
  update public.empresa
     set emissao_encerrada_em = now(),
         emissao_encerrada_motivo = 'Esta empresa continua emitindo por outro escritório (decisão do suporte do TEU EMISSOR em '
           || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || ').'
   where id = t.empresa_destino_id and emissao_encerrada_em is null
   returning * into d;
  update public.nota set situacao = 'rascunho', proxima_tentativa_em = null, enfileirada_em = null
   where empresa_id = t.empresa_destino_id and situacao = 'na_fila' and numero_dps is null;
  perform public.fn_avisar(t.empresa_destino_id, 'troca_escritorio', null,
    'O pedido para assumir ' || coalesce(d.razao_social, 'a empresa') || ' não foi aceito: ela continua emitindo por outro escritório.', p_quem);
  perform public.fn_avisar(t.empresa_origem_id, 'troca_escritorio', null,
    'A emissão de ' || coalesce(d.razao_social, 'a empresa') || ' continua com este escritório.', p_quem);
end $$;

-- 7. robô: prazo vencido
create or replace function public.fn_trocas_vencidas()
returns integer language plpgsql security definer set search_path = public as $$
declare t public.troca_escritorio; n integer := 0;
begin
  for t in select * from public.troca_escritorio where situacao = 'pendente' and prazo_em <= now() loop
    if exists (
      select 1 from public.empresa e
        join public.certificado c on c.empresa_id = e.id and c.ativo and c.valido_ate > now()
       where e.id = t.empresa_destino_id and e.certificado_uso = 'proprio'
    ) then
      perform public.fn_concluir_troca_escritorio(t.id, 'prazo', null);
    else
      update public.troca_escritorio set situacao = 'aguardando_dono' where id = t.id;
      perform public.fn_avisar(null, 'troca_escritorio', null,
        'Troca de escritório do CNPJ ' || t.cnpj || ' esperando sua decisão (o escritório novo emite com certificado de procurador). Veja em Contas e acessos.', null);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

-- 8. quem não emite mais não pega nota da fila nem enfileira nota nova
create or replace function public.fn_pegar_proxima_nota()
returns setof public.nota language plpgsql security definer set search_path = public as $$
declare v public.nota; l record;
begin
  select n.* into v from public.nota n
    join public.empresa em on em.id = n.empresa_id
   where n.situacao = 'na_fila'
     and (n.proxima_tentativa_em is null or n.proxima_tentativa_em <= now())
     and not em.pausada and em.ativa and em.emissao_encerrada_em is null
   order by n.proxima_tentativa_em nulls first, n.enfileirada_em
   for update of n skip locked
   limit 1;
  if not found then
    return;
  end if;
  if v.numero_dps is null then
    select * into l from app.proximo_ndps_livre(v.empresa_id);
    update public.nota set serie_dps = l.serie_dps, numero_dps = l.numero_dps, id_dps = l.id_dps
     where empresa_id = v.empresa_id and id = v.id;
  end if;
  return query
    update public.nota set situacao = 'enviando' where empresa_id = v.empresa_id and id = v.id returning *;
end $$;

create or replace function app.trg_nota_emissao_encerrada() returns trigger language plpgsql as $$
begin
  if new.situacao = 'na_fila' and (tg_op = 'INSERT' or old.situacao in ('rascunho', 'rejeitada'))
     and exists (select 1 from public.empresa where id = new.empresa_id and emissao_encerrada_em is not null) then
    raise exception 'A emissão desta empresa passou para outro escritório. Vocês continuam vendo e baixando as notas antigas, mas não emitem mais por aqui.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists nota_emissao_encerrada on public.nota;
create trigger nota_emissao_encerrada before insert or update of situacao on public.nota
  for each row execute function app.trg_nota_emissao_encerrada();

-- 9. permissões e robô
do $$
declare f text;
begin
  foreach f in array array[
    'fn_abrir_troca_escritorio(uuid)', 'fn_concluir_troca_escritorio(uuid, text, uuid)',
    'fn_recusar_troca_escritorio(uuid, uuid)', 'fn_trocas_vencidas()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

select cron.unschedule('emissor-trocas') where exists (select 1 from cron.job where jobname = 'emissor-trocas');
select cron.schedule('emissor-trocas', '23 * * * *', $$select public.fn_trocas_vencidas()$$);
