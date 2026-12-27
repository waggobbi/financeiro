-- Cartões de crédito: fechamento, vencimento, faturas e pagamento.
-- Pode rodar mais de uma vez.

alter table public.fin_contas
  add column if not exists limite numeric(14,2) check (limite >= 0),
  add column if not exists dia_fechamento int check (dia_fechamento between 1 and 31),
  add column if not exists dia_vencimento int check (dia_vencimento between 1 and 31);

-- fatura = 1º dia do mês em que a fatura vence.
-- conta_pagamento_id = conta de onde saiu o dinheiro que pagou a fatura.
alter table public.fin_lancamentos
  add column if not exists data_compra date,
  add column if not exists fatura date check (extract(day from fatura) = 1),
  add column if not exists conta_pagamento_id uuid references public.fin_contas(id) on delete set null;

create index if not exists fin_lanc_fatura on public.fin_lancamentos (conta_id, fatura);
create index if not exists fin_lanc_conta_pag on public.fin_lancamentos (conta_pagamento_id);

-- Só guarda as faturas que fecharam em data diferente da normal (ex.: fechamento antecipado).
create table if not exists public.fin_faturas (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  conta_id uuid not null references public.fin_contas(id) on delete cascade,
  fatura date not null check (extract(day from fatura) = 1),
  data_fechamento date not null,
  created_at timestamptz not null default now(),
  primary key (conta_id, fatura)
);
create index if not exists fin_faturas_user on public.fin_faturas (user_id);
alter table public.fin_faturas enable row level security;
drop policy if exists "dono" on public.fin_faturas;
create policy "dono" on public.fin_faturas for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.fin_contas c where c.id = conta_id and c.user_id = (select auth.uid()))
  );
grant select, insert, update, delete on public.fin_faturas to authenticated;

-- Dia do mês, ajustado ao último dia (31 em fevereiro = 28 ou 29).
create or replace function public.fin_dia_no_mes(mes date, dia int) returns date
language sql immutable set search_path = '' as $$
  select least(
    date_trunc('month', mes::timestamp)::date + (dia - 1),
    (date_trunc('month', mes::timestamp) + interval '1 month - 1 day')::date)
$$;

-- Data em que uma fatura fecha. Se o cartão fecha antes do vencimento no mesmo mês,
-- é no próprio mês; senão, é no mês anterior.
create or replace function public.fin_fechamento(p_conta uuid, p_fatura date) returns date
language sql stable set search_path = '' as $$
  select coalesce(
    (select f.data_fechamento from public.fin_faturas f where f.conta_id = c.id and f.fatura = p_fatura),
    public.fin_dia_no_mes(
      case when c.dia_fechamento < c.dia_vencimento then p_fatura
           else (p_fatura - interval '1 month')::date end,
      c.dia_fechamento))
  from public.fin_contas c where c.id = p_conta
$$;

-- Fatura em que cai uma compra: a primeira que fecha no dia da compra ou depois.
create or replace function public.fin_fatura_da_compra(p_conta uuid, p_data date) returns date
language sql stable set search_path = '' as $$
  select m::date
  from generate_series(
    date_trunc('month', p_data::timestamp) - interval '1 month',
    date_trunc('month', p_data::timestamp) + interval '3 months',
    interval '1 month') m
  where public.fin_fechamento(p_conta, m::date) >= p_data
  order by m limit 1
$$;

-- Mantém fatura e vencimento coerentes em todo lançamento de cartão.
create or replace function public.fin_lanc_cartao() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  c public.fin_contas;
begin
  if new.data_pagamento is null then new.conta_pagamento_id := null; end if;
  if new.conta_pagamento_id is not null
     and (tg_op = 'INSERT' or new.conta_pagamento_id is distinct from old.conta_pagamento_id)
     and not exists (select 1 from public.fin_contas p
       where p.id = new.conta_pagamento_id and p.user_id = new.user_id and p.tipo <> 'cartao_credito') then
    raise exception 'conta de pagamento inválida';
  end if;

  select * into c from public.fin_contas where id = new.conta_id;
  if c.id is null or c.tipo <> 'cartao_credito' or c.dia_fechamento is null or c.dia_vencimento is null then
    new.fatura := null;
    new.data_compra := null;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.conta_id is distinct from old.conta_id and new.fatura is not distinct from old.fatura then
      new.fatura := null;
    elsif new.data_pagamento is not null and new.fatura is not distinct from old.fatura and new.fatura is not null then
      new.data_vencimento := old.data_vencimento; -- fatura paga não muda de data
      return new;
    end if;
  end if;

  new.data_compra := coalesce(new.data_compra, new.data_vencimento);
  new.fatura := coalesce(new.fatura, public.fin_fatura_da_compra(c.id, new.data_compra));
  new.data_vencimento := public.fin_dia_no_mes(new.fatura, c.dia_vencimento);
  return new;
end $$;

drop trigger if exists fin_lanc_cartao on public.fin_lancamentos;
create trigger fin_lanc_cartao before insert or update on public.fin_lancamentos
  for each row execute function public.fin_lanc_cartao();

-- Mudou o dia de fechamento ou vencimento: atualiza o vencimento do que ainda não foi pago.
create or replace function public.fin_conta_dias() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  update public.fin_lancamentos set fatura = fatura
  where conta_id = new.id and data_pagamento is null;
  return null;
end $$;

drop trigger if exists fin_conta_dias on public.fin_contas;
create trigger fin_conta_dias after update on public.fin_contas
  for each row
  when (old.tipo is distinct from new.tipo
     or old.dia_fechamento is distinct from new.dia_fechamento
     or old.dia_vencimento is distinct from new.dia_vencimento)
  execute function public.fin_conta_dias();

-- Muda a data de fechamento de uma fatura (p_data nula = volta à data normal) e
-- leva para a fatura certa as compras que ficaram do outro lado da nova data.
create or replace function public.fin_mudar_fechamento(p_conta uuid, p_fatura date, p_data date) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  antes date := public.fin_fechamento(p_conta, p_fatura);
  depois date;
  passo interval;
  alvo date;
begin
  if antes is null then raise exception 'Configure os dias de fechamento e vencimento do cartão.'; end if;

  delete from public.fin_faturas where conta_id = p_conta and fatura = p_fatura;
  if p_data is not null and p_data <> public.fin_fechamento(p_conta, p_fatura) then
    insert into public.fin_faturas (conta_id, fatura, data_fechamento) values (p_conta, p_fatura, p_data);
  end if;
  depois := public.fin_fechamento(p_conta, p_fatura);

  if depois <= public.fin_fechamento(p_conta, (p_fatura - interval '1 month')::date) then
    raise exception 'A data precisa ser depois do fechamento da fatura anterior.';
  end if;
  if depois >= public.fin_fechamento(p_conta, (p_fatura + interval '1 month')::date) then
    raise exception 'A data precisa ser antes do fechamento da próxima fatura.';
  end if;
  if depois = antes then return; end if;

  if depois < antes then
    passo := interval '1 month';  alvo := p_fatura;
  else
    passo := interval '-1 month'; alvo := (p_fatura + interval '1 month')::date;
  end if;

  with movidos as (
    select l.id, l.parcelamento_id, p.modo
    from public.fin_lancamentos l
    left join public.fin_parcelamentos p on p.id = l.parcelamento_id
    where l.conta_id = p_conta and l.fatura = alvo and l.data_pagamento is null
      and l.data_compra > least(antes, depois) and l.data_compra <= greatest(antes, depois)
  )
  update public.fin_lancamentos l set fatura = (l.fatura + passo)::date
  where l.conta_id = p_conta and l.data_pagamento is null
    and (l.id in (select id from movidos)
      -- compra parcelada: as parcelas seguintes andam junto
      or l.parcelamento_id in (select parcelamento_id from movidos where modo = 'parcelado'));
end $$;

revoke execute on function public.fin_mudar_fechamento(uuid, date, date) from public, anon;
grant execute on function public.fin_mudar_fechamento(uuid, date, date) to authenticated;

-- Saldo das contas: o que foi pago ou recebido, contando as faturas pagas por elas.
-- Saldo do cartão: o que ainda falta pagar, incluindo parcelas futuras.
create or replace view public.fin_saldos with (security_invoker = true) as
select
  c.id as conta_id,
  c.saldo_inicial
    + coalesce(sum(case when l.tipo = 'entrada' then l.valor else -l.valor end), 0) as saldo
from public.fin_contas c
left join public.fin_lancamentos l on
  case when c.tipo = 'cartao_credito'
    then l.conta_id = c.id and l.data_pagamento is null
    else l.data_pagamento is not null and coalesce(l.conta_pagamento_id, l.conta_id) = c.id
  end
group by c.id, c.saldo_inicial;
