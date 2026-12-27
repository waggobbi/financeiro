-- E-mails do hub, enviados pelo Resend. Tudo se configura na tela E-mails.
-- Pode rodar mais de uma vez.
--
-- De hora em hora o banco chama a função "emails" (supabase/functions/emails), que monta e envia
-- o que estiver na hora. A chave do Resend fica cifrada no Vault: o site grava, mas não lê.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.fin_email_config (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  ativo boolean not null default false,
  remetente_nome text not null default 'Hub Pessoal' check (remetente_nome !~ '[<>"\r\n]' and length(trim(remetente_nome)) > 0),
  remetente_usuario text not null default 'financeiro' check (remetente_usuario ~ '^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$'),
  remetente_dominio text not null check (remetente_dominio ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  para text[] not null check (cardinality(para) between 1 and 10),
  -- hora de Brasília
  hora int not null default 7 check (hora between 0 and 23),
  -- aviso do dia
  vencer boolean not null default true,
  dias_antes int[] not null default '{3,1,0}',
  atrasadas boolean not null default true,
  receber boolean not null default true,
  fatura_fechou boolean not null default true,
  limite boolean not null default true,
  limite_pct int not null default 80 check (limite_pct between 1 and 100),
  -- resumos; dia da semana: 0 = domingo
  semanal boolean not null default true,
  semanal_dia int not null default 1 check (semanal_dia between 0 and 6),
  mensal boolean not null default true,
  mensal_planilha boolean not null default true,
  -- lembretes
  conferir boolean not null default true,
  conferir_dia int not null default 1 check (conferir_dia between 1 and 28),
  lancar boolean not null default true,
  lancar_dias int not null default 5 check (lancar_dias between 1 and 60),
  -- controle: último dia já processado e mês em que cada cartão foi avisado do limite
  verificado_em date,
  limite_avisado jsonb not null default '{}',
  -- só para mostrar na tela qual chave está guardada
  chave_final text
);

create table if not exists public.fin_email_envios (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tipo text not null check (tipo in ('diario','semanal','mensal','conferir','lancar','teste')),
  dia date not null,
  assunto text not null,
  erro text,
  -- nula nos testes, que podem se repetir no dia; o upsert da função não aceita índice parcial
  unico boolean generated always as (case when tipo <> 'teste' then true end) stored,
  created_at timestamptz not null default now(),
  -- no máximo um de cada tipo por dia, mesmo que a função rode duas vezes
  constraint fin_email_envios_dia unique (user_id, tipo, dia, unico)
);

alter table public.fin_email_config enable row level security;
alter table public.fin_email_envios enable row level security;
drop policy if exists "dono" on public.fin_email_config;
create policy "dono" on public.fin_email_config for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "dono" on public.fin_email_envios;
create policy "dono" on public.fin_email_envios for select to authenticated using ((select auth.uid()) = user_id);

revoke all on public.fin_email_config, public.fin_email_envios from anon, authenticated;
grant select on public.fin_email_config, public.fin_email_envios to authenticated;
-- as colunas de controle ficam de fora: só o banco e a função gravam
grant insert (ativo, remetente_nome, remetente_usuario, remetente_dominio, para, hora, vencer, dias_antes, atrasadas, receber,
    fatura_fechou, limite, limite_pct, semanal, semanal_dia, mensal, mensal_planilha, conferir, conferir_dia, lancar, lancar_dias),
  update (ativo, remetente_nome, remetente_usuario, remetente_dominio, para, hora, vencer, dias_antes, atrasadas, receber,
    fatura_fechou, limite, limite_pct, semanal, semanal_dia, mensal, mensal_planilha, conferir, conferir_dia, lancar, lancar_dias)
  on public.fin_email_config to authenticated;
grant select, insert, update, delete on public.fin_email_config, public.fin_email_envios to service_role;

-- a função roda como service_role e só precisa ler o resto
grant select on public.fin_lancamentos, public.fin_contas, public.fin_categorias, public.fin_faturas, public.fin_saldos,
  public.fin_pagamentos_cartao, public.fin_cofrinho_movs, public.fin_transferencias to service_role;

-- Guarda ou troca a chave do Resend.
create or replace function public.fin_email_salvar_chave(p_chave text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  chave text := trim(p_chave);
  s uuid;
begin
  if u is null then raise exception 'Entre no hub para salvar a chave.'; end if;
  if chave !~ '^re_[A-Za-z0-9_]{10,}$' then raise exception 'A chave do Resend começa com re_. Confira se copiou inteira.'; end if;
  if not exists (select 1 from public.fin_email_config where user_id = u) then
    raise exception 'Salve primeiro as configurações de e-mail.';
  end if;
  select id into s from vault.secrets where name = 'resend:' || u;
  if s is null then perform vault.create_secret(chave, 'resend:' || u);
  else perform vault.update_secret(s, chave);
  end if;
  update public.fin_email_config set chave_final = right(chave, 4) where user_id = u;
end $$;
revoke execute on function public.fin_email_salvar_chave(text) from public, anon;
grant execute on function public.fin_email_salvar_chave(text) to authenticated;

-- Só a função "emails" (service_role) lê os segredos.
create or replace function public.fin_email_chave(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'resend:' || p_user
$$;
create or replace function public.fin_email_cron_ok(p_segredo text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'hub_cron' and decrypted_secret = p_segredo)
$$;
revoke execute on function public.fin_email_chave(uuid), public.fin_email_cron_ok(text) from public, anon, authenticated;
grant execute on function public.fin_email_chave(uuid), public.fin_email_cron_ok(text) to service_role;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'hub_cron') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'hub_cron');
  end if;
end $$;

-- Chama a função quando alguém tem e-mail a verificar hoje. Se falhar, tenta de novo na hora seguinte.
-- O endereço do projeto fica no Vault como hub_url (ver README).
create or replace function public.fin_email_disparar() returns void
language plpgsql security definer set search_path = '' as $$
declare
  url text := (select decrypted_secret from vault.decrypted_secrets where name = 'hub_url');
begin
  if url is null or not exists (
    select 1 from public.fin_email_config c
    where c.ativo and c.chave_final is not null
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

select cron.schedule('hub-emails', '5 * * * *', 'select public.fin_email_disparar()');

-- Lançamentos com as compras de cartão somadas por fatura, como nas telas (agruparFaturas).
-- falta = o que resta pagar ou receber; negativo na fatura = crédito.
create or replace function public.fin_email_linhas(p_user uuid, p_de date, p_ate date)
returns table (descricao text, tipo text, valor numeric, falta numeric, vencimento date, pago boolean, terceiro boolean, conta_id uuid, fatura date)
language sql stable security invoker set search_path = '' as $$
  select l.descricao, l.tipo, l.valor, case when l.data_pagamento is null then l.valor else 0 end,
    l.data_vencimento, l.data_pagamento is not null, false, l.conta_id, null::date
  from public.fin_lancamentos l
  where l.user_id = p_user and l.fatura is null and l.data_vencimento between p_de and p_ate
  union all
  select 'Fatura ' || c.nome, case when sum(s.v) >= 0 then 'saida' else 'entrada' end, abs(sum(s.v)),
    coalesce(sum(s.v - l.valor_pago) filter (where l.data_pagamento is null), 0),
    max(l.data_vencimento), bool_and(l.data_pagamento is not null), c.de_terceiro, c.id, l.fatura
  from public.fin_lancamentos l
  join public.fin_contas c on c.id = l.conta_id
  cross join lateral (select case when l.tipo = 'saida' then l.valor else -l.valor end as v) s
  where l.user_id = p_user and l.fatura is not null and l.data_vencimento between p_de and p_ate
  group by c.id, c.nome, c.de_terceiro, l.fatura, (l.data_pagamento is not null and not c.de_terceiro)
$$;

create or replace function public.fin_email_mes(p_user uuid, p_mes date) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with f as (select (p_mes + interval '1 month - 1 day')::date as fim)
  select jsonb_build_object(
    'mes', p_mes,
    'entradas', (select coalesce(sum(x.valor) filter (where x.tipo = 'entrada'), 0) from f, public.fin_email_linhas(p_user, p_mes, f.fim) x),
    'saidas', (select coalesce(sum(x.valor) filter (where x.tipo = 'saida'), 0) from f, public.fin_email_linhas(p_user, p_mes, f.fim) x),
    'categorias', (select coalesce(jsonb_object_agg(g.nome, g.total), '{}') from (
      select coalesce(k.nome, 'Sem categoria') as nome, sum(l.valor) as total
      from f, public.fin_lancamentos l left join public.fin_categorias k on k.id = l.categoria_id
      where l.user_id = p_user and l.tipo = 'saida' and l.data_vencimento between p_mes and f.fim
      group by 1) g))
$$;

-- Tudo o que os e-mails precisam saber, numa consulta só.
create or replace function public.fin_email_dados(p_user uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with h as (
    select public.fin_hoje() as hoje, date_trunc('month', public.fin_hoje()::timestamp)::date as mes
  )
  select jsonb_build_object(
    'hoje', h.hoje,
    -- linhas em aberto, até 31 dias à frente
    'abertas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.vencimento, x.descricao), '[]')
      from public.fin_email_linhas(p_user, '1900-01-01', h.hoje + 31) x where x.falta <> 0),
    -- a compra do dia do fechamento ainda entra na fatura, então ela fecha de fato no dia seguinte
    'fechadas', (select coalesce(jsonb_agg(to_jsonb(x) order by x.vencimento), '[]')
      from public.fin_email_linhas(p_user, h.hoje - 62, h.hoje + 62) x
      where x.fatura is not null and x.falta <> 0 and public.fin_fechamento(x.conta_id, x.fatura) = h.hoje - 1),
    'limites', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'limite', c.limite, 'usado', u.usado)), '[]')
      from public.fin_contas c
      cross join lateral (
        select coalesce(sum(case when l.tipo = 'saida' then l.valor else -l.valor end), 0) as usado
        from public.fin_lancamentos l
        where l.conta_id = c.id and l.data_pagamento is null and (l.assinatura_id is null or l.data_compra <= h.hoje)) u
      where c.user_id = p_user and c.tipo = 'cartao_credito' and c.ativo and not c.de_terceiro and c.limite > 0),
    'contas', (select coalesce(jsonb_agg(jsonb_build_object('nome', c.nome, 'saldo', s.saldo) order by c.nome), '[]')
      from public.fin_contas c join public.fin_saldos s on s.conta_id = c.id
      where c.user_id = p_user and c.ativo and c.tipo <> 'cartao_credito'),
    'conferir', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'compras', q.n) order by c.nome), '[]')
      from public.fin_contas c
      cross join lateral (select count(*) as n from public.fin_lancamentos l
        where l.conta_id = c.id and not l.conferido and l.fatura is not null and l.data_compra <= h.hoje) q
      where c.user_id = p_user and c.ativo and c.de_terceiro),
    -- a cobrança recorrente é lançada pelo banco, então não conta
    'ultimo', (select max((l.created_at at time zone 'America/Sao_Paulo')::date)
      from public.fin_lancamentos l where l.user_id = p_user and l.assinatura_id is null),
    'mes', public.fin_email_mes(p_user, (h.mes - interval '1 month')::date),
    'anterior', public.fin_email_mes(p_user, (h.mes - interval '2 months')::date),
    'planilha', (select coalesce(jsonb_agg(jsonb_build_array(l.data_vencimento, l.data_pagamento, l.data_compra, l.tipo, l.descricao,
        coalesce(k.nome, ''), coalesce(c.nome, ''), l.valor, l.parcela_num, array_to_string(l.etiquetas, ', '), l.observacao)
        order by l.data_vencimento, l.created_at), '[]')
      from public.fin_lancamentos l
      left join public.fin_categorias k on k.id = l.categoria_id
      left join public.fin_contas c on c.id = l.conta_id
      where l.user_id = p_user and l.data_vencimento >= (h.mes - interval '1 month')::date and l.data_vencimento < h.mes)
  )
  from h
$$;
revoke execute on function public.fin_email_linhas(uuid, date, date), public.fin_email_mes(uuid, date), public.fin_email_dados(uuid)
  from public, anon, authenticated;
grant execute on function public.fin_email_linhas(uuid, date, date), public.fin_email_mes(uuid, date), public.fin_email_dados(uuid)
  to service_role;
