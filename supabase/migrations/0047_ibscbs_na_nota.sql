-- 0047 — Classificação (cClassTrib) e indicador da operação (cIndOp) do IBS/CBS escolhidos na própria nota,
-- pedido do José em 29/12/2026. Vazio = vale o cadastro do serviço ou a tabela oficial, como antes.
-- Só acrescenta colunas; pode rodar de novo.

alter table public.nota
  add column if not exists cclasstrib char(6) check (cclasstrib is null or cclasstrib ~ '^\d{6}$'),
  add column if not exists cind_op char(6) check (cind_op is null or cind_op ~ '^\d{6}$');

alter table public.nota_recorrente
  add column if not exists cclasstrib char(6) check (cclasstrib is null or cclasstrib ~ '^\d{6}$'),
  add column if not exists cind_op char(6) check (cind_op is null or cind_op ~ '^\d{6}$');

comment on column public.nota.cclasstrib is 'cClassTrib escolhido na nota; vazio = o do serviço ou o da correlação oficial.';
comment on column public.nota.cind_op is 'cIndOp escolhido na nota; vazio = o do serviço ou o da correlação oficial.';

notify pgrst, 'reload schema';

-- conferência: precisa mostrar 4
select count(*) as colunas_criadas from information_schema.columns
where table_schema = 'public' and table_name in ('nota', 'nota_recorrente') and column_name in ('cclasstrib', 'cind_op');
