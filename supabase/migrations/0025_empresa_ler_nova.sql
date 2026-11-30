-- 0025 — cadastrar empresa voltou a funcionar.
-- Depois do 0023, a leitura da empresa (policy empresa_ler) passou a usar app.pode_ver(id), que procura a
-- empresa na própria tabela empresa para saber a conta dela. No cadastro, o app grava a empresa e já lê o id
-- de volta (insert ... returning); nesse instante a função ainda não enxerga a linha nova, a leitura é negada
-- e o Postgres responde "new row violates row-level security policy for table empresa".
-- Agora a leitura compara a conta da própria linha (conta_id) com a conta do usuário, sem reler a tabela.
-- Quem vê o quê não muda: escritório vê as empresas da sua conta; usuário de cliente vê a empresa dele.
-- Pode rodar mais de uma vez.

create or replace function app.pode_ver_linha_empresa(p_empresa_id uuid, p_conta_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.perfil_usuario p
     where p.usuario_id = auth.uid() and p.ativo
       and ((p.papel in ('escritorio_admin', 'escritorio_operador') and p.conta_id = p_conta_id)
            or p.empresa_id = p_empresa_id))
$$;
grant execute on function app.pode_ver_linha_empresa(uuid, uuid) to authenticated;

drop policy if exists empresa_ler on public.empresa;
create policy empresa_ler on public.empresa for select to authenticated
  using (app.pode_ver_linha_empresa(id, conta_id));
