-- Mais de um usuário: quem administra o hub cuida da chave do Resend e do remetente;
-- cada pessoa fica só com os próprios avisos.
-- Pode rodar mais de uma vez.

create table if not exists public.hub_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.hub_admins enable row level security;
drop policy if exists "eu" on public.hub_admins;
create policy "eu" on public.hub_admins for select to authenticated using ((select auth.uid()) = user_id);
-- ninguém vira administrador pelo site
revoke all on public.hub_admins from anon, authenticated;
grant select on public.hub_admins to authenticated;
grant select on public.hub_admins to service_role;

-- o primeiro usuário criado administra o hub
insert into public.hub_admins (user_id)
select u.id from auth.users u
where not exists (select 1 from public.hub_admins)
order by u.created_at limit 1;

create or replace function public.hub_sou_admin() returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.hub_admins a where a.user_id = (select auth.uid()))
$$;
revoke execute on function public.hub_sou_admin() from public, anon;
grant execute on function public.hub_sou_admin() to authenticated;

-- Remetente dos e-mails: uma linha só, para o hub inteiro.
create table if not exists public.hub_email_remetente (
  unico boolean primary key default true check (unico),
  nome text not null default 'Hub Pessoal' check (nome !~ '[<>"\r\n]' and length(trim(nome)) > 0),
  usuario text not null default 'financeiro' check (usuario ~ '^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$'),
  dominio text not null check (dominio ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  -- só para mostrar na tela qual chave está guardada
  chave_final text
);
alter table public.hub_email_remetente enable row level security;
drop policy if exists "admin" on public.hub_email_remetente;
create policy "admin" on public.hub_email_remetente for all to authenticated
  using ((select public.hub_sou_admin())) with check ((select public.hub_sou_admin()));
revoke all on public.hub_email_remetente from anon, authenticated;
grant select, insert (nome, usuario, dominio), update (nome, usuario, dominio) on public.hub_email_remetente to authenticated;
grant select on public.hub_email_remetente to service_role;

-- Leva para lá o que o administrador já tinha configurado na 0007, com a chave.
do $$
declare s uuid;
begin
  if exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'fin_email_config' and column_name = 'remetente_dominio') then
    execute 'insert into public.hub_email_remetente (nome, usuario, dominio, chave_final)
      select c.remetente_nome, c.remetente_usuario, c.remetente_dominio, c.chave_final
      from public.fin_email_config c join public.hub_admins a on a.user_id = c.user_id
      limit 1 on conflict do nothing';
    select v.id into s from vault.secrets v join public.hub_admins a on v.name = 'resend:' || a.user_id limit 1;
    if s is not null and not exists (select 1 from vault.secrets where name = 'resend') then
      perform vault.update_secret(s, null, 'resend');
    end if;
    alter table public.fin_email_config
      drop column remetente_nome, drop column remetente_usuario, drop column remetente_dominio, drop column chave_final;
  end if;
end $$;

-- detalhes = nomes de contas e valores no texto do e-mail. Quem administra o hub consegue ver no Resend
-- os e-mails enviados, então para os demais isso começa desligado. Quem já usava continua como estava.
do $$
begin
  if not exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'fin_email_config' and column_name = 'detalhes') then
    alter table public.fin_email_config add column detalhes boolean not null default true;
    alter table public.fin_email_config alter column detalhes set default false;
  end if;
end $$;
grant insert (detalhes), update (detalhes) on public.fin_email_config to authenticated;

-- Diz se já dá para enviar, sem mostrar remetente nem chave a quem não administra.
create or replace function public.hub_email_pronto() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.hub_email_remetente where chave_final is not null)
$$;
revoke execute on function public.hub_email_pronto() from public, anon;
grant execute on function public.hub_email_pronto() to authenticated;

-- Guarda ou troca a chave do Resend. Só o administrador.
create or replace function public.fin_email_salvar_chave(p_chave text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  chave text := trim(p_chave);
  s uuid;
begin
  if not exists (select 1 from public.hub_admins where user_id = auth.uid()) then
    raise exception 'Só quem administra o hub pode salvar a chave.';
  end if;
  if chave !~ '^re_[A-Za-z0-9_]{10,}$' then raise exception 'A chave do Resend começa com re_. Confira se copiou inteira.'; end if;
  if not exists (select 1 from public.hub_email_remetente) then raise exception 'Salve primeiro o remetente.'; end if;
  select id into s from vault.secrets where name = 'resend';
  if s is null then perform vault.create_secret(chave, 'resend');
  else perform vault.update_secret(s, chave);
  end if;
  update public.hub_email_remetente set chave_final = right(chave, 4) where unico;
end $$;
revoke execute on function public.fin_email_salvar_chave(text) from public, anon;
grant execute on function public.fin_email_salvar_chave(text) to authenticated;

drop function if exists public.fin_email_chave(uuid);
create or replace function public.hub_email_chave() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'resend'
$$;
revoke execute on function public.hub_email_chave() from public, anon, authenticated;
grant execute on function public.hub_email_chave() to service_role;

-- Igual à 0007, com a chave do hub no lugar da chave de cada usuário.
create or replace function public.fin_email_disparar() returns void
language plpgsql security definer set search_path = '' as $$
declare
  url text := (select decrypted_secret from vault.decrypted_secrets where name = 'hub_url');
begin
  if url is null or not public.hub_email_pronto() or not exists (
    select 1 from public.fin_email_config c
    where c.ativo
      and c.hora <= extract(hour from now() at time zone 'America/Sao_Paulo')
      and (c.verificado_em is null or c.verificado_em < public.fin_hoje())
  ) then return; end if;
  perform net.http_post(
    url := url || '/functions/v1/emails',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hub-cron',
      (select decrypted_secret from vault.decrypted_secrets where name = 'hub_cron')),
    body := '{"acao":"rotina"}'::jsonb,
    timeout_milliseconds := 60000);
end $$;
revoke execute on function public.fin_email_disparar() from public, anon, authenticated;
