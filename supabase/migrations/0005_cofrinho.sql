-- Cofrinho: dinheiro guardado que rende um percentual do CDI.
-- Pode rodar mais de uma vez.
--
-- Guardar e resgatar são transferências: mexem no saldo da conta, mas não são entrada nem saída.
-- O rendimento não fica gravado: o site calcula com o CDI diário do Banco Central (cofrinho.ts).

create table if not exists public.fin_cofrinhos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (length(trim(nome)) > 0),
  pct_cdi numeric(6,2) not null default 100 check (pct_cdi > 0),
  created_at timestamptz not null default now()
);
create index if not exists fin_cofrinhos_user on public.fin_cofrinhos (user_id);

-- inicial  = já estava guardado antes de começar a usar o hub
-- guardar  = saiu da conta para o cofrinho
-- resgatar = voltou para a conta; valor líquido, como caiu nela
-- acerto   = saldo líquido que o banco mostrava no dia; corrige a estimativa
create table if not exists public.fin_cofrinho_movs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  cofrinho_id uuid not null references public.fin_cofrinhos(id) on delete cascade,
  tipo text not null check (tipo in ('inicial','guardar','resgatar','acerto')),
  valor numeric(14,2) not null,
  data date not null,
  conta_id uuid references public.fin_contas(id) on delete set null,
  observacao text,
  created_at timestamptz not null default now(),
  constraint fin_cofrinho_movs_valor check (valor > 0 or (tipo = 'acerto' and valor = 0)),
  constraint fin_cofrinho_movs_conta check (conta_id is null or tipo in ('guardar','resgatar'))
);
create index if not exists fin_cofre_movs_user on public.fin_cofrinho_movs (user_id);
create index if not exists fin_cofre_movs_cofrinho on public.fin_cofrinho_movs (cofrinho_id, data);
create index if not exists fin_cofre_movs_conta on public.fin_cofrinho_movs (conta_id);

do $$
declare t text;
begin
  foreach t in array array['fin_cofrinhos','fin_cofrinho_movs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "dono" on public.%I', t);
    execute format(
      'create policy "dono" on public.%I for all to authenticated
         using ((select auth.uid()) = user_id)
         with check ((select auth.uid()) = user_id)', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

create or replace function public.fin_checa_cofrinho() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.fin_cofrinhos c where c.id = new.cofrinho_id and c.user_id = new.user_id) then
    raise exception 'cofrinho inválido';
  end if;
  if new.conta_id is not null and not exists
     (select 1 from public.fin_contas c where c.id = new.conta_id and c.user_id = new.user_id and c.tipo <> 'cartao_credito') then
    raise exception 'conta inválida';
  end if;
  return new;
end $$;
drop trigger if exists fin_checa_cofrinho on public.fin_cofrinho_movs;
create trigger fin_checa_cofrinho before insert or update on public.fin_cofrinho_movs
  for each row execute function public.fin_checa_cofrinho();

-- Igual à 0004, mais o que foi para o cofrinho e o que voltou dele.
create or replace view public.fin_saldos with (security_invoker = true) as
select
  c.id as conta_id,
  c.saldo_inicial
    + coalesce(sum(case when l.tipo = 'entrada' then l.valor else -l.valor end), 0)
    + coalesce((select sum(p.valor) from public.fin_pagamentos_cartao p where p.conta_id = c.id), 0)
    - coalesce((select sum(p.valor) from public.fin_pagamentos_cartao p where p.conta_pagamento_id = c.id), 0)
    + coalesce((select sum(case when m.tipo = 'resgatar' then m.valor else -m.valor end)
        from public.fin_cofrinho_movs m where m.conta_id = c.id), 0) as saldo
from public.fin_contas c
left join public.fin_lancamentos l on
  case
    when c.de_terceiro then l.conta_id = c.id and (l.assinatura_id is null or l.data_compra <= public.fin_hoje())
    when c.tipo = 'cartao_credito' then l.conta_id = c.id and l.data_pagamento is null
      and (l.assinatura_id is null or l.data_compra <= public.fin_hoje())
    else l.data_pagamento is not null and coalesce(l.conta_pagamento_id, l.conta_id) = c.id
  end
group by c.id, c.saldo_inicial;
