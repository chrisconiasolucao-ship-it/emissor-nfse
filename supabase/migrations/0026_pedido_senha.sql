-- 0026 — no pedido de acesso a pessoa já cria a senha. O login nasce na hora do pedido, mas sem perfil
-- nem conta: não enxerga nada e o login responde "aguardando liberação" até o dono do produto liberar.
alter table public.pedido_acesso add column if not exists usuario_id uuid references auth.users (id) on delete set null;
create index if not exists pedido_acesso_usuario on public.pedido_acesso (usuario_id);
