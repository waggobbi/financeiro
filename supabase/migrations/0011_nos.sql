-- Nós: o que é de duas pessoas. Gastos compartilhados, contas da casa e o acerto entre elas.
-- Pode rodar mais de uma vez. Depende da 0009, que liga as duas pessoas.
--
-- As tabelas fin_* continuam só do dono. O que os dois veem fica nas tabelas nos_*, que o site só lê:
-- toda gravação passa pelas funções deste arquivo. Cada gasto aparece também no financeiro de cada um:
--   fin_lancamentos    a parte da pessoa, que é o gasto dela no mês
--   fin_transferencias o que ela adiantou pela outra: sai da conta, mas não é gasto
-- Conta, categoria e observação ficam só ali, por isso a outra pessoa não as vê.

-- Conta que se repete todo mês. responsavel nulo = metade de cada um.
create table if not exists public.nos_contas_casa (
  id uuid primary key default gen_random_uuid(),
  grupo_id uuid not null references public.hub_grupos(id) on delete cascade,
  criado_por uuid not null references public.hub_membros(id),
  descricao text not null check (length(trim(descricao)) > 0),
  valor numeric(14,2) not null check (valor > 0),
  dia int not null check (dia between 1 and 31),
  data_inicio date not null,
  pago_por uuid not null references public.hub_membros(id),
  responsavel uuid references public.hub_membros(id),
  -- último mês (dia 1º) já lançado
  gerada_ate date,
  encerrada_em date,
  created_at timestamptz not null default now()
);
create index if not exists nos_casa_grupo on public.nos_contas_casa (grupo_id);

-- lancado_por = quem pode corrigir. data_pagamento nula = previsto, ainda não entra no acerto.
create table if not exists public.nos_gastos (
  id uuid primary key default gen_random_uuid(),
  grupo_id uuid not null references public.hub_grupos(id) on delete cascade,
  lancado_por uuid not null references public.hub_membros(id),
  pago_por uuid not null references public.hub_membros(id),
  responsavel uuid references public.hub_membros(id),
  descricao text not null check (length(trim(descricao)) > 0),
  valor numeric(14,2) not null check (valor > 0),
  data_vencimento date not null,
  data_pagamento date,
  conta_casa_id uuid references public.nos_contas_casa(id) on delete set null,
  competencia date,
  -- o que o outro precisa saber quando alguém corrige
  valor_anterior numeric(14,2),
  alterado_em timestamptz,
  apagado_em timestamptz,
  correcao text check (length(correcao) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists nos_gastos_grupo on public.nos_gastos (grupo_id, data_vencimento);
create unique index if not exists nos_gastos_casa on public.nos_gastos (conta_casa_id, competencia);

-- Pix ou dinheiro de um para o outro. Entra na soma na hora; quem não registrou confirma.
create table if not exists public.nos_acertos (
  id uuid primary key default gen_random_uuid(),
  grupo_id uuid not null references public.hub_grupos(id) on delete cascade,
  de uuid not null references public.hub_membros(id),
  para uuid not null references public.hub_membros(id),
  registrado_por uuid not null references public.hub_membros(id),
  valor numeric(14,2) not null check (valor > 0),
  data date not null,
  confirmado_em timestamptz,
  created_at timestamptz not null default now(),
  check (de <> para)
);
create index if not exists nos_acertos_grupo on public.nos_acertos (grupo_id, data);

-- Ligação com o financeiro de cada pessoa.
alter table public.fin_lancamentos
  add column if not exists nos_gasto_id uuid references public.nos_gastos(id) on delete cascade;
alter table public.fin_transferencias
  add column if not exists nos_gasto_id uuid references public.nos_gastos(id) on delete cascade,
  add column if not exists nos_acerto_id uuid references public.nos_acertos(id) on delete cascade;
create unique index if not exists fin_lanc_nos on public.fin_lancamentos (nos_gasto_id, user_id);
create unique index if not exists fin_transf_nos_gasto on public.fin_transferencias (nos_gasto_id, user_id);
create unique index if not exists fin_transf_nos_acerto on public.fin_transferencias (nos_acerto_id, user_id);

do $$
declare t text;
begin
  foreach t in array array['nos_contas_casa','nos_gastos','nos_acertos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "do grupo" on public.%I', t);
    execute format('create policy "do grupo" on public.%I for select to authenticated using (grupo_id = (select public.hub_meu_grupo()))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- regras internas

-- Quem não participa de um Nós para aqui.
create or replace function public.nos_exige_eu() returns public.hub_membros
language plpgsql stable security definer set search_path = '' as $$
declare m public.hub_membros;
begin
  select * into m from public.hub_membros where user_id = auth.uid() and ativo;
  if m.id is null then raise exception 'Ligue primeiro a sua conta à da outra pessoa.'; end if;
  return m;
end $$;

create or replace function public.nos_outro(p_eu public.hub_membros) returns uuid
language sql stable security definer set search_path = '' as $$
  select m.id from public.hub_membros m where m.grupo_id = p_eu.grupo_id and m.id <> p_eu.id
$$;

-- Parte de um membro. O centavo que sobra na metade fica com quem pagou.
create or replace function public.nos_parte(g public.nos_gastos, p_membro uuid) returns numeric
language sql immutable set search_path = '' as $$
  select case
    when g.responsavel is not null then case when g.responsavel = p_membro then g.valor else 0 end
    when g.pago_por = p_membro then round(g.valor / 2, 2)
    else g.valor - round(g.valor / 2, 2) end
$$;

-- Leva o gasto para o financeiro de cada um. Não mexe em categoria, observação nem etiquetas.
create or replace function public.nos_espelhar(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.nos_gastos;
  m public.hub_membros;
  parte numeric;
  pagou boolean;
begin
  select * into g from public.nos_gastos where id = p_id;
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

-- Conta de onde saiu o dinheiro de quem chama.
create or replace function public.nos_usar_conta(p_id uuid, p_conta uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_conta is not null and not exists (select 1 from public.fin_contas c
     where c.id = p_conta and c.user_id = auth.uid() and c.tipo <> 'cartao_credito') then
    raise exception 'conta inválida';
  end if;
  update public.fin_lancamentos set conta_id = p_conta
  where nos_gasto_id = p_id and user_id = auth.uid() and valor_compra is not null;
  update public.fin_transferencias set origem_id = p_conta where nos_gasto_id = p_id and user_id = auth.uid();
end $$;

-- O que veio do Nós só muda por lá. Categoria, etiquetas e observação são de cada um.
-- As funções daqui rodam como dono do banco, então o papel "authenticated" indica gravação direta.
create or replace function public.nos_protege() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  antes jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) else '{}' end;
  depois jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) else '{}' end;
  livres text[] := array['categoria_id', 'etiquetas'];
begin
  if current_user = 'authenticated'
     and coalesce(antes ->> 'nos_gasto_id', antes ->> 'nos_acerto_id', depois ->> 'nos_gasto_id', depois ->> 'nos_acerto_id') is not null then
    if tg_table_name = 'fin_lancamentos' then livres := livres || 'observacao'::text; end if;
    if tg_op <> 'UPDATE' or (antes - livres) is distinct from (depois - livres) then
      raise exception 'Isto faz parte do Nós. Mude por lá.';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists nos_protege on public.fin_lancamentos;
create trigger nos_protege before insert or update or delete on public.fin_lancamentos
  for each row execute function public.nos_protege();
drop trigger if exists nos_protege on public.fin_transferencias;
create trigger nos_protege before insert or update or delete on public.fin_transferencias
  for each row execute function public.nos_protege();

-- ---------------------------------------------------------------- gastos

-- Cria (p_id nulo) ou corrige um gasto. Quem lança é quem paga. p_de_quem: metade, eu ou outro.
create or replace function public.nos_salvar_gasto(
  p_id uuid, p_descricao text, p_valor numeric, p_vencimento date, p_pagamento date, p_de_quem text,
  p_conta uuid, p_categoria uuid, p_observacao text, p_etiquetas text[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  eu public.hub_membros := public.nos_exige_eu();
  g public.nos_gastos;
  resp uuid;
begin
  if p_de_quem is null or p_de_quem not in ('metade', 'eu', 'outro') then raise exception 'Diga de quem é o gasto.'; end if;
  if p_pagamento > public.fin_hoje() then raise exception 'A data do pagamento não pode ser futura.'; end if;
  resp := case p_de_quem when 'eu' then eu.id when 'outro' then public.nos_outro(eu) end;
  if p_id is null then
    insert into public.nos_gastos (grupo_id, lancado_por, pago_por, responsavel, descricao, valor, data_vencimento, data_pagamento)
    values (eu.grupo_id, eu.id, eu.id, resp, trim(p_descricao), p_valor, p_vencimento, p_pagamento)
    returning * into g;
  else
    select * into g from public.nos_gastos where id = p_id and grupo_id = eu.grupo_id and apagado_em is null for update;
    if g.id is null then raise exception 'Este gasto não existe mais.'; end if;
    if g.lancado_por <> eu.id then raise exception 'Só quem lançou pode corrigir. Use “Pedir correção”.'; end if;
    update public.nos_gastos set
      descricao = trim(p_descricao), valor = p_valor, data_vencimento = p_vencimento, data_pagamento = p_pagamento, responsavel = resp,
      valor_anterior = case when p_valor <> g.valor then g.valor else g.valor_anterior end,
      alterado_em = case when (trim(p_descricao), p_valor, p_vencimento, p_pagamento, resp)
        is distinct from (g.descricao, g.valor, g.data_vencimento, g.data_pagamento, g.responsavel) then now() else g.alterado_em end,
      correcao = null
    where id = p_id returning * into g;
  end if;
  perform public.nos_espelhar(g.id);
  if g.pago_por = eu.id then perform public.nos_usar_conta(g.id, p_conta); end if;
  update public.fin_lancamentos set categoria_id = p_categoria, observacao = nullif(trim(p_observacao), ''), etiquetas = coalesce(p_etiquetas, '{}')
  where nos_gasto_id = g.id and user_id = eu.user_id;
  return g.id;
end $$;

-- A linha fica, riscada, para o outro entender por que a soma mudou.
create or replace function public.nos_apagar_gasto(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare eu public.hub_membros := public.nos_exige_eu();
begin
  update public.nos_gastos set apagado_em = now(), correcao = null
  where id = p_id and grupo_id = eu.grupo_id and lancado_por = eu.id and apagado_em is null;
  if not found then raise exception 'Só quem lançou pode apagar. Use “Pedir correção”.'; end if;
  perform public.nos_espelhar(p_id);
end $$;

-- Marca como pago um gasto previsto. Quem paga passa a ser quem pode corrigir.
create or replace function public.nos_pagar(p_id uuid, p_valor numeric, p_data date, p_conta uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare eu public.hub_membros := public.nos_exige_eu();
begin
  if p_data is null or p_data > public.fin_hoje() then raise exception 'A data do pagamento não pode ser futura.'; end if;
  update public.nos_gastos set valor = p_valor, data_pagamento = p_data, pago_por = eu.id, lancado_por = eu.id
  where id = p_id and grupo_id = eu.grupo_id and data_pagamento is null and apagado_em is null;
  if not found then raise exception 'Esta conta já foi paga ou apagada. Recarregue a página.'; end if;
  perform public.nos_espelhar(p_id);
  perform public.nos_usar_conta(p_id, p_conta);
end $$;

create or replace function public.nos_desfazer_pagamento(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare eu public.hub_membros := public.nos_exige_eu();
begin
  update public.nos_gastos g set data_pagamento = null,
    pago_por = coalesce((select c.pago_por from public.nos_contas_casa c where c.id = g.conta_casa_id), g.pago_por),
    lancado_por = coalesce((select c.criado_por from public.nos_contas_casa c where c.id = g.conta_casa_id), g.lancado_por)
  where g.id = p_id and g.grupo_id = eu.grupo_id and g.lancado_por = eu.id and g.data_pagamento is not null and g.apagado_em is null;
  if not found then raise exception 'Só quem pagou pode desfazer.'; end if;
  perform public.nos_espelhar(p_id);
end $$;

-- Mensagem para quem lançou; vazia = resolvido ou desistiu.
create or replace function public.nos_pedir_correcao(p_id uuid, p_mensagem text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.hub_membros := public.nos_exige_eu();
  msg text := nullif(trim(p_mensagem), '');
begin
  update public.nos_gastos set correcao = msg
  where id = p_id and grupo_id = eu.grupo_id and apagado_em is null and (msg is null or lancado_por <> eu.id);
  if not found then raise exception 'Este gasto é seu: você mesmo pode corrigir.'; end if;
end $$;

-- ---------------------------------------------------------------- contas da casa

-- Lança os meses que faltam, até 12 meses à frente, como as compras recorrentes.
create or replace function public.nos_gerar() returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.nos_contas_casa;
  ate date := (date_trunc('month', public.fin_hoje()::timestamp) + interval '12 months')::date;
  novo uuid;
  mes date;
begin
  for c in select * from public.nos_contas_casa
    where grupo_id = public.hub_meu_grupo() and encerrada_em is null and (gerada_ate is null or gerada_ate < ate)
    order by id for update
  loop
    for mes in select m::date from generate_series(
      coalesce(c.gerada_ate + interval '1 month', date_trunc('month', c.data_inicio::timestamp)), ate, interval '1 month') m
    loop
      insert into public.nos_gastos (grupo_id, lancado_por, pago_por, responsavel, descricao, valor, data_vencimento, conta_casa_id, competencia)
      values (c.grupo_id, c.criado_por, c.pago_por, c.responsavel, c.descricao, c.valor, public.fin_dia_no_mes(mes, c.dia), c.id, mes)
      returning id into novo;
      perform public.nos_espelhar(novo);
    end loop;
    update public.nos_contas_casa set gerada_ate = ate where id = c.id;
  end loop;
end $$;

-- Cria (p_id nulo) ou muda uma conta da casa. Mudar vale para o que vence de hoje em diante e não foi pago.
create or replace function public.nos_salvar_conta_casa(
  p_id uuid, p_descricao text, p_valor numeric, p_primeiro date, p_dia int, p_eu_pago boolean, p_de_quem text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.hub_membros := public.nos_exige_eu();
  outro uuid := public.nos_outro(eu);
  paga uuid := case when p_eu_pago then eu.id else outro end;
  resp uuid := case p_de_quem when 'eu' then eu.id when 'outro' then outro end;
  c public.nos_contas_casa;
  x uuid;
begin
  if p_de_quem is null or p_de_quem not in ('metade', 'eu', 'outro') then raise exception 'Diga de quem é a conta.'; end if;
  if p_id is null then
    if p_primeiro is null or p_primeiro < public.fin_hoje() - 366 or p_primeiro > public.fin_hoje() + 366 then
      raise exception 'Confira a data do primeiro vencimento.';
    end if;
    insert into public.nos_contas_casa (grupo_id, criado_por, descricao, valor, dia, data_inicio, pago_por, responsavel)
    values (eu.grupo_id, eu.id, trim(p_descricao), p_valor, extract(day from p_primeiro), p_primeiro, paga, resp);
    perform public.nos_gerar();
    return;
  end if;
  update public.nos_contas_casa set descricao = trim(p_descricao), valor = p_valor, dia = p_dia, pago_por = paga, responsavel = resp
  where id = p_id and grupo_id = eu.grupo_id and criado_por = eu.id and encerrada_em is null returning * into c;
  if c.id is null then raise exception 'Só quem cadastrou a conta pode mudar.'; end if;
  for x in update public.nos_gastos set descricao = c.descricao, valor = c.valor, pago_por = paga, responsavel = resp,
      data_vencimento = public.fin_dia_no_mes(competencia, c.dia)
    where conta_casa_id = c.id and data_pagamento is null and apagado_em is null and data_vencimento >= public.fin_hoje()
    returning id
  loop perform public.nos_espelhar(x); end loop;
end $$;

-- Para de lançar e tira o que ainda ia vencer. O que venceu ou foi pago fica.
create or replace function public.nos_encerrar_conta_casa(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare eu public.hub_membros := public.nos_exige_eu();
begin
  update public.nos_contas_casa set encerrada_em = public.fin_hoje()
  where id = p_id and grupo_id = eu.grupo_id and criado_por = eu.id and encerrada_em is null;
  if not found then raise exception 'Só quem cadastrou a conta pode encerrar.'; end if;
  delete from public.nos_gastos where conta_casa_id = p_id and data_pagamento is null and data_vencimento >= public.fin_hoje();
end $$;

-- ---------------------------------------------------------------- acerto

create or replace function public.nos_acerto_conta(p_id uuid, p_conta uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.nos_acertos;
  eu uuid := public.hub_eu();
begin
  select * into a from public.nos_acertos where id = p_id;
  if p_conta is null then return; end if;
  if not exists (select 1 from public.fin_contas c where c.id = p_conta and c.user_id = auth.uid() and c.tipo <> 'cartao_credito') then
    raise exception 'conta inválida';
  end if;
  insert into public.fin_transferencias (user_id, origem_id, destino_id, valor, data, observacao, nos_acerto_id)
  values (auth.uid(), case when a.de = eu then p_conta end, case when a.para = eu then p_conta end, a.valor, a.data, 'Acerto', a.id);
end $$;

-- p_recebi: falso = eu paguei ao outro; verdadeiro = o outro me pagou.
create or replace function public.nos_registrar_acerto(p_recebi boolean, p_valor numeric, p_data date, p_conta uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.hub_membros := public.nos_exige_eu();
  outro uuid := public.nos_outro(eu);
  novo uuid;
begin
  if p_recebi is null or p_data is null or p_data > public.fin_hoje() then raise exception 'A data não pode ser futura.'; end if;
  insert into public.nos_acertos (grupo_id, de, para, registrado_por, valor, data)
  values (eu.grupo_id, case when p_recebi then outro else eu.id end, case when p_recebi then eu.id else outro end, eu.id, p_valor, p_data)
  returning id into novo;
  perform public.nos_acerto_conta(novo, p_conta);
end $$;

create or replace function public.nos_confirmar_acerto(p_id uuid, p_conta uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare eu public.hub_membros := public.nos_exige_eu();
begin
  update public.nos_acertos set confirmado_em = now()
  where id = p_id and grupo_id = eu.grupo_id and registrado_por <> eu.id and confirmado_em is null;
  if not found then raise exception 'Este pagamento já foi confirmado ou apagado. Recarregue a página.'; end if;
  perform public.nos_acerto_conta(p_id, p_conta);
end $$;

-- Quem registrou apaga; o outro só enquanto não confirmou.
create or replace function public.nos_apagar_acerto(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare eu public.hub_membros := public.nos_exige_eu();
begin
  delete from public.nos_acertos
  where id = p_id and grupo_id = eu.grupo_id and (registrado_por = eu.id or confirmado_em is null);
  if not found then raise exception 'Só quem registrou pode apagar um pagamento confirmado.'; end if;
end $$;

-- ---------------------------------------------------------------- parar de compartilhar

-- Igual à 0009, mas antes cada um fica com a própria parte, como lançamento comum.
-- O que ainda não foi pago some.
create or replace function public.hub_encerrar_grupo() returns void
language plpgsql security definer set search_path = '' as $$
declare eu public.hub_membros := public.nos_exige_eu();
begin
  delete from public.fin_lancamentos l using public.nos_gastos g
  where l.nos_gasto_id = g.id and g.grupo_id = eu.grupo_id and g.data_pagamento is null;
  update public.fin_lancamentos l set nos_gasto_id = null, valor_compra = null
  from public.nos_gastos g where l.nos_gasto_id = g.id and g.grupo_id = eu.grupo_id;
  update public.fin_transferencias t set nos_gasto_id = null
  from public.nos_gastos g where t.nos_gasto_id = g.id and g.grupo_id = eu.grupo_id;
  update public.fin_transferencias t set nos_acerto_id = null
  from public.nos_acertos a where t.nos_acerto_id = a.id and a.grupo_id = eu.grupo_id;
  update public.hub_membros set ativo = false where grupo_id = eu.grupo_id;
end $$;

-- ---------------------------------------------------------------- quem pode chamar o quê

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as nome, p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'nos\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.nome);
    if f.proname not in ('nos_exige_eu', 'nos_outro', 'nos_parte', 'nos_espelhar', 'nos_usar_conta', 'nos_acerto_conta') then
      execute format('grant execute on function %s to authenticated', f.nome);
    end if;
  end loop;
end $$;

-- Igual à 0007, mais o Nós: quem paga a conta vê o valor cheio a pagar, e o outro não tem nada a pagar ao banco.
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
    coalesce(sum(s.v - l.valor_pago) filter (where l.data_pagamento is null), 0),
    max(l.data_vencimento), bool_and(l.data_pagamento is not null), c.de_terceiro, c.id, l.fatura
  from public.fin_lancamentos l
  join public.fin_contas c on c.id = l.conta_id
  cross join lateral (select case when l.tipo = 'saida' then l.valor else -l.valor end as v) s
  where l.user_id = p_user and l.fatura is not null and l.data_vencimento between p_de and p_ate
  group by c.id, c.nome, c.de_terceiro, l.fatura, (l.data_pagamento is not null and not c.de_terceiro)
$$;
