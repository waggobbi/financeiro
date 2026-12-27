-- Compras recorrentes no cartão (streaming, academia…): entram todo mês, sem data para acabar.
-- Pode rodar mais de uma vez.
--
-- As cobranças são lançamentos comuns, criados até 12 meses à frente. O site chama
-- fin_gerar_assinaturas ao abrir, e ela completa os meses que faltam.

create table if not exists public.fin_assinaturas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  conta_id uuid not null references public.fin_contas(id) on delete cascade,
  descricao text not null check (length(trim(descricao)) > 0),
  -- valor cheio; se dividida, a sua parte é a metade
  valor numeric(14,2) not null check (valor > 0),
  dividida boolean not null default false,
  categoria_id uuid references public.fin_categorias(id) on delete set null,
  observacao text,
  dia int not null check (dia between 1 and 31),
  data_inicio date not null,
  -- último mês (dia 1º) já lançado: uma cobrança apagada à mão não volta
  gerada_ate date,
  cancelada_em date,
  created_at timestamptz not null default now()
);
create index if not exists fin_assin_user on public.fin_assinaturas (user_id);
create index if not exists fin_assin_conta on public.fin_assinaturas (conta_id);
create index if not exists fin_assin_categoria on public.fin_assinaturas (categoria_id);
alter table public.fin_assinaturas enable row level security;
drop policy if exists "dono" on public.fin_assinaturas;
create policy "dono" on public.fin_assinaturas for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.fin_assinaturas to authenticated;

-- competencia = mês (dia 1º) a que a cobrança se refere
alter table public.fin_lancamentos
  add column if not exists assinatura_id uuid references public.fin_assinaturas(id) on delete set null,
  add column if not exists competencia date;
create unique index if not exists fin_lanc_assinatura on public.fin_lancamentos (assinatura_id, competencia);

create or replace function public.fin_hoje() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;

-- Igual à 0001, mais a compra recorrente.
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
    if new.assinatura_id is not null and not exists
       (select 1 from public.fin_assinaturas a where a.id = new.assinatura_id and a.user_id = new.user_id) then
      raise exception 'compra recorrente inválida';
    end if;
  end if;
  if tg_table_name = 'fin_assinaturas' then
    if not exists (select 1 from public.fin_contas c where c.id = new.conta_id
       and c.tipo = 'cartao_credito' and c.dia_fechamento is not null and c.dia_vencimento is not null) then
      raise exception 'Informe o fechamento e o vencimento do cartão antes de lançar.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists fin_checa_dono on public.fin_assinaturas;
create trigger fin_checa_dono before insert or update on public.fin_assinaturas
  for each row execute function public.fin_checa_dono();

-- Lança os meses que faltam, até 12 meses à frente. Sem p_id, faz todas.
create or replace function public.fin_gerar_assinaturas(p_id uuid default null) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  a public.fin_assinaturas;
  ate date := (date_trunc('month', public.fin_hoje()::timestamp) + interval '12 months')::date;
begin
  for a in
    select * from public.fin_assinaturas s
    where (p_id is null or s.id = p_id) and s.cancelada_em is null
      and (s.gerada_ate is null or s.gerada_ate < ate)
    order by s.id
    for update -- duas abas abertas não lançam o mesmo mês
  loop
    insert into public.fin_lancamentos
      (user_id, tipo, descricao, valor, valor_compra, data_compra, data_vencimento, fatura,
       conta_id, categoria_id, observacao, assinatura_id, competencia)
    select a.user_id, 'saida', a.descricao,
      case when a.dividida then round(a.valor / 2, 2) else a.valor end,
      case when a.dividida then a.valor end,
      d.data, d.data,
      -- compra de hoje, com o fechamento antecipado para hoje: já é da fatura seguinte
      (select (f.fatura + interval '1 month')::date from public.fin_faturas f
        where f.conta_id = a.conta_id and f.data_fechamento = d.data and d.data = public.fin_hoje()
          and f.fatura = public.fin_fatura_da_compra(a.conta_id, d.data)),
      a.conta_id, a.categoria_id, a.observacao, a.id, d.mes
    from (
      select m::date as mes,
        case when m::date = date_trunc('month', a.data_inicio::timestamp)::date
          then a.data_inicio else public.fin_dia_no_mes(m::date, a.dia) end as data
      from generate_series(
        coalesce(a.gerada_ate + interval '1 month', date_trunc('month', a.data_inicio::timestamp)),
        ate, interval '1 month') m
    ) d;
    update public.fin_assinaturas set gerada_ate = ate where id = a.id and a.data_inicio < ate + interval '1 month';
  end loop;
end $$;
revoke execute on function public.fin_gerar_assinaturas(uuid) from public, anon;
grant execute on function public.fin_gerar_assinaturas(uuid) to authenticated;

create or replace function public.fin_nova_assinatura() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform public.fin_gerar_assinaturas(new.id);
  return null;
end $$;
drop trigger if exists fin_nova_assinatura on public.fin_assinaturas;
create trigger fin_nova_assinatura after insert on public.fin_assinaturas
  for each row execute function public.fin_nova_assinatura();

-- Muda a compra recorrente e as cobranças a partir de p_desde. As anteriores ficam como estão,
-- e a fatura já paga também (em cartão de outra pessoa não se paga por fatura, então lá muda tudo).
create or replace function public.fin_mudar_assinatura(
  p_id uuid, p_desde date, p_descricao text, p_valor numeric, p_dividida boolean,
  p_categoria uuid, p_observacao text, p_dia int) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  a public.fin_assinaturas;
  terceiro boolean;
begin
  select * into a from public.fin_assinaturas where id = p_id for update;
  if a.id is null then raise exception 'Compra recorrente não encontrada.'; end if;
  terceiro := (select c.de_terceiro from public.fin_contas c where c.id = a.conta_id);

  update public.fin_assinaturas
  set descricao = p_descricao, valor = p_valor, dividida = p_dividida,
      categoria_id = p_categoria, observacao = p_observacao, dia = p_dia
  where id = p_id;

  update public.fin_lancamentos l
  set descricao = p_descricao,
      valor = case when p_dividida then round(p_valor / 2, 2) else p_valor end,
      valor_compra = case when p_dividida then p_valor end,
      categoria_id = p_categoria,
      observacao = p_observacao,
      conferido = l.conferido and coalesce(l.valor_compra, l.valor) = p_valor,
      data_compra = case when p_dia = a.dia then l.data_compra else public.fin_dia_no_mes(l.competencia, p_dia) end,
      fatura = case when p_dia = a.dia then l.fatura end -- nula: o gatilho recalcula
  where l.assinatura_id = p_id and l.data_compra >= p_desde and (l.data_pagamento is null or terceiro);
end $$;
revoke execute on function public.fin_mudar_assinatura(uuid, date, text, numeric, boolean, uuid, text, int) from public, anon;
grant execute on function public.fin_mudar_assinatura(uuid, date, text, numeric, boolean, uuid, text, int) to authenticated;

-- Cancela: apaga as cobranças a partir de p_desde e para de lançar. As anteriores ficam.
create or replace function public.fin_cancelar_assinatura(p_id uuid, p_desde date) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.fin_assinaturas set cancelada_em = p_desde where id = p_id;
  delete from public.fin_lancamentos l using public.fin_contas c
  where l.assinatura_id = p_id and l.data_compra >= p_desde
    and c.id = l.conta_id and (l.data_pagamento is null or c.de_terceiro);
  delete from public.fin_assinaturas a
  where a.id = p_id and not exists (select 1 from public.fin_lancamentos l where l.assinatura_id = p_id);
end $$;
revoke execute on function public.fin_cancelar_assinatura(uuid, date) from public, anon;
grant execute on function public.fin_cancelar_assinatura(uuid, date) to authenticated;

-- Excluir o cartão leva junto as cobranças que ainda não aconteceram.
create or replace function public.fin_conta_excluida() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.fin_lancamentos
  where conta_id = old.id and assinatura_id is not null and data_compra > public.fin_hoje();
  -- solta as que ficam antes de apagar as recorrentes; em cascata, a ordem não é garantida
  update public.fin_lancamentos set assinatura_id = null
  where assinatura_id in (select a.id from public.fin_assinaturas a where a.conta_id = old.id);
  delete from public.fin_assinaturas where conta_id = old.id;
  return old;
end $$;
drop trigger if exists fin_conta_excluida on public.fin_contas;
create trigger fin_conta_excluida before delete on public.fin_contas
  for each row execute function public.fin_conta_excluida();

-- Igual à 0002, mais: cobranças recorrentes que ainda não aconteceram trocam de fatura
-- quando muda o dia de fechamento do cartão.
create or replace function public.fin_conta_dias() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  update public.fin_lancamentos
  set fatura = case when assinatura_id is not null and data_compra > public.fin_hoje() then null else fatura end
  where conta_id = new.id and (data_pagamento is null
    or (new.de_terceiro and assinatura_id is not null and data_compra > public.fin_hoje()));
  return null;
end $$;

-- Igual à 0003, com uma diferença: no saldo do cartão, a compra recorrente só conta depois de
-- cobrada, porque não tem fim e o banco não a desconta do limite antes.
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
    when c.de_terceiro then l.conta_id = c.id and (l.assinatura_id is null or l.data_compra <= public.fin_hoje())
    when c.tipo = 'cartao_credito' then l.conta_id = c.id and l.data_pagamento is null
      and (l.assinatura_id is null or l.data_compra <= public.fin_hoje())
    else l.data_pagamento is not null and coalesce(l.conta_pagamento_id, l.conta_id) = c.id
  end
group by c.id, c.saldo_inicial;
