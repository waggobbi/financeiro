-- Listas de compras. Uma lista é só de quem criou ou dos dois do grupo (precisa da 0009).
-- Pode rodar mais de uma vez.

create table if not exists public.compras_listas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- nulo = só de quem criou. Se as contas se separarem, a lista continua com quem criou.
  grupo_id uuid references public.hub_grupos(id) on delete set null,
  nome text not null check (length(trim(nome)) between 1 and 40),
  created_at timestamptz not null default now()
);
create index if not exists compras_listas_user on public.compras_listas (user_id);
create index if not exists compras_listas_grupo on public.compras_listas (grupo_id);

-- Uma linha por produto em cada lista. Comprado, ele fica "guardado" e volta com um toque na próxima vez.
create table if not exists public.compras_itens (
  id uuid primary key default gen_random_uuid(),
  lista_id uuid not null references public.compras_listas(id) on delete cascade,
  user_id uuid default auth.uid() references auth.users(id) on delete set null,
  nome text not null check (length(trim(nome)) between 1 and 80),
  quantidade text check (length(quantidade) <= 20),
  estado text not null default 'comprar' check (estado in ('comprar', 'carrinho', 'guardado')),
  -- quantas vezes já foi comprado: os mais frequentes aparecem primeiro nas sugestões
  vezes int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists compras_itens_nome on public.compras_itens (lista_id, lower(nome));
create index if not exists compras_itens_user on public.compras_itens (user_id);

alter table public.compras_listas enable row level security;
alter table public.compras_itens enable row level security;

drop policy if exists "ver" on public.compras_listas;
create policy "ver" on public.compras_listas for select to authenticated
  using (user_id = (select auth.uid()) or grupo_id = (select public.hub_meu_grupo()));
drop policy if exists "criar" on public.compras_listas;
create policy "criar" on public.compras_listas for insert to authenticated
  with check (user_id = (select auth.uid()) and (grupo_id is null or grupo_id = (select public.hub_meu_grupo())));
-- só quem criou muda o nome, compartilha ou apaga
drop policy if exists "mudar" on public.compras_listas;
create policy "mudar" on public.compras_listas for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (grupo_id is null or grupo_id = (select public.hub_meu_grupo())));
drop policy if exists "apagar" on public.compras_listas;
create policy "apagar" on public.compras_listas for delete to authenticated using (user_id = (select auth.uid()));

-- quem vê a lista mexe em todos os itens dela (a consulta à lista passa pela regra "ver")
drop policy if exists "da lista" on public.compras_itens;
create policy "da lista" on public.compras_itens for all to authenticated
  using (lista_id in (select l.id from public.compras_listas l))
  with check (lista_id in (select l.id from public.compras_listas l));

revoke all on public.compras_listas, public.compras_itens from anon, authenticated;
grant select, delete, insert (id, grupo_id, nome), update (grupo_id, nome) on public.compras_listas to authenticated;
grant select, delete, insert (id, lista_id, nome, quantidade, estado), update (nome, quantidade, estado, vezes) on public.compras_itens to authenticated;

-- Põe um produto na lista. Se ele já existe, volta para "comprar".
create or replace function public.compras_adicionar(p_lista uuid, p_nome text, p_quantidade text default null) returns void
language sql security invoker set search_path = '' as $$
  insert into public.compras_itens (lista_id, nome, quantidade) values (p_lista, trim(p_nome), nullif(trim(p_quantidade), ''))
  on conflict (lista_id, lower(nome)) do update
    set estado = 'comprar', quantidade = coalesce(excluded.quantidade, public.compras_itens.quantidade)
$$;
-- Termina a compra: só os itens que a pessoa viu no carrinho saem da lista.
create or replace function public.compras_terminar(p_itens uuid[]) returns void
language sql security invoker set search_path = '' as $$
  update public.compras_itens set estado = 'guardado', vezes = vezes + 1 where id = any (p_itens) and estado = 'carrinho'
$$;
revoke execute on function public.compras_adicionar(uuid, text, text), public.compras_terminar(uuid[]) from public, anon;
grant execute on function public.compras_adicionar(uuid, text, text), public.compras_terminar(uuid[]) to authenticated;

-- Atualização em tempo real. Cada pessoa só recebe o que as regras acima deixam ver.
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['compras_listas', 'compras_itens'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
