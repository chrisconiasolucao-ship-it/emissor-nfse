-- 0042 — Desconto incondicional e condicional na nota (vDescIncond e vDescCond da DPS), pedido do José em 18/12/2026.
-- O incondicional diminui a base do ISS e das retenções; o condicional só diminui o valor líquido.
-- Pode rodar de novo sem estragar.

alter table public.nota
  add column if not exists desconto_incondicionado numeric(18, 2) not null default 0,
  add column if not exists desconto_condicionado numeric(18, 2) not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'nota_descontos_check') then
    alter table public.nota add constraint nota_descontos_check
      check (desconto_incondicionado >= 0 and desconto_condicionado >= 0 and desconto_incondicionado < valor_servico);
  end if;
end $$;

comment on column public.nota.desconto_incondicionado is 'vDescIncond: desconto sem condição; reduz a base do ISS e das retenções.';
comment on column public.nota.desconto_condicionado is 'vDescCond: desconto que depende de condição (ex.: pagar até o vencimento); só reduz o líquido.';

notify pgrst, 'reload schema';
