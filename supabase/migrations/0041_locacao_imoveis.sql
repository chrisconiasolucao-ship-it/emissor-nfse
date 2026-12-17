-- 0041 — notas de aluguel (locação, cessão onerosa e arrendamento de bens imóveis), pedido do José em 17/12/2026.
-- Na empresa marca "Atividade de locação"; aí aparece o cadastro de Imóveis (com o inquilino ligado, se quiser) e, na
-- Nova nota, a escolha do imóvel. A nota de aluguel sai com o código 99.03.xx, sem ISS (tribISSQN 4) e com o grupo
-- IBSCBS/imovel do leiaute 1.02 (NT 009, Anexo VI v1.04.02). Os valores do aluguel ficam guardados na nota
-- (nota.locacao), como foram na emissão.

alter table public.empresa
  add column if not exists locacao_imoveis boolean not null default false;
comment on column public.empresa.locacao_imoveis is 'Empresa que aluga, cede ou arrenda imóveis: mostra Imóveis e a nota de aluguel (99.03).';

create table if not exists public.imovel (
  empresa_id uuid not null references public.empresa (id),
  id uuid not null default gen_random_uuid(),
  apelido text not null check (length(apelido) between 1 and 120),
  -- 990301 locação, 990302 cessão onerosa, 990303 arrendamento, 990304 servidão/cessão de espaço, 990305 permissão de uso
  codigo_tributacao_nacional char(6) not null default '990301' check (codigo_tributacao_nacional ~ '^9903(0[1-5])$'),
  residencial boolean not null default true,
  -- inquilino de costume (opcional): a nota já vem com ele
  tomador_id uuid,
  cod_municipio char(7) not null check (cod_municipio ~ '^\d{7}$'),
  cib char(8) check (cib is null or cib ~ '^[0-9A-Za-z]{8}$'),
  inscricao_imobiliaria varchar(30),
  cep char(8) not null check (cep ~ '^\d{8}$'),
  logradouro text not null,
  numero varchar(60) not null,
  complemento text,
  bairro text,
  copropriedade numeric(5, 2) not null default 100 check (copropriedade > 0 and copropriedade <= 100),
  -- valores de costume para a nota do mês (tudo pode mudar na nota)
  valor_aluguel numeric(15, 2) check (valor_aluguel is null or valor_aluguel > 0),
  dia_vencimento smallint check (dia_vencimento is null or dia_vencimento between 1 and 31),
  iptu numeric(15, 2) check (iptu is null or iptu >= 0),
  condominio numeric(15, 2) check (condominio is null or condominio >= 0),
  emolumentos numeric(15, 2) check (emolumentos is null or emolumentos >= 0),
  outras_valor numeric(15, 2) check (outras_valor is null or outras_valor >= 0),
  outras_descricao varchar(150),
  redutor_social numeric(15, 2) check (redutor_social is null or redutor_social >= 0),
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  primary key (empresa_id, id),
  foreign key (empresa_id, tomador_id) references public.tomador (empresa_id, id) on delete set null (tomador_id),
  constraint imovel_redutor_residencial check (redutor_social is null or residencial)
);
comment on table public.imovel is 'Imóveis alugados, cedidos ou arrendados pela empresa (nota de aluguel 99.03).';
create index if not exists imovel_tomador on public.imovel (empresa_id, tomador_id);

drop trigger if exists imovel_atualizado on public.imovel;
create trigger imovel_atualizado before update on public.imovel
  for each row execute function app.tocar_atualizado_em();
drop trigger if exists auditar on public.imovel;
create trigger auditar after insert or update or delete on public.imovel
  for each row execute function app.trg_auditar_mudanca();

alter table public.imovel enable row level security;
revoke all on public.imovel from anon;
grant select, insert, update, delete on public.imovel to authenticated;
drop policy if exists imovel_ler on public.imovel;
drop policy if exists imovel_criar on public.imovel;
drop policy if exists imovel_alterar on public.imovel;
drop policy if exists imovel_excluir on public.imovel;
create policy imovel_ler on public.imovel for select to authenticated using (app.pode_ver(empresa_id));
create policy imovel_criar on public.imovel for insert to authenticated with check (app.pode_ver(empresa_id));
create policy imovel_alterar on public.imovel for update to authenticated
  using (app.pode_ver(empresa_id)) with check (app.pode_ver(empresa_id));
create policy imovel_excluir on public.imovel for delete to authenticated using (app.pode_ver(empresa_id));

-- a nota de aluguel guarda o imóvel e os valores usados no XML (grupo IBSCBS/imovel)
alter table public.nota
  add column if not exists imovel_id uuid,
  add column if not exists locacao jsonb;
alter table public.nota drop constraint if exists nota_imovel_fk;
alter table public.nota
  add constraint nota_imovel_fk foreign key (empresa_id, imovel_id) references public.imovel (empresa_id, id) on delete set null (imovel_id);
comment on column public.nota.locacao is 'Nota de aluguel (99.03): imóvel e valores (vTotOper, copropriedade, parcelas fora da base) como foram na emissão.';

-- códigos 99.03 na lista de serviços da tela (a correlação com a NBS e o cClassTrib já veio na 0019b)
insert into public.cod_tributacao_nacional (codigo, descricao) values
  ('990301', 'Locação de bens imóveis'),
  ('990302', 'Cessão onerosa de bens imóveis'),
  ('990303', 'Arrendamento de bens imóveis'),
  ('990304', 'Servidão, cessão de uso ou de espaço de bens imóveis'),
  ('990305', 'Permissão de uso ou direito de passagem de bens imóveis')
on conflict (codigo) do nothing;

-- conferência (o SQL Editor mostra só este resultado): 5 linhas com "ok"
select 'empresa.locacao_imoveis' as item, case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'empresa' and column_name = 'locacao_imoveis') then 'ok' else 'FALTA' end as situacao
union all select 'tabela imovel', case when to_regclass('public.imovel') is not null then 'ok' else 'FALTA' end
union all select 'nota.locacao', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nota' and column_name = 'locacao') then 'ok' else 'FALTA' end
union all select 'códigos 99.03 na lista', case when (select count(*) from public.cod_tributacao_nacional where codigo like '9903%') = 5 then 'ok' else 'FALTA' end
union all select 'correlação 99.03 (cClassTrib 200027)', case when exists (select 1 from public.correlacao_ibscbs where item = '990301' and cclasstrib = '200027') then 'ok' else 'FALTA (rodar 0019b)' end;
