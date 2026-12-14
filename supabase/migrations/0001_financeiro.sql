-- Hub Pessoal: módulo financeiro
-- Rode este arquivo inteiro no Supabase (SQL Editor > New query > Run).
-- Todas as tabelas usam o prefixo fin_ e Row Level Security:
-- cada usuário só lê e grava as próprias linhas.

create table if not exists public.fin_contas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (length(trim(nome)) > 0),
  tipo text not null default 'corrente'
    check (tipo in ('corrente','poupanca','carteira','cartao_credito','investimento','outro')),
  saldo_inicial numeric(14,2) not null default 0,
  cor text not null default '#2563eb',
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.fin_categorias (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (length(trim(nome)) > 0),
  tipo text not null check (tipo in ('entrada','saida')),
  cor text not null default '#64748b',
  created_at timestamptz not null default now(),
  unique (user_id, tipo, nome)
);

-- Agrupa lançamentos gerados juntos: compras parceladas e contas que se repetem.
create table if not exists public.fin_parcelamentos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  descricao text not null check (length(trim(descricao)) > 0),
  modo text not null default 'parcelado' check (modo in ('parcelado','recorrente')),
  tipo text not null default 'saida' check (tipo in ('entrada','saida')),
  valor_total numeric(14,2) not null check (valor_total > 0),
  num_parcelas int not null check (num_parcelas between 1 and 360),
  data_primeira date not null,
  conta_id uuid references public.fin_contas(id) on delete set null,
  categoria_id uuid references public.fin_categorias(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Cada entrada ou saída. data_pagamento nula = ainda não pago/recebido.
create table if not exists public.fin_lancamentos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tipo text not null check (tipo in ('entrada','saida')),
  descricao text not null check (length(trim(descricao)) > 0),
  valor numeric(14,2) not null check (valor > 0),
  data_vencimento date not null,
  data_pagamento date,
  conta_id uuid references public.fin_contas(id) on delete set null,
  categoria_id uuid references public.fin_categorias(id) on delete set null,
  parcelamento_id uuid references public.fin_parcelamentos(id) on delete cascade,
  parcela_num int,
  observacao text,
  created_at timestamptz not null default now()
);

create index if not exists fin_lanc_user_venc on public.fin_lancamentos (user_id, data_vencimento);
create index if not exists fin_lanc_parc on public.fin_lancamentos (parcelamento_id);

-- Row Level Security
alter table public.fin_contas enable row level security;
alter table public.fin_categorias enable row level security;
alter table public.fin_parcelamentos enable row level security;
alter table public.fin_lancamentos enable row level security;

do $$
declare t text;
begin
  foreach t in array array['fin_contas','fin_categorias','fin_parcelamentos','fin_lancamentos'] loop
    execute format('drop policy if exists "dono" on public.%I', t);
    execute format(
      'create policy "dono" on public.%I for all to authenticated
         using ((select auth.uid()) = user_id)
         with check ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- Impede apontar para conta/categoria/parcelamento de outro usuário.
create or replace function public.fin_checa_dono() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.conta_id is not null and not exists
     (select 1 from public.fin_contas c where c.id = new.conta_id and c.user_id = new.user_id) then
    raise exception 'conta inválida';
  end if;
  if new.categoria_id is not null and not exists
     (select 1 from public.fin_categorias c where c.id = new.categoria_id and c.user_id = new.user_id) then
    raise exception 'categoria inválida';
  end if;
  if tg_table_name = 'fin_lancamentos' then
    if new.parcelamento_id is not null and not exists
       (select 1 from public.fin_parcelamentos p where p.id = new.parcelamento_id and p.user_id = new.user_id) then
      raise exception 'parcelamento inválido';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists fin_checa_dono on public.fin_lancamentos;
create trigger fin_checa_dono before insert or update on public.fin_lancamentos
  for each row execute function public.fin_checa_dono();
drop trigger if exists fin_checa_dono on public.fin_parcelamentos;
create trigger fin_checa_dono before insert or update on public.fin_parcelamentos
  for each row execute function public.fin_checa_dono();

-- Saldo atual de cada conta (só conta o que já foi pago/recebido).
create or replace view public.fin_saldos with (security_invoker = true) as
select
  c.id as conta_id,
  c.saldo_inicial
    + coalesce(sum(case when l.tipo = 'entrada' then l.valor else -l.valor end)
               filter (where l.data_pagamento is not null), 0) as saldo
from public.fin_contas c
left join public.fin_lancamentos l on l.conta_id = c.id
group by c.id, c.saldo_inicial;

grant select, insert, update, delete on
  public.fin_contas, public.fin_categorias, public.fin_parcelamentos, public.fin_lancamentos
  to authenticated;
grant select on public.fin_saldos to authenticated;
