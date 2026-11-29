-- 0022 — número da DPS já usado por outro emissor (programa antigo, Emissor Nacional).
-- A Sefin responde "essa DPS já virou a NFS-e X". Se a NFS-e não é desta nota, o worker chama
-- fn_renumerar_dps: a nota pega o próximo número da empresa e volta para a fila, sem gastar tentativa.
create or replace function public.fn_renumerar_dps(p_empresa_id uuid, p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare e public.empresa; v_num bigint; v_id text;
begin
  perform 1 from public.nota where empresa_id = p_empresa_id and id = p_id and situacao = 'enviando' for update;
  if not found then
    raise exception 'só nota em envio pode ser renumerada' using errcode = 'P0001';
  end if;
  update public.empresa set proximo_ndps = proximo_ndps + 1 where id = p_empresa_id returning * into e;
  v_num := e.proximo_ndps - 1;
  v_id := app.montar_id_dps(e.cod_municipio, e.cnpj, e.serie_dps, v_num);
  update public.nota set serie_dps = e.serie_dps, numero_dps = v_num, id_dps = v_id,
         situacao = 'na_fila', proxima_tentativa_em = null
   where empresa_id = p_empresa_id and id = p_id;
  return v_id;
end $$;

revoke all on function public.fn_renumerar_dps(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fn_renumerar_dps(uuid, uuid) to service_role;
