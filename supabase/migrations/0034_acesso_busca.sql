-- 0034 — acesso só para buscar no ADN e baixar em lote (TEU BUSCA ADN), pedido do José em 02/12/2026.
-- A conta com este módulo (e sem o Emissor) cadastra empresas com certificado, busca as notas no ADN e baixa
-- os XMLs em lote. Não emite, não cria rascunho e não cancela nem substitui nota: o banco recusa, mesmo que
-- alguém chame o servidor por fora da tela. Pode rodar de novo sem estragar.

-- 1. Novo módulo na lista (as contas que já existem não mudam).
alter type public.modulo add value if not exists 'busca';

-- 2. Nota nova (rascunho ou direto na fila) só em empresa com o Emissor. Antes, só a ida para a fila era barrada.
create or replace function app.trg_nota_conta_emite() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' and not app.modulo_liberado(new.empresa_id, 'emissor') then
    raise exception 'O módulo TEU EMISSOR NFSE não está liberado para esta empresa. Fale com o suporte do emissor.' using errcode = '42501';
  end if;
  if new.situacao = 'na_fila' and (tg_op = 'INSERT' or old.situacao in ('rascunho', 'rejeitada')) then
    if not app.conta_pode_emitir(new.empresa_id) then
      raise exception 'A conta desta empresa não está liberada para emitir. Fale com o suporte do emissor.' using errcode = '42501';
    end if;
    if not app.modulo_liberado(new.empresa_id, 'emissor') then
      raise exception 'O módulo TEU EMISSOR NFSE não está liberado para esta empresa. Fale com o suporte do emissor.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- 3. Cancelamento e substituição só em empresa com o Emissor.
create or replace function app.trg_evento_exige_emissor() returns trigger language plpgsql as $$
begin
  if not app.modulo_liberado(new.empresa_id, 'emissor') then
    raise exception 'O módulo TEU EMISSOR NFSE não está liberado para esta empresa: cancelar e substituir não fazem parte do acesso.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists evento_exige_emissor on public.evento_nota;
create trigger evento_exige_emissor before insert on public.evento_nota
  for each row execute function app.trg_evento_exige_emissor();
