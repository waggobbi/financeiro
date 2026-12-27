-- Grupo: liga as contas de duas pessoas. Vale para o hub todo; cada módulo decide o que é dos dois.
-- Pode rodar mais de uma vez. Depois dela, rode de novo a 0011, que redefine hub_encerrar_grupo.
--
-- Tabela compartilhada de um módulo: coluna grupo_id e a regra
--   using (grupo_id = (select public.hub_meu_grupo()))
-- Quem fez o quê aponta para hub_membros, com hub_eu(), e não para o usuário.

create table if not exists public.hub_grupos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

-- Os registros apontam para o membro, não para o usuário: se um usuário for excluído, o histórico fica.
create table if not exists public.hub_membros (
  id uuid primary key default gen_random_uuid(),
  grupo_id uuid not null references public.hub_grupos(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  nome text not null check (length(trim(nome)) between 1 and 40),
  ativo boolean not null default true
);
create index if not exists hub_membros_grupo on public.hub_membros (grupo_id);
create unique index if not exists hub_membros_um_grupo on public.hub_membros (user_id) where ativo;

create table if not exists public.hub_convites (
  id uuid primary key default gen_random_uuid(),
  de_user uuid not null unique references auth.users(id) on delete cascade,
  de_nome text not null check (length(trim(de_nome)) between 1 and 40),
  para_email text not null,
  created_at timestamptz not null default now()
);

create or replace function public.hub_meu_grupo() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.grupo_id from public.hub_membros m where m.user_id = auth.uid() and m.ativo
$$;
create or replace function public.hub_eu() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.id from public.hub_membros m where m.user_id = auth.uid() and m.ativo
$$;
create or replace function public.hub_meu_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

do $$
declare t text;
begin
  foreach t in array array['hub_grupos','hub_membros','hub_convites'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
drop policy if exists "do grupo" on public.hub_grupos;
create policy "do grupo" on public.hub_grupos for select to authenticated using (id = (select public.hub_meu_grupo()));
drop policy if exists "do grupo" on public.hub_membros;
create policy "do grupo" on public.hub_membros for select to authenticated using (grupo_id = (select public.hub_meu_grupo()));
drop policy if exists "meus" on public.hub_convites;
create policy "meus" on public.hub_convites for select to authenticated
  using (de_user = (select auth.uid()) or para_email = (select public.hub_meu_email()));

create or replace function public.hub_convidar(p_email text, p_nome text) returns void
language plpgsql security definer set search_path = '' as $$
declare email text := lower(trim(p_email));
begin
  if auth.uid() is null then raise exception 'Entre no hub.'; end if;
  if public.hub_eu() is not null then raise exception 'Sua conta já está ligada à de outra pessoa.'; end if;
  if email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Confira o e-mail.'; end if;
  if email = public.hub_meu_email() then raise exception 'Informe o e-mail da outra pessoa, não o seu.'; end if;
  insert into public.hub_convites (de_user, de_nome, para_email) values (auth.uid(), trim(p_nome), email)
  on conflict (de_user) do update set de_nome = excluded.de_nome, para_email = excluded.para_email, created_at = now();
end $$;

-- Quem enviou cancela; quem recebeu recusa.
create or replace function public.hub_apagar_convite(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.hub_convites where id = p_id and (de_user = auth.uid() or para_email = public.hub_meu_email())
$$;

create or replace function public.hub_aceitar_convite(p_id uuid, p_nome text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.hub_convites;
  g uuid;
begin
  select * into c from public.hub_convites where id = p_id and para_email = public.hub_meu_email() for update;
  if c.id is null then raise exception 'Este convite não existe mais.'; end if;
  if exists (select 1 from public.hub_membros where ativo and user_id in (c.de_user, auth.uid())) then
    raise exception 'Um de vocês já está ligado a outra pessoa.';
  end if;
  insert into public.hub_grupos default values returning id into g;
  insert into public.hub_membros (grupo_id, user_id, nome) values (g, c.de_user, c.de_nome), (g, auth.uid(), trim(p_nome));
  delete from public.hub_convites where de_user in (c.de_user, auth.uid());
end $$;

-- Separa as contas. Os módulos que guardam algo dos dois redefinem esta função para cuidar disso antes.
create or replace function public.hub_encerrar_grupo() returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.hub_membros set ativo = false where grupo_id = public.hub_meu_grupo();
end $$;

revoke execute on function public.hub_meu_grupo(), public.hub_eu(), public.hub_meu_email(), public.hub_convidar(text, text),
  public.hub_apagar_convite(uuid), public.hub_aceitar_convite(uuid, text), public.hub_encerrar_grupo() from public, anon;
grant execute on function public.hub_meu_grupo(), public.hub_eu(), public.hub_meu_email(), public.hub_convidar(text, text),
  public.hub_apagar_convite(uuid), public.hub_aceitar_convite(uuid, text), public.hub_encerrar_grupo() to authenticated;
