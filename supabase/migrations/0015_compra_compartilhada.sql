-- Compra compartilhada: cada um lança nos próprios cartões e marca, compra por compra, o que é dos dois.
-- Substitui o cartão compartilhado da 0012. Pode rodar mais de uma vez. Depende da 0012 e vem antes da 0016.
-- Se rodar de novo alguma anterior, rode esta em seguida.
--
-- A compra mora no financeiro de quem lançou. nos_de_quem diz de quem ela é: nulo = só minha, e ninguém mais vê;
-- metade = dividida; outro = toda da outra pessoa. A partir daí o banco faz sozinho:
--   nos_gastos       o que os dois veem; a parte da outra pessoa entra no acerto
--   nos_espelho      a parte dela no financeiro dela, sem conta nem fatura, que ela não corrige

alter table public.nos_gastos
  -- nome do cartão de quem pagou; nulo = não é compra de cartão
  add column if not exists cartao_nome text;

alter table public.fin_lancamentos drop constraint if exists fin_lancamentos_nos_de_quem_check;
alter table public.fin_lancamentos add constraint fin_lancamentos_nos_de_quem_check check (nos_de_quem in ('metade', 'outro'));
alter table public.fin_assinaturas drop constraint if exists fin_assinaturas_nos_de_quem_check;
alter table public.fin_assinaturas add constraint fin_assinaturas_nos_de_quem_check check (nos_de_quem in ('metade', 'outro'));

-- o que só servia ao cartão compartilhado
drop trigger if exists nos_protege_fatura on public.fin_faturas;
drop trigger if exists nos_protege_pagamento on public.fin_pagamentos_cartao;
drop function if exists public.nos_protege_fatura(), public.nos_protege_pagamento(), public.nos_cartao_criar(uuid, boolean),
  public.nos_compartilhar_cartao(uuid, boolean), public.nos_cartao_fechar(uuid), public.nos_parar_cartao(uuid), public.nos_ligar_cartao(uuid, uuid, uuid[]);

-- ---------------------------------------------------------------- regras internas

-- Grava em nos_gastos a compra de quem lançou e devolve a linha com a parte certa.
create or replace function public.nos_cartao_gravar(r public.fin_lancamentos) returns public.fin_lancamentos
language plpgsql security definer set search_path = '' as $$
declare
  eu public.hub_membros;
  outro uuid;
  c public.fin_contas;
  g public.nos_gastos;
  cheio numeric := coalesce(r.valor_compra, r.valor);
  novo uuid := coalesce(r.nos_gasto_id, gen_random_uuid());
begin
  if r.user_id is distinct from auth.uid() then raise exception 'lançamento inválido'; end if;
  select * into eu from public.hub_membros where user_id = auth.uid() and ativo;
  select * into c from public.fin_contas where id = r.conta_id and user_id = r.user_id and tipo = 'cartao_credito' and not de_terceiro;
  select m.id into outro from public.hub_membros m where m.grupo_id = eu.grupo_id and m.id <> eu.id;

  if outro is null or c.id is null or r.fatura is null then r.nos_de_quem := null; end if;
  if r.nos_de_quem is null then
    -- deixou de ser dos dois; o gasto sai em nos_cartao_mudou
    if r.nos_gasto_id is not null then r.valor := cheio; r.valor_compra := null; r.nos_gasto_id := null; end if;
    return r;
  end if;

  if r.nos_gasto_id is not null then
    select * into g from public.nos_gastos where id = r.nos_gasto_id for update;
    if g.lancado_por is distinct from eu.id or g.cartao_nome is null then raise exception 'Só quem lançou pode corrigir. Use “Pedir correção”.'; end if;
  end if;

  if r.nos_de_quem = 'outro' then r.valor := 0;
  -- a metade vem do site; em parcela de valor ímpar ela pode variar um centavo
  elsif r.valor_compra is null or abs(r.valor * 2 - cheio) > 0.02 then r.valor := round(cheio / 2, 2); end if;
  r.valor_compra := cheio;

  insert into public.nos_gastos as n (id, grupo_id, lancado_por, pago_por, responsavel, descricao, valor, data_vencimento, data_pagamento,
    cartao_nome, fatura, data_compra, parcela_num, num_parcelas, recorrente, estorno, parte_outro, entra_em)
  values (novo, eu.grupo_id, eu.id, eu.id, case when r.nos_de_quem = 'outro' then outro end, trim(r.descricao), cheio, r.data_vencimento, r.data_pagamento,
    c.nome, r.fatura, r.data_compra, r.parcela_num, (select p.num_parcelas from public.fin_parcelamentos p where p.id = r.parcelamento_id),
    r.assinatura_id is not null, r.tipo = 'entrada', cheio - r.valor,
    public.nos_entra_em(c.id, r.fatura, r.data_compra, r.assinatura_id is not null))
  on conflict (id) do update set responsavel = excluded.responsavel, descricao = excluded.descricao, valor = excluded.valor,
    data_vencimento = excluded.data_vencimento, data_pagamento = excluded.data_pagamento, cartao_nome = excluded.cartao_nome,
    fatura = excluded.fatura, data_compra = excluded.data_compra, estorno = excluded.estorno,
    parte_outro = excluded.parte_outro, entra_em = excluded.entra_em,
    valor_anterior = case when excluded.valor <> n.valor then n.valor else n.valor_anterior end,
    alterado_em = case when (excluded.descricao, excluded.valor, excluded.responsavel, excluded.estorno)
      is distinct from (n.descricao, n.valor, n.responsavel, n.estorno) then now() else n.alterado_em end,
    correcao = case when (excluded.descricao, excluded.valor, excluded.responsavel, excluded.estorno, excluded.data_compra, excluded.fatura)
      is distinct from (n.descricao, n.valor, n.responsavel, n.estorno, n.data_compra, n.fatura) then null else n.correcao end;
  r.nos_gasto_id := novo;
  return r;
end $$;

-- Leva a parte da outra pessoa para o financeiro dela. Categoria, etiquetas e observação de lá não mudam.
create or replace function public.nos_cartao_copiar(r public.fin_lancamentos) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.nos_gastos;
  destino uuid;
begin
  select * into g from public.nos_gastos where id = r.nos_gasto_id;
  if g.cartao_nome is null or r.nos_espelho then return; end if;
  select m.user_id into destino from public.hub_membros m where m.grupo_id = g.grupo_id and m.id <> g.lancado_por and m.ativo;
  if destino is null then return; end if;
  insert into public.fin_lancamentos as l (user_id, tipo, descricao, valor, data_vencimento, data_pagamento, parcela_num,
    nos_gasto_id, nos_espelho, nos_parcelas, nos_recorrente)
  values (destino, r.tipo, g.descricao, g.parte_outro, g.data_vencimento, g.data_pagamento, g.parcela_num, g.id, true, g.num_parcelas, g.recorrente)
  on conflict (nos_gasto_id, user_id) do update set tipo = excluded.tipo, descricao = excluded.descricao, valor = excluded.valor,
    data_vencimento = excluded.data_vencimento, data_pagamento = excluded.data_pagamento;
end $$;

-- O que veio pronto do Nós só muda por lá; na compra compartilhada, quem lançou muda à vontade.
-- As funções daqui rodam como dono do banco, então o papel "authenticated" indica gravação direta.
create or replace function public.nos_protege_lanc() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  livres text[] := array['categoria_id', 'etiquetas', 'observacao'];
begin
  if current_user <> 'authenticated' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'INSERT' then
    if new.nos_gasto_id is not null or new.nos_espelho then raise exception 'Isto faz parte do Nós. Mude por lá.'; end if;
  elsif old.nos_gasto_id is not null and (old.nos_espelho or old.nos_de_quem is null) then
    if tg_op = 'DELETE' or (to_jsonb(new) - livres) is distinct from (to_jsonb(old) - livres) then
      raise exception 'Isto faz parte do Nós. Só quem lançou pode corrigir.';
    end if;
    return new;
  elsif tg_op = 'UPDATE' and (new.nos_gasto_id, new.nos_espelho) is distinct from (old.nos_gasto_id, old.nos_espelho) then
    raise exception 'Isto faz parte do Nós. Mude por lá.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.nos_gasto_id is null and new.nos_de_quem is null then return new; end if;
  return public.nos_cartao_gravar(new);
end $$;

-- Mudou o nome, os dias ou um fechamento: acerta o que os dois veem e o dia em que cada compra entra no acerto.
drop function if exists public.nos_cartao_acompanhar(uuid);
create function public.nos_cartao_acompanhar(p_conta uuid) returns void
language sql security definer set search_path = '' as $$
  update public.nos_gastos g set cartao_nome = x.nome, entra_em = x.quando
  from (select n.id, c.nome, public.nos_entra_em(c.id, n.fatura, n.data_compra, n.recorrente) as quando
    from public.fin_contas c join public.fin_lancamentos l on l.conta_id = c.id and l.nos_de_quem is not null
    join public.nos_gastos n on n.id = l.nos_gasto_id where c.id = p_conta) x
  where g.id = x.id and (g.cartao_nome, g.entra_em) is distinct from (x.nome, x.quando)
$$;
create or replace function public.nos_conta_mudou() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.nos_cartao_acompanhar(new.id);
  return null;
end $$;
drop trigger if exists nos_conta_mudou on public.fin_contas;
create trigger nos_conta_mudou after update on public.fin_contas
  for each row when (new.tipo = 'cartao_credito' and not new.de_terceiro) execute function public.nos_conta_mudou();
create or replace function public.nos_fatura_mudou() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.nos_cartao_acompanhar(case when tg_op = 'DELETE' then old.conta_id else new.conta_id end);
  return null;
end $$;
drop function if exists public.nos_conta_de(uuid, uuid);

create or replace function public.nos_protege_conta() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user = 'authenticated' and (tg_op = 'DELETE' or (new.tipo, new.de_terceiro) is distinct from (old.tipo, old.de_terceiro))
     and exists (select 1 from public.fin_lancamentos l where l.conta_id = old.id and l.nos_de_quem is not null) then
    raise exception 'Este cartão tem compras compartilhadas. Para parar de usar, desmarque “Em uso”.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists nos_protege_conta on public.fin_contas;
create trigger nos_protege_conta before update or delete on public.fin_contas
  for each row execute function public.nos_protege_conta();

-- Igual à 0011, com a recusa de compra de cartão no começo: as funções de gasto passam todas por aqui.
create or replace function public.nos_espelhar(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.nos_gastos;
  m public.hub_membros;
  parte numeric;
  pagou boolean;
begin
  select * into g from public.nos_gastos where id = p_id;
  if g.cartao_nome is not null then raise exception 'Esta compra se corrige na fatura do cartão.'; end if;
  if g.apagado_em is not null then
    delete from public.fin_lancamentos where nos_gasto_id = p_id;
    delete from public.fin_transferencias where nos_gasto_id = p_id;
    return;
  end if;
  for m in select * from public.hub_membros where grupo_id = g.grupo_id and ativo and user_id is not null loop
    parte := public.nos_parte(g, m.id);
    pagou := g.pago_por = m.id;
    if parte > 0 then
      -- valor_compra (o valor cheio) só existe para quem paga: é o que sai da conta dela
      insert into public.fin_lancamentos as l
        (user_id, tipo, descricao, valor, valor_compra, data_vencimento, data_pagamento, nos_gasto_id)
      values (m.user_id, 'saida', g.descricao, parte, case when pagou then g.valor end, g.data_vencimento, g.data_pagamento, g.id)
      on conflict (nos_gasto_id, user_id) do update set
        descricao = excluded.descricao, valor = excluded.valor, valor_compra = excluded.valor_compra,
        data_vencimento = excluded.data_vencimento, data_pagamento = excluded.data_pagamento,
        conta_id = case when excluded.valor_compra is not null then l.conta_id end;
    else
      delete from public.fin_lancamentos where nos_gasto_id = g.id and user_id = m.user_id;
    end if;
    if pagou and g.data_pagamento is not null and g.valor > parte then
      insert into public.fin_transferencias (user_id, valor, data, observacao, nos_gasto_id)
      values (m.user_id, g.valor - parte, g.data_pagamento, g.descricao, g.id)
      on conflict (nos_gasto_id, user_id) do update set
        valor = excluded.valor, data = excluded.data, observacao = excluded.observacao;
    else
      delete from public.fin_transferencias where nos_gasto_id = g.id and user_id = m.user_id;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- passar compras para o dono do cartão

-- Quem lançava em um "cartão de outra pessoa" oferece essas compras ao dono, que aceita e diz em qual cartão entram.
create table if not exists public.nos_passagens (
  id uuid primary key default gen_random_uuid(),
  grupo_id uuid not null references public.hub_grupos(id) on delete cascade,
  de uuid not null references public.hub_membros(id),
  conta_id uuid not null unique references public.fin_contas(id) on delete cascade,
  nome text not null,
  -- compras que ficam só com quem oferece
  fora uuid[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists nos_passagens_grupo on public.nos_passagens (grupo_id);
alter table public.nos_passagens enable row level security;
revoke all on public.nos_passagens from anon, authenticated;
grant select on public.nos_passagens to authenticated;
drop policy if exists "do grupo" on public.nos_passagens;
create policy "do grupo" on public.nos_passagens for select to authenticated using (grupo_id = (select public.hub_meu_grupo()));

create or replace function public.nos_passar_cartao(p_conta uuid, p_fora uuid[] default '{}') returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.hub_membros := public.nos_exige_eu();
  c public.fin_contas;
begin
  select * into c from public.fin_contas where id = p_conta and user_id = eu.user_id;
  if c.id is null or not c.de_terceiro then raise exception 'Só dá para passar as compras de um cartão de outra pessoa.'; end if;
  if c.saldo_inicial <> 0 then raise exception 'Este cartão tem uma dívida anterior sem compras. Lance essa dívida como um gasto no Nós, zere o campo no cartão e tente de novo.'; end if;
  insert into public.nos_passagens (grupo_id, de, conta_id, nome, fora) values (eu.grupo_id, eu.id, c.id, c.nome, coalesce(p_fora, '{}'))
  on conflict (conta_id) do update set grupo_id = excluded.grupo_id, de = excluded.de, nome = excluded.nome, fora = excluded.fora;
end $$;

-- Quem ofereceu desiste, ou o outro recusa.
create or replace function public.nos_passagem_apagar(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare eu public.hub_membros := public.nos_exige_eu();
begin
  delete from public.nos_passagens where id = p_id and grupo_id = eu.grupo_id;
end $$;

-- O que vem na passagem, uma linha por compra. valor é o cheio; dividida falso = toda de quem oferece.
create or replace function public.nos_passagem_ver(p_id uuid)
returns table (descricao text, valor numeric, dividida boolean, vezes bigint, recorrente boolean, fatura date)
language sql stable security definer set search_path = '' as $$
  select min(l.descricao), (array_agg(coalesce(l.valor_compra, l.valor) order by l.fatura))[1], bool_or(l.valor_compra is not null),
    count(*), bool_or(l.assinatura_id is not null), min(l.fatura)
  from public.nos_passagens p join public.fin_lancamentos l on l.conta_id = p.conta_id
  where p.id = p_id and p.grupo_id = public.hub_meu_grupo() and l.fatura is not null and l.id <> all (p.fora)
  group by coalesce(l.parcelamento_id, l.assinatura_id, l.id)
  order by min(l.fatura), min(l.data_compra)
$$;

-- As compras passam a ser de quem aceita, no cartão dele, já compartilhadas. Quem ofereceu fica com a própria parte,
-- com a categoria, as observações e os comprovantes que já tinha. Fatura vencida entra como paga, sem mexer em conta.
create or replace function public.nos_passagem_aceitar(p_id uuid, p_conta uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.hub_membros := public.nos_exige_eu();
  p public.nos_passagens;
  c public.fin_contas;
  l public.fin_lancamentos;
  r public.fin_lancamentos;
  a public.fin_assinaturas;
  pg public.fin_pagamentos_cartao;
  de uuid;
  novo uuid;
  parcs jsonb := '{}';
  assins jsonb := '{}';
begin
  select * into p from public.nos_passagens where id = p_id and grupo_id = eu.grupo_id and nos_passagens.de <> eu.id for update;
  if p.id is null then raise exception 'Estas compras não estão mais disponíveis.'; end if;
  select * into c from public.fin_contas where id = p_conta and user_id = eu.user_id and tipo = 'cartao_credito' and not de_terceiro
    and dia_fechamento is not null and dia_vencimento is not null;
  if c.id is null then raise exception 'Escolha um cartão seu, com fechamento e vencimento.'; end if;
  select m.user_id into de from public.hub_membros m where m.id = p.de;

  -- o que já foi pago vira pagamento do Nós, para quem aceita confirmar
  for pg in select * from public.fin_pagamentos_cartao where conta_id = p.conta_id loop
    insert into public.nos_acertos (grupo_id, de, para, registrado_por, valor, data)
    values (p.grupo_id, p.de, eu.id, p.de, pg.valor, pg.data) returning id into novo;
    if pg.conta_pagamento_id is not null then
      insert into public.fin_transferencias (user_id, origem_id, valor, data, observacao, nos_acerto_id)
      values (de, pg.conta_pagamento_id, pg.valor, pg.data, coalesce(pg.observacao, 'Acerto'), novo);
    end if;
    delete from public.fin_pagamentos_cartao where id = pg.id;
  end loop;

  -- a recorrente que tem alguma cobrança de fora fica inteira com quem oferece
  for a in select * from public.fin_assinaturas s where s.conta_id = p.conta_id
     and not exists (select 1 from public.fin_lancamentos x where x.assinatura_id = s.id and x.id = any (p.fora)) loop
    perform public.fin_gerar_assinaturas(a.id);
    select * into a from public.fin_assinaturas where id = a.id;
    insert into public.fin_assinaturas (user_id, conta_id, descricao, valor, dividida, dia, data_inicio, gerada_ate, cancelada_em, nos_de_quem)
    values (eu.user_id, c.id, a.descricao, a.valor, a.dividida, a.dia, a.data_inicio,
      -- já lançada até aqui: as cobranças são as que passam abaixo
      coalesce(a.gerada_ate, '9999-01-01'), a.cancelada_em, case when a.dividida then 'metade' else 'outro' end) returning id into novo;
    assins := assins || jsonb_build_object(a.id::text, novo);
  end loop;

  for l in select * from public.fin_lancamentos where conta_id = p.conta_id and fatura is not null and id <> all (p.fora)
     and (assinatura_id is null or assins ? assinatura_id::text) order by fatura, data_compra, created_at loop
    if l.parcelamento_id is not null and not parcs ? l.parcelamento_id::text then
      insert into public.fin_parcelamentos (user_id, descricao, modo, tipo, valor_total, num_parcelas, data_primeira, conta_id)
      select eu.user_id, x.descricao, x.modo, x.tipo, x.valor_total, x.num_parcelas, x.data_primeira, c.id
      from public.fin_parcelamentos x where x.id = l.parcelamento_id returning id into novo;
      parcs := parcs || jsonb_build_object(l.parcelamento_id::text, novo);
    end if;
    r := null;
    insert into public.fin_lancamentos (user_id, tipo, descricao, valor, valor_compra, data_compra, fatura, data_vencimento, conta_id,
      parcelamento_id, parcela_num, assinatura_id, competencia, nos_de_quem)
    values (eu.user_id, l.tipo, l.descricao, case when l.valor_compra is null then 0 else l.valor_compra - l.valor end, coalesce(l.valor_compra, l.valor),
      l.data_compra, l.fatura, l.data_vencimento, c.id, (parcs ->> l.parcelamento_id::text)::uuid, l.parcela_num,
      (assins ->> l.assinatura_id::text)::uuid, l.competencia, case when l.valor_compra is null then 'outro' else 'metade' end)
    returning * into r;
    if r.data_vencimento < public.fin_hoje() then r.data_pagamento := r.data_vencimento; end if;
    r := public.nos_cartao_gravar(r);
    update public.fin_lancamentos set nos_gasto_id = r.nos_gasto_id, valor = r.valor, valor_compra = r.valor_compra, data_pagamento = r.data_pagamento
    where id = r.id;
    -- a linha de quem ofereceu vira a cópia
    update public.fin_lancamentos set nos_gasto_id = r.nos_gasto_id, nos_espelho = true, nos_parcelas = (select g.num_parcelas from public.nos_gastos g where g.id = r.nos_gasto_id),
      nos_recorrente = r.assinatura_id is not null, conta_id = null, valor_compra = null, valor_pago = 0, data_pagamento = null,
      parcelamento_id = null, assinatura_id = null, competencia = null
    where id = l.id;
    perform public.nos_cartao_copiar(r);
  end loop;

  delete from public.fin_parcelamentos x where x.id in (select k::uuid from jsonb_object_keys(parcs) k)
    and not exists (select 1 from public.fin_lancamentos y where y.parcelamento_id = x.id);
  delete from public.fin_assinaturas x where x.id in (select k::uuid from jsonb_object_keys(assins) k);
  update public.fin_contas set ativo = false where id = p.conta_id
    and not exists (select 1 from public.fin_lancamentos y where y.conta_id = p.conta_id);
  delete from public.nos_passagens where id = p.id;
end $$;

-- ---------------------------------------------------------------- o financeiro sem cartão compartilhado

-- Volta a ser igual à 0003.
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

-- Volta a ser igual à 0003.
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

-- Igual à 0006, mais: na fatura, vai para o banco o valor cheio.
create or replace view public.fin_saldos with (security_invoker = true) as
select
  c.id as conta_id,
  c.saldo_inicial
    + coalesce(sum(case when l.tipo = 'entrada' then 1 else -1 end
        * case when l.fatura is not null and not c.de_terceiro then coalesce(l.valor_compra, l.valor) else l.valor end), 0)
    + coalesce((select sum(p.valor) from public.fin_pagamentos_cartao p where p.conta_id = c.id), 0)
    - coalesce((select sum(p.valor) from public.fin_pagamentos_cartao p where p.conta_pagamento_id = c.id), 0)
    + coalesce((select sum(case when m.tipo = 'resgatar' then m.valor else -m.valor end)
        from public.fin_cofrinho_movs m where m.conta_id = c.id), 0)
    + coalesce((select sum(t.valor) from public.fin_transferencias t where t.destino_id = c.id), 0)
    - coalesce((select sum(t.valor) from public.fin_transferencias t where t.origem_id = c.id), 0) as saldo
from public.fin_contas c
left join public.fin_lancamentos l on
  case
    when c.de_terceiro then l.conta_id = c.id and (l.assinatura_id is null or l.data_compra <= public.fin_hoje())
    when c.tipo = 'cartao_credito' then l.conta_id = c.id and l.data_pagamento is null
      and (l.assinatura_id is null or l.data_compra <= public.fin_hoje())
    else l.data_pagamento is not null and coalesce(l.conta_pagamento_id, l.conta_id) = c.id
  end
group by c.id, c.saldo_inicial;

-- Igual à 0011, mais: a fatura de cartão próprio tem o valor cheio a pagar.
create or replace function public.fin_email_linhas(p_user uuid, p_de date, p_ate date)
returns table (descricao text, tipo text, valor numeric, falta numeric, vencimento date, pago boolean, terceiro boolean, conta_id uuid, fatura date)
language sql stable security invoker set search_path = '' as $$
  select l.descricao, l.tipo, l.valor,
    case when l.data_pagamento is not null then 0
      when l.nos_gasto_id is not null then coalesce(l.valor_compra, 0)
      else l.valor end,
    l.data_vencimento, l.data_pagamento is not null, false, l.conta_id, null::date
  from public.fin_lancamentos l
  where l.user_id = p_user and l.fatura is null and l.data_vencimento between p_de and p_ate
  union all
  select 'Fatura ' || c.nome, case when sum(s.v) >= 0 then 'saida' else 'entrada' end, abs(sum(s.v)),
    coalesce(sum(s.falta) filter (where l.data_pagamento is null), 0),
    max(l.data_vencimento), bool_and(l.data_pagamento is not null), c.de_terceiro, c.id, l.fatura
  from public.fin_lancamentos l
  join public.fin_contas c on c.id = l.conta_id
  cross join lateral (select x.sinal * l.valor as v,
    case when c.de_terceiro then x.sinal * l.valor - l.valor_pago
      else x.sinal * coalesce(l.valor_compra, l.valor) end as falta
    from (select case when l.tipo = 'saida' then 1 else -1 end as sinal) x) s
  where l.user_id = p_user and l.fatura is not null and l.data_vencimento between p_de and p_ate
  group by c.id, c.nome, c.de_terceiro, l.fatura, (l.data_pagamento is not null and not c.de_terceiro)
$$;

-- Igual à 0011, mais as compras de cartão: a fatura de quem lançou continua cheia, porque é ele quem paga ao banco.
-- A outra pessoa fica com a parte que já tinha entrado no acerto; o que ainda ia entrar some para ela.
create or replace function public.hub_encerrar_grupo() returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.hub_membros := public.nos_exige_eu();
begin
  delete from public.fin_lancamentos l using public.nos_gastos g
  where l.nos_gasto_id = g.id and g.grupo_id = eu.grupo_id
    and case when g.cartao_nome is null then g.data_pagamento is null else l.nos_espelho and g.entra_em > public.fin_hoje() end;
  update public.fin_lancamentos l set nos_gasto_id = null, nos_de_quem = null, nos_espelho = false,
    valor_compra = case when g.cartao_nome is not null then l.valor_compra end,
    data_pagamento = case when l.nos_espelho then coalesce(l.data_pagamento, public.fin_hoje()) else l.data_pagamento end
  from public.nos_gastos g where l.nos_gasto_id = g.id and g.grupo_id = eu.grupo_id;
  update public.fin_transferencias t set nos_gasto_id = null
  from public.nos_gastos g where t.nos_gasto_id = g.id and g.grupo_id = eu.grupo_id;
  update public.fin_transferencias t set nos_acerto_id = null
  from public.nos_acertos a where t.nos_acerto_id = a.id and a.grupo_id = eu.grupo_id;
  update public.fin_assinaturas a set nos_de_quem = null from public.hub_membros m where m.user_id = a.user_id and m.grupo_id = eu.grupo_id;
  delete from public.nos_passagens where grupo_id = eu.grupo_id;
  update public.hub_membros set ativo = false where grupo_id = eu.grupo_id;
end $$;

-- ---------------------------------------------------------------- quem pode chamar o quê

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as nome, p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'nos\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.nome);
    if f.proname not in ('nos_exige_eu', 'nos_outro', 'nos_parte', 'nos_espelhar', 'nos_usar_conta', 'nos_acerto_conta',
      'nos_entra_em', 'nos_cartao_copiar', 'nos_cartao_apagou', 'nos_cartao_acompanhar') then
      execute format('grant execute on function %s to authenticated', f.nome);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- o que já foi lançado em cartão compartilhado

-- A compra do dono no próprio cartão já é igual à de agora: falta o nome do cartão e a parte da outra pessoa.
do $$
declare r public.fin_lancamentos;
begin
  if to_regclass('public.nos_cartoes') is null then return; end if; -- a 0016 já passou
  if exists (select 1 from public.nos_cartoes where ligado) then
    raise exception 'Há cartão compartilhado já ligado pela outra pessoa: converta as compras dele antes.';
  end if;
  update public.nos_gastos g set cartao_nome = c.nome
  from public.fin_lancamentos l join public.fin_contas c on c.id = l.conta_id
  where l.nos_gasto_id = g.id and not l.nos_espelho and l.nos_de_quem is not null and g.cartao_id is not null and g.cartao_nome is null;
  -- compra excluída, que ficou riscada: não tem mais lançamento
  update public.nos_gastos g set cartao_nome = k.nome from public.nos_cartoes k where k.id = g.cartao_id and g.cartao_nome is null;
  for r in select l.* from public.fin_lancamentos l join public.nos_gastos g on g.id = l.nos_gasto_id
    where g.cartao_id is not null and not l.nos_espelho and l.nos_de_quem is not null loop
    perform public.nos_cartao_copiar(r);
  end loop;
end $$;
