-- 0044 — Dados da obra na nota e nas notas agendadas (grupo serv/obra da DPS), 22/12/2026.
-- A Receita exige o grupo nos serviços de obra (erro E0370): CNO/CEI ou endereço da obra. Só acrescenta colunas; pode rodar de novo.

alter table public.nota add column if not exists obra jsonb;
alter table public.nota_recorrente add column if not exists obra jsonb;

comment on column public.nota.obra is 'Obra da DPS: {"tipo":"cno","cno"} ou {"tipo":"endereco","cep","logradouro","numero","complemento","bairro"}, com "inscricaoImobiliaria" opcional.';

notify pgrst, 'reload schema';
