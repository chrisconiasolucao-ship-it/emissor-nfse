-- 0046 — faixas do escritório contam sozinhas as empresas (pedido do José, 28/12/2026).
--   * o escritório que paga escolhe uma faixa; contam nela as empresas ativas dele com alguma nota emitida pelo
--     sistema, menos as que pagam a própria mensalidade. Ninguém marca empresa uma a uma;
--   * a última faixa pode ter um valor por empresa extra, acima do limite dela;
--   * a cobrança guarda a faixa combinada: mudar a tabela de faixas não muda quem já paga;
--   * atraso do escritório para a emissão de todas as empresas dele, menos as que pagam a própria mensalidade.
-- Rodar não muda o valor de ninguém. Pode rodar de novo.

alter table public.cobranca_faixa add column if not exists valor_extra numeric(10, 2) check (valor_extra > 0);

alter table public.cobranca
  add column if not exists limite_empresas integer check (limite_empresas > 0),
  add column if not exists valor_base numeric(10, 2) check (valor_base > 0),
  add column if not exists valor_extra numeric(10, 2) check (valor_extra > 0);

-- Empresas ativas com alguma nota emitida pelo sistema (cancelada e substituída também foram emitidas).
-- As notas importadas do ADN ficam em outra tabela e não contam.
create or replace function public.fn_empresas_que_emitem() returns table (empresa_id uuid)
language sql stable security definer set search_path = public as $$
  select e.id from public.empresa e
   where e.ativa and exists (
     select 1 from public.nota n where n.empresa_id = e.id and n.situacao in ('autorizada', 'cancelada', 'substituida'))
$$;
revoke all on function public.fn_empresas_que_emitem() from public, anon, authenticated;
grant execute on function public.fn_empresas_que_emitem() to service_role;

-- Quem paga pela empresa: a cobrança dela mesma ou, sem ela, a do escritório da conta.
create or replace function app.empresa_travada_por_atraso(p_empresa_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with propria as (
    select c.id from public.cobranca_empresa ce join public.cobranca c on c.id = ce.cobranca_id
     where ce.empresa_id = p_empresa_id and c.tipo = 'empresa' and c.situacao <> 'cancelada'
  ), paga as (
    select id from propria
    union all
    select c.id from public.cobranca c join public.empresa e on e.conta_id = c.conta_id
     where e.id = p_empresa_id and c.tipo = 'escritorio' and not exists (select 1 from propria)
  )
  select exists (
    select 1
      from paga
      join public.cobranca c on c.id = paga.id
      join public.cobranca_fatura f on f.cobranca_id = c.id
     where c.situacao = 'ativa' and c.trava_atraso
       and (c.prazo_ate is null or c.prazo_ate < (now() at time zone 'America/Sao_Paulo')::date)
       and f.situacao in ('OVERDUE', 'DUNNING_REQUESTED')
       and f.vencimento + c.tolerancia_dias < (now() at time zone 'America/Sao_Paulo')::date)
$$;
revoke all on function app.empresa_travada_por_atraso(uuid) from public, anon;
grant execute on function app.empresa_travada_por_atraso(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
