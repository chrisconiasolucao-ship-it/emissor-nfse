-- 0039 — empresas do Regime Normal (Lucro Presumido e Lucro Real), pedido do José em 17/12/2026.
-- Novo regime na empresa; op_simp_nac passa a dar 1 (não optante) para elas; percentuais aproximados de
-- tributos (Lei 12.741, campo pTotTrib da DPS) por empresa. O IBS/CBS sai sempre na nota dessas empresas,
-- e os valores de CBS e IBS lidos do XML vão para nfse_valores (relatório Notas emitidas).

alter type public.regime_empresa add value if not exists 'LUCRO_PRESUMIDO';
alter type public.regime_empresa add value if not exists 'LUCRO_REAL';

-- coluna gerada: não dá para trocar a fórmula, então sai e volta (nenhuma view ou função usa a coluna)
alter table public.empresa drop column if exists op_simp_nac;
alter table public.empresa
  add column op_simp_nac smallint not null
  generated always as (case when regime = 'MEI' then 2 when regime in ('ME', 'EPP') then 3 else 1 end) stored;
comment on column public.empresa.op_simp_nac is 'opSimpNac da DPS: 1 = não optante (Lucro Presumido/Real), 2 = MEI, 3 = ME/EPP.';

alter table public.empresa
  add column if not exists p_trib_fed numeric(5, 2) check (p_trib_fed is null or (p_trib_fed >= 0 and p_trib_fed < 100)),
  add column if not exists p_trib_est numeric(5, 2) check (p_trib_est is null or (p_trib_est >= 0 and p_trib_est < 100)),
  add column if not exists p_trib_mun numeric(5, 2) check (p_trib_mun is null or (p_trib_mun >= 0 and p_trib_mun < 100));
comment on column public.empresa.p_trib_fed is 'Regime Normal: % aproximado de tributos federais na nota (pTotTribFed). Sem os três, a nota sai com indTotTrib 0.';
comment on column public.empresa.p_trib_est is 'Regime Normal: % aproximado de tributos estaduais na nota (pTotTribEst).';
comment on column public.empresa.p_trib_mun is 'Regime Normal: % aproximado de tributos municipais na nota (pTotTribMun).';

-- CBS e IBS apurados na NFS-e, lidos do XML (relatório Notas emitidas)
alter table public.nfse_valores
  add column if not exists valor_cbs numeric(18, 2),
  add column if not exists valor_ibs numeric(18, 2);
comment on column public.nfse_valores.valor_cbs is 'CBS apurada na NFS-e (gCBS/vCBS; no Simples, vCBSSN).';
comment on column public.nfse_valores.valor_ibs is 'IBS apurado na NFS-e (gIBS/vIBSTot; no Simples, vIBSSN).';

-- a visão das importadas ganha as duas colunas no fim (o resto igual à 0028)
create or replace view public.nfse_importada with (security_invoker = true) as
select
  d.id, d.empresa_id, d.papel, d.outra_parte, d.outra_parte_documento, d.numero_nfse, d.competencia, d.valor,
  d.nome_original, d.storage_path, d.sha256, d.criado_em,
  k.chave_acesso,
  v.emitida_em, v.cod_municipio, v.base_calculo, v.aliquota, v.valor_iss, v.iss_retido,
  v.ret_inss, v.ret_irrf, v.ret_csll, v.ret_pis, v.ret_cofins, v.total_retido, v.valor_liquido,
  (v.documento_id is not null and v.erro is null) as lida,
  public.fn_situacao_nfse(k.chave_acesso) as situacao,
  v.valor_cbs, v.valor_ibs
from public.documento d
left join public.nfse_valores v on v.documento_id = d.id
cross join lateral (
  select coalesce(v.chave_acesso, case when d.nome_original ~ '^[0-9]{50}\.xml$' then left(d.nome_original, 50) end)::varchar(50) as chave_acesso
) k
where d.tipo = 'xml_origem';
grant select on public.nfse_importada to authenticated;

-- conferência: deve mostrar as 5 opções de regime e as 4 colunas
select enumlabel as regime from pg_enum where enumtypid = 'public.regime_empresa'::regtype order by enumsortorder;
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'empresa' and column_name in ('op_simp_nac', 'p_trib_fed', 'p_trib_est', 'p_trib_mun')
union all
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'nfse_valores' and column_name in ('valor_cbs', 'valor_ibs')
;
