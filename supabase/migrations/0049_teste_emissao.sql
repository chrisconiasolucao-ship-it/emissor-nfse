-- 0049 — teste grátis da emissão por 7 dias para quem só busca no ADN (pedido do José, 02/01/2027).
--   * a conta com TEU BUSCA ADN e sem o Emissor liga o teste sozinha, uma vez só;
--   * o teste usa a data de fim do módulo Emissor (0029): no fim dela a conta volta sozinha a só buscar e baixar;
--   * assinar um plano tira a data de fim (feito pelo servidor, junto com a cobrança da 0045).
-- Rodar não liga o teste de ninguém nem muda conta nenhuma. Pode rodar de novo.

create table if not exists public.teste_emissao (
  conta_id uuid primary key references public.conta (id) on delete cascade,
  iniciado_em timestamptz not null default now(),
  ate date not null,
  iniciado_por uuid
);
alter table public.teste_emissao enable row level security;
revoke all on public.teste_emissao from anon, authenticated;
grant all on public.teste_emissao to service_role;

-- Liga o teste: registro e módulo na mesma transação. Devolve o último dia.
create or replace function public.fn_iniciar_teste_emissao(p_conta_id uuid, p_quem uuid) returns date
language plpgsql security definer set search_path = public as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_ate date := v_hoje + 7;
begin
  if not exists (select 1 from public.conta c where c.id = p_conta_id
       and (c.situacao = 'ativa' or (c.situacao = 'teste' and (c.cortesia_ate is null or c.cortesia_ate >= v_hoje)))) then
    raise exception 'Esta conta não está liberada para o teste. Fale com o suporte.' using errcode = 'P0001';
  end if;
  if not app.conta_tem_modulo(p_conta_id, 'busca') or app.conta_tem_modulo(p_conta_id, 'emissor') then
    raise exception 'O teste grátis é para contas que ainda não têm a emissão de notas.' using errcode = 'P0001';
  end if;
  insert into public.teste_emissao (conta_id, ate, iniciado_por) values (p_conta_id, v_ate, p_quem)
  on conflict (conta_id) do nothing;
  if not found then
    raise exception 'O teste grátis desta conta já foi usado. Escolha um plano para continuar emitindo.' using errcode = 'P0001';
  end if;
  insert into public.conta_modulo (conta_id, modulo, liberado, ate) values (p_conta_id, 'emissor', true, v_ate)
  on conflict (conta_id, modulo) do update set liberado = true, ate = excluded.ate, atualizado_em = now();
  return v_ate;
end $$;
revoke all on function public.fn_iniciar_teste_emissao(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_iniciar_teste_emissao(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
