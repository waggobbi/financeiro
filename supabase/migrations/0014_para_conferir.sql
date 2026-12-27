-- Para conferir: gastos que chegam do iPhone (aviso do Apple Pay, print, PDF ou texto) e esperam um toque
-- para virar lançamento. A função "gastos" (supabase/functions/gastos) recebe e grava; o site mostra e lança.
-- Pode rodar mais de uma vez.

-- Chave que o atalho do iPhone manda. Só serve para mandar gastos: não lê nada. O banco guarda o resumo
-- (sha256) dela, então ela aparece uma vez só, ao ser criada. Apagar a linha cancela a chave.
create table if not exists public.fin_atalhos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (length(trim(nome)) between 1 and 40),
  resumo text not null unique,
  usado_em timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists fin_atalhos_user on public.fin_atalhos (user_id);

create table if not exists public.fin_recebidos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  origem text not null check (origem in ('apple_pay','arquivo','texto')),
  -- lendo: a IA está lendo; falhou: o motivo está em erro, e dá para preencher à mão ou ler de novo;
  -- converter: foto HEIC, que o site transforma em JPEG quando a lista é aberta no iPhone
  estado text not null default 'pronto' check (estado in ('lendo','pronto','falhou','converter')),
  erro text,
  -- só quando se manda ler de novo
  lendo_desde timestamptz,
  tipo text not null default 'saida' check (tipo in ('entrada','saida')),
  descricao text,
  valor numeric(14,2) check (valor > 0),
  data date not null,
  parcelas int check (parcelas between 2 and 360),
  conta_id uuid references public.fin_contas(id) on delete set null,
  categoria_id uuid references public.fin_categorias(id) on delete set null,
  -- como o cartão aparece na Carteira do iPhone ou no comprovante; ver fin_cartoes_vistos
  cartao text,
  dividir boolean not null default false,
  observacao text,
  -- arquivo no balde "comprovantes"; vira um comprovante quando o gasto é lançado
  caminho text unique,
  arquivo_nome text,
  created_at timestamptz not null default now()
);
create index if not exists fin_recebidos_user on public.fin_recebidos (user_id, created_at);
create index if not exists fin_recebidos_conta on public.fin_recebidos (conta_id);
create index if not exists fin_recebidos_categoria on public.fin_recebidos (categoria_id);

drop trigger if exists fin_checa_dono on public.fin_recebidos;
create trigger fin_checa_dono before insert or update on public.fin_recebidos
  for each row execute function public.fin_checa_dono();

-- Aprende qual conta do hub é cada cartão visto, para o próximo gasto já chegar com ela.
create table if not exists public.fin_cartoes_vistos (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null,
  conta_id uuid not null references public.fin_contas(id) on delete cascade,
  primary key (user_id, nome)
);
create index if not exists fin_cartoes_vistos_conta on public.fin_cartoes_vistos (conta_id);

do $$
declare t text;
begin
  foreach t in array array['fin_atalhos','fin_recebidos','fin_cartoes_vistos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "dono" on public.%I', t);
    execute format('create policy "dono" on public.%I for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, delete on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
-- a função "gastos" escolhe a conta e a categoria
grant select on public.fin_contas, public.fin_categorias, public.fin_lancamentos to service_role;

-- Cria uma chave e a devolve. Depois disso não há como vê-la de novo.
create or replace function public.fin_atalho_criar(p_nome text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  chave text := 'wmos_' || encode(extensions.gen_random_bytes(24), 'hex');
begin
  if u is null then raise exception 'Entre no hub para criar a chave.'; end if;
  if (select count(*) from public.fin_atalhos where user_id = u) >= 10 then
    raise exception 'Você já tem 10 chaves. Cancele uma que não usa.';
  end if;
  insert into public.fin_atalhos (user_id, nome, resumo)
  values (u, trim(p_nome), encode(extensions.digest(chave, 'sha256'), 'hex'));
  return chave;
end $$;

-- De quem é a chave; nulo se ela não existe ou foi cancelada.
create or replace function public.fin_atalho_dono(p_chave text) returns uuid
language sql volatile security definer set search_path = '' as $$
  update public.fin_atalhos set usado_em = now()
  where resumo = encode(extensions.digest(p_chave, 'sha256'), 'hex')
  returning user_id
$$;

-- O gasto virou lançamento: o arquivo vira comprovante dele e o item sai da lista. p_lancamento nulo = o gasto
-- não gerou lançamento meu (é todo do outro). Devolve o caminho do arquivo que sobrou, para o site apagar.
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
  if r.caminho is null or p_lancamento is null then return r.caminho; end if;
  insert into public.fin_comprovantes (user_id, lancamento_id, nome, caminho)
  values (u, p_lancamento, coalesce(r.arquivo_nome, 'Comprovante'), r.caminho);
  return null;
end $$;

-- O mesmo gasto chegou duas vezes: fica o que tem o arquivo, com o cartão que o Apple Pay informou.
create or replace function public.fin_recebido_juntar(p_fica uuid, p_sai uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  s public.fin_recebidos;
begin
  if p_fica = p_sai or not exists (select 1 from public.fin_recebidos where id = p_fica and user_id = u) then
    raise exception 'Este gasto não está mais na lista.';
  end if;
  delete from public.fin_recebidos where id = p_sai and user_id = u and caminho is null returning * into s;
  if s.id is null then raise exception 'Este gasto não está mais na lista.'; end if;
  update public.fin_recebidos f set
    conta_id = case when s.origem = 'apple_pay' then coalesce(s.conta_id, f.conta_id) else coalesce(f.conta_id, s.conta_id) end,
    cartao = case when s.origem = 'apple_pay' then coalesce(s.cartao, f.cartao) else coalesce(f.cartao, s.cartao) end,
    categoria_id = coalesce(f.categoria_id, s.categoria_id),
    descricao = coalesce(f.descricao, s.descricao),
    dividir = f.dividir or s.dividir
  where f.id = p_fica;
end $$;

-- Leitura por IA (API do Claude). Uma linha só, para o hub inteiro: só o administrador muda.
create table if not exists public.hub_ia (
  unico boolean primary key default true check (unico),
  limite_mes int not null default 300 check (limite_mes between 0 and 5000),
  -- só para mostrar na tela qual chave está guardada
  chave_final text
);
insert into public.hub_ia default values on conflict do nothing;

-- Uma linha por leitura, para o limite e o custo do mês.
create table if not exists public.hub_ia_leituras (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  tokens_entrada int not null default 0,
  tokens_saida int not null default 0,
  -- em dólar
  custo numeric(12,6) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists hub_ia_leituras_quando on public.hub_ia_leituras (created_at);
create index if not exists hub_ia_leituras_user on public.hub_ia_leituras (user_id);

alter table public.hub_ia enable row level security;
alter table public.hub_ia_leituras enable row level security;
revoke all on public.hub_ia, public.hub_ia_leituras from anon, authenticated;
drop policy if exists "admin" on public.hub_ia;
create policy "admin" on public.hub_ia for all to authenticated
  using ((select public.hub_sou_admin())) with check ((select public.hub_sou_admin()));
grant select, update (limite_mes) on public.hub_ia to authenticated;
grant select on public.hub_ia to service_role;
grant select, insert, update, delete on public.hub_ia_leituras to service_role;

create or replace function public.hub_mes_atual() returns timestamptz
language sql stable set search_path = '' as $$
  select date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
$$;

-- O que as telas mostram a todos: se dá para ler e quanto do mês já foi, sem dizer de quem.
create or replace function public.hub_ia_uso() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('pronta', c.chave_final is not null, 'limite', c.limite_mes,
    'leituras', count(l.id), 'custo', coalesce(sum(l.custo), 0))
  from public.hub_ia c left join public.hub_ia_leituras l on l.created_at >= public.hub_mes_atual()
  group by c.unico
$$;

-- Conta a leitura antes de fazê-la, para duas ao mesmo tempo não passarem do limite. Nulo = limite atingido.
create or replace function public.hub_ia_reservar(p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  limite int;
  r uuid;
begin
  select limite_mes into limite from public.hub_ia where unico for update;
  if (select count(*) from public.hub_ia_leituras where created_at >= public.hub_mes_atual()) >= limite then return null; end if;
  insert into public.hub_ia_leituras (user_id) values (p_user) returning id into r;
  return r;
end $$;

create or replace function public.hub_ia_salvar_chave(p_chave text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  chave text := trim(p_chave);
  s uuid;
begin
  if not exists (select 1 from public.hub_admins where user_id = auth.uid()) then
    raise exception 'Só quem administra o hub pode salvar a chave.';
  end if;
  if chave !~ '^sk-ant-[A-Za-z0-9_-]{20,}$' or chave ~ '^sk-ant-admin' then
    raise exception 'A chave da API do Claude começa com sk-ant-api. Confira se copiou inteira.';
  end if;
  select id into s from vault.secrets where name = 'claude';
  if s is null then perform vault.create_secret(chave, 'claude');
  else perform vault.update_secret(s, chave);
  end if;
  update public.hub_ia set chave_final = right(chave, 4) where unico;
end $$;

create or replace function public.hub_ia_chave() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'claude'
$$;

revoke execute on function public.fin_atalho_criar(text), public.fin_recebido_lancado(uuid, uuid, uuid),
  public.fin_recebido_juntar(uuid, uuid), public.hub_ia_uso(), public.hub_ia_salvar_chave(text) from public, anon;
grant execute on function public.fin_atalho_criar(text), public.fin_recebido_lancado(uuid, uuid, uuid),
  public.fin_recebido_juntar(uuid, uuid), public.hub_ia_uso(), public.hub_ia_salvar_chave(text) to authenticated;
revoke execute on function public.fin_atalho_dono(text), public.hub_ia_reservar(uuid), public.hub_ia_chave() from public, anon, authenticated;
grant execute on function public.fin_atalho_dono(text), public.hub_ia_reservar(uuid), public.hub_ia_chave() to service_role;

-- Foto do iPhone chega em HEIC. O site converte para JPEG quando a lista é aberta no iPhone.
update storage.buckets set allowed_mime_types =
  array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'] where id = 'comprovantes';
