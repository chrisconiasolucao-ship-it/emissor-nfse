-- 0043 — Desconto incondicional e condicional nas notas agendadas (nota_recorrente), pedido do José em 18/12/2026.
-- Cada nota gerada pelo agendamento leva os descontos (colunas da nota criadas no 0042). Pode rodar de novo sem estragar.

alter table public.nota_recorrente
  add column if not exists desconto_incondicionado numeric(18, 2) not null default 0,
  add column if not exists desconto_condicionado numeric(18, 2) not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'nota_recorrente_descontos_check') then
    alter table public.nota_recorrente add constraint nota_recorrente_descontos_check
      check (desconto_incondicionado >= 0 and desconto_condicionado >= 0 and desconto_incondicionado < valor_servico);
  end if;
end $$;

notify pgrst, 'reload schema';
