-- Compras no cartão de outra pessoa: só a sua parte vira dívida, e pagamentos de qualquer
-- valor, em qualquer data, abatem o que você deve a partir da compra mais antiga.
-- Pode rodar mais de uma vez.

-- Em cartão de outra pessoa, saldo_inicial negativo = o que já se devia antes de começar a lançar.
alter table public.fin_contas
  add column if not exists de_terceiro boolean not null default false;
alter table public.fin_contas drop constraint if exists fin_contas_terceiro;
alter table public.fin_contas add constraint fin_contas_terceiro check (
  not de_terceiro
  or (tipo = 'cartao_credito' and dia_fechamento is not null and dia_vencimento is not null and saldo_inicial <= 0));

-- valor        = a sua parte (metade, se dividida; é o que conta em todas as somas)
-- valor_compra = valor cheio, quando a compra é dividida
-- valor_pago   = quanto da sua parte os pagamentos já cobriram; só em cartão de outra pessoa,
--                onde é calculado por fin_abater, junto com data_pagamento
-- conferido    = compra já conferida com a fatura do banco
alter table public.fin_lancamentos
  add column if not exists valor_compra numeric(14,2) check (valor_compra > 0),
  add column if not exists valor_pago numeric(14,2) not null default 0,
  add column if not exists conferido boolean not null default false;

-- Pagamentos feitos ao dono do cartão. Não são gasto novo: o gasto já está nas compras.
create table if not exists public.fin_pagamentos_cartao (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- some o cartão, fica o pagamento: o dinheiro saiu da conta do mesmo jeito
  conta_id uuid references public.fin_contas(id) on delete set null,
  valor numeric(14,2) not null check (valor > 0),
  data date not null,
  conta_pagamento_id uuid references public.fin_contas(id) on delete set null,
  observacao text,
  created_at timestamptz not null default now()
);
create index if not exists fin_pag_cartao_user on public.fin_pagamentos_cartao (user_id);
create index if not exists fin_pag_cartao_conta on public.fin_pagamentos_cartao (conta_id, data);
create index if not exists fin_pag_cartao_origem on public.fin_pagamentos_cartao (conta_pagamento_id);
alter table public.fin_pagamentos_cartao enable row level security;
drop policy if exists "dono" on public.fin_pagamentos_cartao;
create policy "dono" on public.fin_pagamentos_cartao for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.fin_pagamentos_cartao to authenticated;

create or replace function public.fin_checa_pagamento() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if (tg_op = 'INSERT' or new.conta_id is not null) and not exists
     (select 1 from public.fin_contas c where c.id = new.conta_id and c.user_id = new.user_id and c.de_terceiro) then
    raise exception 'cartão inválido';
  end if;
  if new.conta_pagamento_id is not null and not exists
     (select 1 from public.fin_contas c where c.id = new.conta_pagamento_id and c.user_id = new.user_id and c.tipo <> 'cartao_credito') then
    raise exception 'conta de pagamento inválida';
  end if;
  return new;
end $$;
drop trigger if exists fin_checa_pagamento on public.fin_pagamentos_cartao;
create trigger fin_checa_pagamento before insert or update on public.fin_pagamentos_cartao
  for each row execute function public.fin_checa_pagamento();

-- Distribui os pagamentos (e estornos) de um cartão de outra pessoa pelas compras, da fatura
-- mais antiga para a mais nova. Só grava o que mudou, então rodar de novo não faz nada.
create or replace function public.fin_abater(p_conta uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  c public.fin_contas;
begin
  select * into c from public.fin_contas where id = p_conta for update;
  if c.id is null or not c.de_terceiro then return; end if;

  with creditos as (
    select x.data, sum(sum(x.valor)) over (order by x.data) as acumulado
    from (
      select p.data, p.valor from public.fin_pagamentos_cartao p where p.conta_id = p_conta
      union all
      select l.data_compra, l.valor from public.fin_lancamentos l where l.conta_id = p_conta and l.tipo = 'entrada'
    ) x
    group by x.data
  ),
  total as (select coalesce(max(acumulado), 0) as creditado from creditos),
  dividas as (
    select l.id, l.valor,
      -c.saldo_inicial + sum(l.valor) over (order by l.fatura, l.data_compra, l.created_at, l.id) as ate_aqui
    from public.fin_lancamentos l where l.conta_id = p_conta and l.tipo = 'saida'
  ),
  novo as (
    select d.id,
      least(d.valor, greatest(0, t.creditado - (d.ate_aqui - d.valor))) as pago,
      case when d.ate_aqui <= t.creditado
        then (select min(cr.data) from creditos cr where cr.acumulado >= d.ate_aqui) end as quando
    from dividas d cross join total t
    union all
    select l.id, l.valor, l.data_compra
    from public.fin_lancamentos l where l.conta_id = p_conta and l.tipo = 'entrada'
  )
  update public.fin_lancamentos l set valor_pago = n.pago, data_pagamento = n.quando
  from novo n
  where l.id = n.id and (l.valor_pago, l.data_pagamento) is distinct from (n.pago, n.quando);
end $$;
revoke execute on function public.fin_abater(uuid) from public, anon;
grant execute on function public.fin_abater(uuid) to authenticated;

-- Refaz o abatimento quando muda uma compra ou um pagamento.
create or replace function public.fin_reabater() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  ids uuid[];
begin
  if tg_op = 'INSERT' then
    select array_agg(distinct conta_id) into ids from novas;
  elsif tg_op = 'DELETE' then
    select array_agg(distinct conta_id) into ids from antigas;
  else
    select array_agg(distinct x.conta_id) into ids
    from (select conta_id from novas union select conta_id from antigas) x;
  end if;
  perform public.fin_abater(c.id) from public.fin_contas c where c.id = any(ids) and c.de_terceiro;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['fin_lancamentos','fin_pagamentos_cartao'] loop
    execute format('drop trigger if exists fin_reabater_ins on public.%I', t);
    execute format('drop trigger if exists fin_reabater_upd on public.%I', t);
    execute format('drop trigger if exists fin_reabater_del on public.%I', t);
    execute format('create trigger fin_reabater_ins after insert on public.%I
      referencing new table as novas for each statement execute function public.fin_reabater()', t);
    execute format('create trigger fin_reabater_upd after update on public.%I
      referencing old table as antigas new table as novas for each statement execute function public.fin_reabater()', t);
    execute format('create trigger fin_reabater_del after delete on public.%I
      referencing old table as antigas for each statement execute function public.fin_reabater()', t);
  end loop;
end $$;

-- Trocar um cartão entre "meu" e "de outra pessoa" só enquanto não há pagamento registrado.
create or replace function public.fin_conta_terceiro() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.de_terceiro and not old.de_terceiro and exists
     (select 1 from public.fin_lancamentos l where l.conta_id = new.id and l.data_pagamento is not null) then
    raise exception 'Este cartão já tem fatura paga. Desfaça o pagamento ou cadastre o cartão de outra pessoa separado.';
  end if;
  if old.de_terceiro and not new.de_terceiro then
    if exists (select 1 from public.fin_pagamentos_cartao p where p.conta_id = new.id) then
      raise exception 'Este cartão já tem pagamentos registrados. Exclua os pagamentos antes de mudar.';
    end if;
    update public.fin_lancamentos set valor_pago = 0, data_pagamento = null where conta_id = new.id;
  end if;
  perform public.fin_abater(new.id);
  return null;
end $$;
drop trigger if exists fin_conta_terceiro on public.fin_contas;
create trigger fin_conta_terceiro after update on public.fin_contas
  for each row
  when (old.de_terceiro is distinct from new.de_terceiro or old.saldo_inicial is distinct from new.saldo_inicial)
  execute function public.fin_conta_terceiro();

-- Igual à 0002, com uma diferença: em cartão de outra pessoa uma compra já coberta por
-- pagamentos também muda de fatura, porque lá não se paga fatura por fatura.
create or replace function public.fin_mudar_fechamento(p_conta uuid, p_fatura date, p_data date) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  antes date := public.fin_fechamento(p_conta, p_fatura);
  terceiro boolean := coalesce((select c.de_terceiro from public.fin_contas c where c.id = p_conta), false);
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
    where l.conta_id = p_conta and l.fatura = alvo and (terceiro or l.data_pagamento is null)
      and l.data_compra > least(antes, depois) and l.data_compra <= greatest(antes, depois)
  )
  update public.fin_lancamentos l set fatura = (l.fatura + passo)::date
  where l.conta_id = p_conta and (l.data_pagamento is null or (terceiro and l.fatura >= alvo))
    and (l.id in (select id from movidos)
      -- compra parcelada: as parcelas seguintes andam junto
      or l.parcelamento_id in (select parcelamento_id from movidos where modo = 'parcelado'));
end $$;

-- Saldo das contas: o que foi pago ou recebido, faturas pagas por elas e pagamentos ao dono de outro cartão.
-- Saldo do cartão: o que ainda falta pagar, incluindo parcelas futuras.
create or replace view public.fin_saldos with (security_invoker = true) as
select
  c.id as conta_id,
  c.saldo_inicial
    + coalesce(sum(case when l.tipo = 'entrada' then l.valor else -l.valor end), 0)
    + coalesce((select sum(p.valor) from public.fin_pagamentos_cartao p where p.conta_id = c.id), 0)
    - coalesce((select sum(p.valor) from public.fin_pagamentos_cartao p where p.conta_pagamento_id = c.id), 0) as saldo
from public.fin_contas c
left join public.fin_lancamentos l on
  case
    when c.de_terceiro then l.conta_id = c.id
    when c.tipo = 'cartao_credito' then l.conta_id = c.id and l.data_pagamento is null
    else l.data_pagamento is not null and coalesce(l.conta_pagamento_id, l.conta_id) = c.id
  end
group by c.id, c.saldo_inicial;
