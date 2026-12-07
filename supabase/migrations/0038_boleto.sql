-- 0038 — boletos ligados às notas (pedido do José, 07/12/2026).
-- O cliente gera o boleto no banco e manda o PDF: anexado direto no agendamento ou na nota, ou vários de uma vez
-- (o sistema lê CPF/CNPJ do pagador, valor e vencimento e cruza com a nota da competência escolhida). O boleto
-- vai junto no e-mail e no link de baixar. Escrita só pelo servidor (service role), depois de conferir quem pede.

create table if not exists public.boleto (
  empresa_id uuid not null references public.empresa (id),
  id uuid not null default gen_random_uuid(),
  storage_path text not null,
  sha256 char(64) not null check (sha256 ~ '^[0-9a-f]{64}$'),
  tamanho bigint not null check (tamanho > 0),
  nome_original text,
  -- lido do PDF (null quando não deu para ler: PDF escaneado)
  linha_digitavel char(47) check (linha_digitavel is null or linha_digitavel ~ '^\d{47}$'),
  valor numeric(18, 2),
  vencimento date,
  pagador_documento varchar(14),
  -- mês da nota a que o boleto pertence
  competencia date not null check (competencia = date_trunc('month', competencia)::date),
  -- ligado a uma nota agendada (vale para a nota daquela competência) ou a uma nota avulsa
  recorrencia_id uuid,
  nota_id uuid,
  situacao text not null default 'conferir' check (situacao in ('ligado', 'conferir', 'descartado')),
  motivo text,
  criado_por uuid,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  primary key (empresa_id, id),
  unique (empresa_id, sha256),
  foreign key (empresa_id, recorrencia_id) references public.nota_recorrente (empresa_id, id),
  foreign key (empresa_id, nota_id) references public.nota (empresa_id, id),
  check (situacao <> 'ligado' or recorrencia_id is not null or nota_id is not null)
);
create index if not exists boleto_recorrencia on public.boleto (empresa_id, recorrencia_id, competencia) where situacao = 'ligado';
create index if not exists boleto_nota on public.boleto (empresa_id, nota_id) where situacao = 'ligado';
create index if not exists boleto_conferir on public.boleto (empresa_id, criado_em) where situacao = 'conferir';

drop trigger if exists boleto_atualizado on public.boleto;
create trigger boleto_atualizado before update on public.boleto
  for each row execute function app.tocar_atualizado_em();
drop trigger if exists auditar on public.boleto;
create trigger auditar after insert or update or delete on public.boleto
  for each row execute function app.trg_auditar_mudanca();

alter table public.boleto enable row level security;
revoke all on public.boleto from anon, authenticated;
grant select on public.boleto to authenticated;
drop policy if exists boleto_ler on public.boleto;
create policy boleto_ler on public.boleto for select to authenticated using (app.pode_ver(empresa_id));

-- Agendamento que manda o boleto junto: o e-mail espera o boleto do mês por até 3 dias depois de autorizada.
alter table public.nota_recorrente add column if not exists esperar_boleto boolean not null default false;

-- Link de baixar: o download do boleto também fica registrado (só onde a tabela de acessos, 0017, existe).
do $$ begin
  if to_regclass('public.envio_acesso') is not null then
    alter table public.envio_acesso drop constraint if exists envio_acesso_tipo_check;
    alter table public.envio_acesso add constraint envio_acesso_tipo_check
      check (tipo in ('abriu_link', 'baixou_danfse', 'baixou_xml', 'abriu_email', 'baixou_boleto'));
  end if;
end $$;

comment on table public.boleto is 'Boletos (PDF) ligados às notas agendadas ou avulsas; vão junto no e-mail e no link de baixar.';
