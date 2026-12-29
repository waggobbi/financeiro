-- Contas por e-mail: a fatura de luz, água ou internet chega no endereço da pessoa, a IA lê, e ela espera em
-- "Para conferir" com o vencimento, o código de barras e o Pix. Quem recebe e grava é a função "gastos",
-- avisada pelo Resend. Pode rodar mais de uma vez.

-- Endereço de cada pessoa. O começo é sorteado, para ninguém adivinhar e mandar conta falsa.
create table if not exists public.fin_caixas (
  user_id uuid primary key references auth.users(id) on delete cascade,
  endereco text not null unique check (endereco ~ '^[a-z0-9-]{8,40}$'),
  -- senhas de PDF que as empresas usam, em geral o começo do CPF. O site também precisa delas para abrir o arquivo.
  senhas text[] not null default '{}' check (cardinality(senhas) <= 5 and length(array_to_string(senhas, '')) <= 100),
  created_at timestamptz not null default now()
);
alter table public.fin_caixas enable row level security;
drop policy if exists "dono" on public.fin_caixas;
create policy "dono" on public.fin_caixas for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.fin_caixas from anon, authenticated;
grant select, update (senhas) on public.fin_caixas to authenticated;
grant select, insert, update, delete on public.fin_caixas to service_role;

-- Cria o endereço ou troca por outro. O antigo para de valer na hora.
create or replace function public.fin_caixa_criar() returns text
language plpgsql security definer set search_path = '' as $$
declare
  r text := 'contas-' || encode(extensions.gen_random_bytes(5), 'hex');
begin
  if auth.uid() is null then raise exception 'Entre no hub para criar o endereço.'; end if;
  insert into public.fin_caixas (user_id, endereco) values (auth.uid(), r)
  on conflict (user_id) do update set endereco = excluded.endereco;
  return r;
end $$;

-- Quem já mandou uma conta que a pessoa aceitou. Remetente novo ganha um aviso, por causa de boleto falso.
create table if not exists public.fin_remetentes (
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  primary key (user_id, email)
);
alter table public.fin_remetentes enable row level security;
drop policy if exists "dono" on public.fin_remetentes;
create policy "dono" on public.fin_remetentes for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.fin_remetentes from anon, authenticated;
grant select on public.fin_remetentes to authenticated;
grant select, insert, update, delete on public.fin_remetentes to service_role;

-- O que serve para pagar fica no lançamento. codigo_barras é a linha digitável, só números: 47 no boleto, 48 na
-- conta de consumo. pix é o copia e cola.
alter table public.fin_lancamentos
  add column if not exists conta_tipo text check (conta_tipo in ('luz','agua','gas','internet','telefone','condominio','aluguel','imposto','outra')),
  add column if not exists codigo_barras text check (codigo_barras ~ '^[0-9]{47,48}$'),
  add column if not exists pix text check (pix ~ '^000201' and length(pix) <= 1000);

-- No gasto do Nós, os dois precisam do código: qualquer um pode pagar.
alter table public.nos_gastos
  add column if not exists codigo_barras text check (codigo_barras ~ '^[0-9]{47,48}$'),
  add column if not exists pix text check (pix ~ '^000201' and length(pix) <= 1000);

alter table public.fin_recebidos drop constraint if exists fin_recebidos_origem_check;
alter table public.fin_recebidos add constraint fin_recebidos_origem_check check (origem in ('apple_pay','arquivo','texto','email'));
-- em conta que chegou por e-mail, data é o vencimento
alter table public.fin_recebidos
  add column if not exists conta_tipo text check (conta_tipo in ('luz','agua','gas','internet','telefone','condominio','aluguel','imposto','outra')),
  add column if not exists codigo_barras text check (codigo_barras ~ '^[0-9]{47,48}$'),
  add column if not exists pix text check (pix ~ '^000201' and length(pix) <= 1000),
  add column if not exists remetente text,
  -- o servidor de e-mail confirmou que a mensagem veio mesmo do domínio do remetente (DMARC)
  add column if not exists remetente_ok boolean,
  -- e-mail e anexo de origem: o Resend pode avisar duas vezes do mesmo
  add column if not exists email_ref text,
  -- texto do e-mail, quando a conta não veio em anexo
  add column if not exists email_texto text,
  -- o site já procurou o QR code e o código de barras nas páginas
  add column if not exists codigos_vistos boolean not null default false;
create unique index if not exists fin_recebidos_email on public.fin_recebidos (user_id, email_ref);
-- o site só completa os códigos que leu do arquivo, com o valor escrito neles; o resto continua com a função
grant update (codigo_barras, pix, valor, codigos_vistos) on public.fin_recebidos to authenticated;

-- E-mails já tratados: sem isto, uma conta lançada voltaria à lista se o Resend repetisse o aviso.
create table if not exists public.fin_emails_vistos (
  user_id uuid not null references auth.users(id) on delete cascade,
  email_ref text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, email_ref)
);
alter table public.fin_emails_vistos enable row level security;
revoke all on public.fin_emails_vistos from anon, authenticated;
grant select, insert, update, delete on public.fin_emails_vistos to service_role;

-- Igual à 0014, mais o que serve para pagar e o remetente aceito.
create or replace function public.fin_recebido_lancado(p_id uuid, p_lancamento uuid, p_conta uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  r public.fin_recebidos;
begin
  delete from public.fin_recebidos where id = p_id and user_id = u returning * into r;
  if r.id is null then raise exception 'Este gasto não está mais na lista.'; end if;
  if p_lancamento is not null and not exists
     (select 1 from public.fin_lancamentos where id = p_lancamento and user_id = u) then
    raise exception 'lançamento inválido';
  end if;
  if r.cartao is not null and exists (select 1 from public.fin_contas where id = p_conta and user_id = u) then
    insert into public.fin_cartoes_vistos (user_id, nome, conta_id) values (u, lower(r.cartao), p_conta)
    on conflict (user_id, nome) do update set conta_id = excluded.conta_id;
  end if;
  -- só entra na lista de conhecidos quem o servidor de e-mail confirmou
  if r.remetente is not null and r.remetente_ok then
    insert into public.fin_remetentes (user_id, email) values (u, r.remetente) on conflict do nothing;
  end if;
  if p_lancamento is not null and (r.conta_tipo is not null or r.codigo_barras is not null or r.pix is not null) then
    update public.fin_lancamentos set conta_tipo = coalesce(r.conta_tipo, conta_tipo), codigo_barras = r.codigo_barras, pix = r.pix
    where id = p_lancamento;
    update public.nos_gastos g set codigo_barras = r.codigo_barras, pix = r.pix
    from public.fin_lancamentos l where l.id = p_lancamento and g.id = l.nos_gasto_id;
  end if;
  if r.caminho is null or p_lancamento is null then return r.caminho; end if;
  insert into public.fin_comprovantes (user_id, lancamento_id, nome, caminho)
  values (u, p_lancamento, coalesce(r.arquivo_nome, 'Comprovante'), r.caminho);
  return null;
end $$;

-- A conta já estava prevista (todo mês, por exemplo): acerta o valor e o vencimento dela em vez de lançar outra.
create or replace function public.fin_recebido_prevista(p_id uuid, p_lancamento uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  r public.fin_recebidos;
  l public.fin_lancamentos;
  eu public.hub_membros;
begin
  select * into r from public.fin_recebidos where id = p_id and user_id = u and origem = 'email' and estado = 'pronto';
  if r.id is null then raise exception 'Esta conta não está mais na lista.'; end if;
  select * into l from public.fin_lancamentos
  where id = p_lancamento and user_id = u and tipo = 'saida' and fatura is null and data_pagamento is null for update;
  if l.id is null then raise exception 'Essa conta já foi paga ou apagada. Recarregue a página.'; end if;
  if l.nos_gasto_id is null then
    update public.fin_lancamentos set valor = coalesce(r.valor, valor), data_vencimento = r.data where id = l.id;
  else
    eu := public.nos_exige_eu();
    -- a conta da casa é uma previsão dos dois; o resto, só quem lançou corrige
    update public.nos_gastos set valor = coalesce(r.valor, valor), data_vencimento = r.data,
      valor_anterior = case when conta_casa_id is null and r.valor <> valor then valor else valor_anterior end,
      alterado_em = now()
    where id = l.nos_gasto_id and grupo_id = eu.grupo_id and data_pagamento is null and apagado_em is null and cartao_nome is null
      and (conta_casa_id is not null or lancado_por = eu.id);
    if not found then raise exception 'Só quem lançou pode corrigir essa conta. Peça a correção em Nós.'; end if;
    perform public.nos_espelhar(l.nos_gasto_id);
  end if;
  return public.fin_recebido_lancado(p_id, p_lancamento, null);
end $$;

-- Recebimento pelo Resend. Uma linha só, para o hub inteiro: só o administrador vê e liga.
create table if not exists public.hub_receber (
  unico boolean primary key default true check (unico),
  dominio text not null check (dominio ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  -- só para mostrar na tela qual chave está guardada
  chave_final text not null,
  webhook_id text not null
);
alter table public.hub_receber enable row level security;
revoke all on public.hub_receber from anon, authenticated;
drop policy if exists "admin" on public.hub_receber;
create policy "admin" on public.hub_receber for select to authenticated using ((select public.hub_sou_admin()));
grant select on public.hub_receber to authenticated;
grant select on public.hub_receber to service_role;

-- O domínio dos endereços, que todos precisam saber. Nulo = o recebimento não foi ligado.
create or replace function public.hub_receber_dominio() returns text
language sql stable security definer set search_path = '' as $$
  select dominio from public.hub_receber
$$;

-- A função "gastos" confere a chave e cria o aviso (webhook) no Resend antes de guardar tudo aqui.
create or replace function public.hub_receber_guardar(p_dominio text, p_chave text, p_segredo text, p_webhook text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  n text;
  v text;
  s uuid;
begin
  foreach n in array array['resend_receber', 'resend_webhook'] loop
    v := case n when 'resend_receber' then p_chave else p_segredo end;
    select id into s from vault.secrets where name = n;
    if s is null then perform vault.create_secret(v, n);
    else perform vault.update_secret(s, v);
    end if;
  end loop;
  insert into public.hub_receber (dominio, chave_final, webhook_id) values (p_dominio, right(p_chave, 4), p_webhook)
  on conflict (unico) do update set dominio = excluded.dominio, chave_final = excluded.chave_final, webhook_id = excluded.webhook_id;
end $$;

create or replace function public.hub_receber_segredos() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_object_agg(name, decrypted_secret) from vault.decrypted_secrets where name in ('resend_receber', 'resend_webhook')
$$;

revoke execute on function public.fin_caixa_criar(), public.hub_receber_dominio(), public.fin_recebido_prevista(uuid, uuid) from public, anon;
grant execute on function public.fin_caixa_criar(), public.hub_receber_dominio(), public.fin_recebido_prevista(uuid, uuid) to authenticated;
grant execute on function public.hub_receber_dominio() to service_role;
revoke execute on function public.hub_receber_guardar(text, text, text, text), public.hub_receber_segredos() from public, anon, authenticated;
grant execute on function public.hub_receber_guardar(text, text, text, text), public.hub_receber_segredos() to service_role;
