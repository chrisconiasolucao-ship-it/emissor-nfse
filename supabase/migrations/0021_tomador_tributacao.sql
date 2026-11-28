-- Tributação do tomador na Receita (opção pelo Simples), vinda da consulta pública do CNPJ.
-- Só informativa: mostra um selo no cadastro e na lista de tomadores. Vazia = não consultada.
alter table public.tomador add column if not exists tributacao text;
alter table public.tomador drop constraint if exists tomador_tributacao_valida;
alter table public.tomador add constraint tomador_tributacao_valida
  check (tributacao is null or tributacao in ('MEI', 'SIMPLES', 'NAO_OPTANTE'));
