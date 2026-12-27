-- Cartões dos dois: um é dono do cartão e paga a fatura ao banco; os dois lançam compras nele.
-- Pode rodar mais de uma vez. Depende da 0011. Se rodar de novo alguma anterior, rode esta em seguida.
--
-- A compra mora no financeiro de quem lançou, com as telas de sempre. nos_de_quem diz de quem ela é
-- (nulo = privada). A partir daí o banco faz sozinho:
--   nos_gastos       o que os dois veem; a parte de quem não é dono entra no acerto
--   nos_espelho      cópia da compra no financeiro do outro, que ele não corrige
-- O dono tem um cartão comum; o outro, um cartão de_terceiro. Os dois guardam o mesmo nos_cartao_id.

create table if not exists public.nos_cartoes (
  id uuid primary key default gen_random_uuid(),
  grupo_id uuid not null references public.hub_grupos(id) on delete cascade,
  dono uuid not null references public.hub_membros(id),
  nome text not null,
  cor text not null,
  dia_fechamento int not null,
  dia_vencimento int not null,
  -- aberto = o outro vê todas as compras e o limite
  aberto boolean not null default false,
  limite numeric(14,2),
  -- falso = não recebe compra nova; o que já foi lançado continua valendo
  ativo boolean not null default true,
  -- o outro já escolheu qual cartão dele corresponde a este
  ligado boolean not null default false,
  created_at timestamptz not null default now(),
  check (aberto or limite is null)
);
create index if not exists nos_cartoes_grupo on public.nos_cartoes (grupo_id);
alter table public.nos_cartoes enable row level security;
revoke all on public.nos_cartoes from anon, authenticated;
grant select on public.nos_cartoes to authenticated;
drop policy if exists "do grupo" on public.nos_cartoes;
create policy "do grupo" on public.nos_cartoes for select to authenticated using (grupo_id = (select public.hub_meu_grupo()));

alter table public.nos_gastos
  add column if not exists cartao_id uuid references public.nos_cartoes(id) on delete cascade,
  add column if not exists fatura date,
  add column if not exists data_compra date,
  add column if not exists parcela_num int,
  add column if not exists num_parcelas int,
  add column if not exists recorrente boolean not null default false,
  add column if not exists estorno boolean not null default false,
  add column if not exists conferido boolean not null default false,
  -- parte de quem não é dono do cartão; o resto é do dono
  add column if not exists parte_outro numeric(14,2),
  -- dia em que entra no acerto: a compra do mês, na data dela; a parcela, quando abre a fatura
  add column if not exists entra_em date;
create index if not exists nos_gastos_cartao on public.nos_gastos (cartao_id);

alter table public.fin_contas add column if not exists nos_cartao_id uuid references public.nos_cartoes(id) on delete set null;
create unique index if not exists fin_contas_nos on public.fin_contas (nos_cartao_id, user_id);
alter table public.fin_assinaturas add column if not exists nos_de_quem text check (nos_de_quem in ('metade', 'eu', 'outro'));
alter table public.fin_lancamentos
  add column if not exists nos_de_quem text check (nos_de_quem in ('metade', 'eu', 'outro')),
  add column if not exists nos_espelho boolean not null default false,
  -- só na cópia, que não tem parcelamento nem compra recorrente próprios
  add column if not exists nos_compra uuid,
  add column if not exists nos_parcelas int,
  add column if not exists nos_recorrente boolean not null default false;
-- compra que é toda do outro: a minha parte é zero, mas ela está na fatura
alter table public.fin_lancamentos drop constraint if exists fin_lancamentos_valor_check;
alter table public.fin_lancamentos add constraint fin_lancamentos_valor_check
  check (valor > 0 or (valor = 0 and valor_compra is not null and fatura is not null));

-- ---------------------------------------------------------------- regras internas

-- O cartão de um dos dois que corresponde a um cartão compartilhado.
create or replace function public.nos_conta_de(p_cartao uuid, p_membro uuid) returns public.fin_contas
language sql stable security definer set search_path = '' as $$
  select c from public.fin_contas c join public.hub_membros m on m.user_id = c.user_id
  where c.nos_cartao_id = p_cartao and m.id = p_membro
$$;

create or replace function public.nos_entra_em(p_conta_dono uuid, p_fatura date, p_compra date, p_recorrente boolean) returns date
language sql stable security definer set search_path = '' as $$
  select case when p_recorrente or p_compra <= f.antes or p_compra > f.fecha then f.antes + 1 else p_compra end
  from (select public.fin_fechamento(p_conta_dono, (p_fatura - interval '1 month')::date) as antes,
    public.fin_fechamento(p_conta_dono, p_fatura) as fecha) f
$$;

-- Grava em nos_gastos a compra de quem lançou e devolve a linha com a parte certa.
create or replace function public.nos_cartao_gravar(r public.fin_lancamentos) returns public.fin_lancamentos
language plpgsql security definer set search_path = '' as $$
declare
  eu public.hub_membros;
  outro uuid;
  k public.nos_cartoes;
  g public.nos_gastos;
  sou_dono boolean;
  cheio numeric := coalesce(r.valor_compra, r.valor);
  novo uuid := coalesce(r.nos_gasto_id, gen_random_uuid());
  parte numeric;
  resp uuid;
begin
  if r.user_id is distinct from auth.uid() then raise exception 'lançamento inválido'; end if;
  select * into eu from public.hub_membros where user_id = auth.uid() and ativo;
  select kk.* into k from public.nos_cartoes kk join public.fin_contas c on c.nos_cartao_id = kk.id
    where c.id = r.conta_id and c.user_id = r.user_id and kk.grupo_id = eu.grupo_id;
  sou_dono := k.dono = eu.id;

  -- compra nova: a de quem não é dono é sempre vista pelo dono, e com o cartão aberto tudo é visto
  if k.id is not null and r.nos_de_quem is null and r.fatura is not null then
    if not sou_dono and r.nos_gasto_id is null and not exists (select 1 from public.fin_lancamentos l where l.id = r.id)
       and not exists (select 1 from public.fin_assinaturas a where a.id = r.assinatura_id and a.nos_de_quem is null) then
      r.nos_de_quem := case when r.valor_compra is null then 'eu' else 'metade' end;
    elsif sou_dono and k.aberto then
      r.nos_de_quem := 'eu';
    end if;
  end if;

  if k.id is null or r.nos_de_quem is null or r.fatura is null then
    -- deixou de ser dos dois; o gasto sai em nos_cartao_depois
    if r.nos_gasto_id is not null then
      if k.id is null or sou_dono then r.valor := cheio; r.valor_compra := null; end if;
      r.nos_gasto_id := null;
    end if;
    r.nos_de_quem := null;
    return r;
  end if;
  if not k.ativo and r.nos_gasto_id is null and r.assinatura_id is null then
    raise exception 'Este cartão não é mais compartilhado.';
  end if;

  if r.nos_gasto_id is not null then
    select * into g from public.nos_gastos where id = r.nos_gasto_id for update;
    if g.lancado_por is distinct from eu.id or g.cartao_id is null then raise exception 'Só quem lançou pode corrigir. Use “Pedir correção”.'; end if;
  end if;
  -- só o dono paga a fatura
  if not sou_dono then r.data_pagamento := g.data_pagamento; r.conta_pagamento_id := null; r.valor_pago := 0; end if;

  if r.nos_de_quem = 'eu' then r.valor := cheio; r.valor_compra := null;
  elsif r.nos_de_quem = 'outro' then r.valor := 0; r.valor_compra := cheio;
  else
    -- a metade vem do site; em parcela de valor ímpar ela pode variar um centavo
    if r.valor_compra is null or abs(r.valor * 2 - cheio) > 0.02 then r.valor := round(cheio / 2, 2); end if;
    r.valor_compra := cheio;
  end if;
  select m.id into outro from public.hub_membros m where m.grupo_id = eu.grupo_id and m.id <> eu.id;
  parte := case when sou_dono then cheio - r.valor else r.valor end;
  resp := case r.nos_de_quem when 'eu' then eu.id when 'outro' then outro end;

  insert into public.nos_gastos as n (id, grupo_id, lancado_por, pago_por, responsavel, descricao, valor, data_vencimento, data_pagamento,
    cartao_id, fatura, data_compra, parcela_num, num_parcelas, recorrente, estorno, conferido, parte_outro, entra_em)
  values (novo, eu.grupo_id, eu.id, k.dono, resp, trim(r.descricao), cheio, r.data_vencimento, r.data_pagamento,
    k.id, r.fatura, r.data_compra, r.parcela_num, (select p.num_parcelas from public.fin_parcelamentos p where p.id = r.parcelamento_id),
    r.assinatura_id is not null, r.tipo = 'entrada', r.conferido, parte,
    public.nos_entra_em((public.nos_conta_de(k.id, k.dono)).id, r.fatura, r.data_compra, r.assinatura_id is not null))
  on conflict (id) do update set responsavel = excluded.responsavel, descricao = excluded.descricao, valor = excluded.valor,
    data_vencimento = excluded.data_vencimento, data_pagamento = excluded.data_pagamento, cartao_id = excluded.cartao_id,
    fatura = excluded.fatura, data_compra = excluded.data_compra, estorno = excluded.estorno, conferido = excluded.conferido,
    parte_outro = excluded.parte_outro, entra_em = excluded.entra_em,
    valor_anterior = case when excluded.valor <> n.valor then n.valor else n.valor_anterior end,
    alterado_em = case when (excluded.descricao, excluded.valor, excluded.responsavel, excluded.estorno)
      is distinct from (n.descricao, n.valor, n.responsavel, n.estorno) then now() else n.alterado_em end,
    correcao = case when (excluded.descricao, excluded.valor, excluded.responsavel, excluded.estorno, excluded.data_compra, excluded.fatura)
      is distinct from (n.descricao, n.valor, n.responsavel, n.estorno, n.data_compra, n.fatura) then null else n.correcao end;
  r.nos_gasto_id := novo;
  return r;
end $$;

-- Leva a compra de quem lançou para o financeiro do outro; ou, se quem mudou foi o outro, traz de volta
-- só o que ele pode mudar: a conferência e, sendo o dono, a fatura e o pagamento dela.
create or replace function public.nos_cartao_copiar(r public.fin_lancamentos) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.nos_gastos;
  eu uuid;
  outro public.hub_membros;
  c public.fin_contas;
begin
  select * into g from public.nos_gastos where id = r.nos_gasto_id;
  if g.id is null or g.cartao_id is null then return; end if;
  select m.id into eu from public.hub_membros m where m.grupo_id = g.grupo_id and m.user_id = r.user_id;
  select * into outro from public.hub_membros m where m.grupo_id = g.grupo_id and m.id <> eu;

  if r.nos_espelho then
    if g.pago_por = eu then
      update public.nos_gastos set data_pagamento = r.data_pagamento, fatura = r.fatura, data_vencimento = r.data_vencimento, conferido = r.conferido,
        entra_em = public.nos_entra_em(r.conta_id, r.fatura, r.data_compra, recorrente)
      where id = g.id;
    else
      update public.nos_gastos set conferido = r.conferido where id = g.id;
    end if;
    select * into g from public.nos_gastos where id = g.id;
    update public.fin_lancamentos set data_pagamento = g.data_pagamento, fatura = g.fatura, data_vencimento = g.data_vencimento, conferido = g.conferido
    where nos_gasto_id = g.id and not nos_espelho
      and (data_pagamento, fatura, data_vencimento, conferido) is distinct from (g.data_pagamento, g.fatura, g.data_vencimento, g.conferido);
    return;
  end if;

  c := public.nos_conta_de(g.cartao_id, outro.id);
  if c.id is null then return; end if; -- o outro ainda não ligou o cartão
  insert into public.fin_lancamentos as l (user_id, tipo, descricao, valor, valor_compra, data_compra, fatura, data_vencimento, data_pagamento,
    conta_id, parcela_num, conferido, nos_gasto_id, nos_espelho, nos_de_quem, nos_compra, nos_parcelas, nos_recorrente)
  values (outro.user_id, r.tipo, g.descricao, g.valor - r.valor, case when r.valor > 0 then g.valor end, r.data_compra, r.fatura, r.data_vencimento, r.data_pagamento,
    c.id, r.parcela_num, r.conferido, g.id, true, case r.nos_de_quem when 'eu' then 'outro' when 'outro' then 'eu' else 'metade' end,
    r.parcelamento_id, g.num_parcelas, g.recorrente)
  on conflict (nos_gasto_id, user_id) do update set tipo = excluded.tipo, descricao = excluded.descricao, valor = excluded.valor,
    valor_compra = excluded.valor_compra, data_compra = excluded.data_compra, fatura = excluded.fatura, data_vencimento = excluded.data_vencimento,
    data_pagamento = excluded.data_pagamento, conta_id = excluded.conta_id, conferido = excluded.conferido, nos_de_quem = excluded.nos_de_quem;
end $$;

-- A compra foi excluída. Se já contava no acerto, fica riscada, para o outro entender por que a soma mudou.
create or replace function public.nos_cartao_apagou(r public.fin_lancamentos) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- usuário excluído do hub: o histórico do outro fica
  if not exists (select 1 from auth.users u where u.id = r.user_id) then return; end if;
  update public.nos_gastos set apagado_em = now(), correcao = null
  where id = r.nos_gasto_id and entra_em <= public.fin_hoje() and parte_outro > 0;
  if found then delete from public.fin_lancamentos where nos_gasto_id = r.nos_gasto_id;
  else delete from public.nos_gastos where id = r.nos_gasto_id; end if;
end $$;

-- O que os gatilhos chamam. Relê a linha no banco, então não adianta chamar com dados inventados.
create or replace function public.nos_cartao_levar(p_lancamento uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.fin_lancamentos;
begin
  select * into r from public.fin_lancamentos where id = p_lancamento and user_id = auth.uid() and nos_gasto_id is not null and nos_de_quem is not null;
  if r.id is not null then perform public.nos_cartao_copiar(r); end if;
end $$;

create or replace function public.nos_apagar_solto(p_gasto uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.nos_gastos g where g.id = p_gasto
    and g.lancado_por in (select m.id from public.hub_membros m where m.user_id = auth.uid())
    and not exists (select 1 from public.fin_lancamentos l where l.nos_gasto_id = g.id and not l.nos_espelho)
$$;

-- Igual à 0011 para o que veio pronto do Nós. Em cartão dos dois, quem lançou muda à vontade; o outro, só o que é dele.
-- As funções daqui rodam como dono do banco, então o papel "authenticated" indica gravação direta.
create or replace function public.nos_protege_lanc() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  livres text[] := array['categoria_id', 'etiquetas', 'observacao'];
begin
  if current_user <> 'authenticated' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'INSERT' then
    if new.nos_gasto_id is not null or new.nos_espelho or new.nos_compra is not null then raise exception 'Isto faz parte do Nós. Mude por lá.'; end if;
  elsif old.nos_gasto_id is not null and (old.nos_espelho or old.nos_de_quem is null) then
    if old.nos_espelho then
      livres := livres || array['conferido'];
      if exists (select 1 from public.fin_contas c where c.id = old.conta_id and not c.de_terceiro) then
        livres := livres || array['data_pagamento', 'conta_pagamento_id', 'fatura', 'data_vencimento'];
      end if;
    end if;
    if tg_op = 'DELETE' or (to_jsonb(new) - livres) is distinct from (to_jsonb(old) - livres) then
      raise exception 'Isto faz parte do Nós. Só quem lançou pode corrigir.';
    end if;
    return new;
  elsif tg_op = 'UPDATE' and (new.nos_gasto_id, new.nos_espelho, new.nos_compra) is distinct from (old.nos_gasto_id, old.nos_espelho, old.nos_compra) then
    raise exception 'Isto faz parte do Nós. Mude por lá.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.nos_gasto_id is null and new.nos_de_quem is null and not exists
     (select 1 from public.fin_contas c where c.id = new.conta_id and c.nos_cartao_id is not null) then
    return new;
  end if;
  return public.nos_cartao_gravar(new);
end $$;
drop trigger if exists nos_protege on public.fin_lancamentos;
create trigger nos_protege before insert or update or delete on public.fin_lancamentos
  for each row execute function public.nos_protege_lanc();

create or replace function public.nos_cartao_depois() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.nos_cartao_apagou(old);
  return null;
end $$;
drop trigger if exists nos_cartao_depois on public.fin_lancamentos;
create trigger nos_cartao_depois after delete on public.fin_lancamentos
  for each row when (old.nos_gasto_id is not null and old.nos_de_quem is not null and not old.nos_espelho) execute function public.nos_cartao_depois();

create or replace function public.nos_cartao_mudou() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return null; end if;
  if new.nos_gasto_id is not null and new.nos_de_quem is not null then
    perform public.nos_cartao_levar(new.id);
  elsif tg_op = 'UPDATE' then
    if old.nos_gasto_id is not null and new.nos_gasto_id is null then perform public.nos_apagar_solto(old.nos_gasto_id); end if;
  end if;
  return null;
end $$;
drop trigger if exists nos_cartao_mudou on public.fin_lancamentos;
create trigger nos_cartao_mudou after insert or update on public.fin_lancamentos
  for each row execute function public.nos_cartao_mudou();

-- O cartão em si: o dono manda nos dias e no fechamento, e o do outro acompanha.
create or replace function public.nos_protege_conta() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'INSERT' then
    if new.nos_cartao_id is not null then raise exception 'cartão inválido'; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.nos_cartao_id is not null then raise exception 'Este cartão faz parte do Nós e não pode ser excluído. Para parar de usar, desmarque “Em uso”.'; end if;
    return old;
  end if;
  if new.nos_cartao_id is distinct from old.nos_cartao_id then raise exception 'cartão inválido'; end if;
  if old.nos_cartao_id is not null and ((new.tipo, new.de_terceiro, new.saldo_inicial) is distinct from (old.tipo, old.de_terceiro, old.saldo_inicial)
     or new.dia_fechamento is null or new.dia_vencimento is null
     or (old.de_terceiro and (new.dia_fechamento, new.dia_vencimento, new.limite) is distinct from (old.dia_fechamento, old.dia_vencimento, old.limite))) then
    raise exception 'Este cartão faz parte do Nós. Só o dono muda os dias e o limite.';
  end if;
  return new;
end $$;
drop trigger if exists nos_protege_conta on public.fin_contas;
create trigger nos_protege_conta before insert or update or delete on public.fin_contas
  for each row execute function public.nos_protege_conta();

-- Leva dias, limite e fechamentos do dono para o cartão do outro, e refaz a data em que cada compra entra no acerto.
create or replace function public.nos_cartao_acompanhar(p_cartao uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  k public.nos_cartoes;
  d public.fin_contas;
  o public.fin_contas;
begin
  select * into k from public.nos_cartoes where id = p_cartao;
  d := public.nos_conta_de(p_cartao, k.dono);
  if d.id is null then return; end if;
  update public.nos_cartoes set nome = d.nome, cor = d.cor, dia_fechamento = d.dia_fechamento, dia_vencimento = d.dia_vencimento,
    limite = case when aberto then d.limite end where id = p_cartao returning * into k;
  select c.* into o from public.fin_contas c where c.nos_cartao_id = p_cartao and c.id <> d.id;
  if o.id is not null then
    delete from public.fin_faturas f where f.conta_id = o.id
      and not exists (select 1 from public.fin_faturas x where x.conta_id = d.id and x.fatura = f.fatura);
    insert into public.fin_faturas (user_id, conta_id, fatura, data_fechamento)
    select o.user_id, o.id, f.fatura, f.data_fechamento from public.fin_faturas f where f.conta_id = d.id
    on conflict (conta_id, fatura) do update set data_fechamento = excluded.data_fechamento;
    update public.fin_contas set dia_fechamento = k.dia_fechamento, dia_vencimento = k.dia_vencimento, limite = k.limite
    where id = o.id and (dia_fechamento, dia_vencimento, limite) is distinct from (k.dia_fechamento, k.dia_vencimento, k.limite);
  end if;
  update public.nos_gastos g set entra_em = x.quando
  from (select n.id, public.nos_entra_em(d.id, n.fatura, n.data_compra, n.recorrente) as quando from public.nos_gastos n where n.cartao_id = p_cartao) x
  where g.id = x.id and g.entra_em is distinct from x.quando;
end $$;

create or replace function public.nos_conta_mudou() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not new.de_terceiro then perform public.nos_cartao_acompanhar(new.nos_cartao_id); end if;
  return null;
end $$;
drop trigger if exists nos_conta_mudou on public.fin_contas;
create trigger nos_conta_mudou after update on public.fin_contas
  for each row when (new.nos_cartao_id is not null) execute function public.nos_conta_mudou();

create or replace function public.nos_fatura_mudou() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c public.fin_contas;
begin
  select * into c from public.fin_contas where id = case when tg_op = 'DELETE' then old.conta_id else new.conta_id end;
  if c.nos_cartao_id is not null and not c.de_terceiro then perform public.nos_cartao_acompanhar(c.nos_cartao_id); end if;
  return null;
end $$;
drop trigger if exists nos_fatura_mudou on public.fin_faturas;
create trigger nos_fatura_mudou after insert or update or delete on public.fin_faturas
  for each row execute function public.nos_fatura_mudou();

create or replace function public.nos_protege_fatura() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if current_user = 'authenticated' and exists (select 1 from public.fin_contas c
     where c.id = case when tg_op = 'DELETE' then old.conta_id else new.conta_id end and c.nos_cartao_id is not null and c.de_terceiro) then
    raise exception 'Só o dono do cartão muda o fechamento.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists nos_protege_fatura on public.fin_faturas;
create trigger nos_protege_fatura before insert or update or delete on public.fin_faturas
  for each row execute function public.nos_protege_fatura();

-- Em cartão dos dois a dívida é uma só, a do Nós: não se registra pagamento por cartão.
create or replace function public.nos_protege_pagamento() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from public.fin_contas c where c.id = new.conta_id and c.nos_cartao_id is not null) then
    raise exception 'Este cartão entra na soma do Nós. Registre o pagamento por lá.';
  end if;
  return new;
end $$;
drop trigger if exists nos_protege_pagamento on public.fin_pagamentos_cartao;
create trigger nos_protege_pagamento before insert or update on public.fin_pagamentos_cartao
  for each row execute function public.nos_protege_pagamento();

-- ---------------------------------------------------------------- o que o site chama

create or replace function public.nos_cartao_criar(p_conta uuid, p_aberto boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.hub_membros := public.nos_exige_eu();
  c public.fin_contas;
  novo uuid;
begin
  select * into c from public.fin_contas where id = p_conta and user_id = auth.uid() for update;
  if c.id is null or c.tipo <> 'cartao_credito' or c.de_terceiro or c.dia_fechamento is null or c.dia_vencimento is null then
    raise exception 'Só dá para compartilhar um cartão seu, com fechamento e vencimento.';
  end if;
  if c.nos_cartao_id is null then
    insert into public.nos_cartoes (grupo_id, dono, nome, cor, dia_fechamento, dia_vencimento)
    values (eu.grupo_id, eu.id, c.nome, c.cor, c.dia_fechamento, c.dia_vencimento) returning id into novo;
    update public.fin_contas set nos_cartao_id = novo where id = c.id;
  else
    novo := c.nos_cartao_id;
  end if;
  update public.nos_cartoes set aberto = coalesce(p_aberto, false), ativo = true, limite = case when p_aberto then c.limite end where id = novo;
  perform public.nos_cartao_acompanhar(novo);
end $$;

-- Compartilha um cartão meu, ou muda o quanto dele o outro vê.
create or replace function public.nos_compartilhar_cartao(p_conta uuid, p_aberto boolean) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform public.nos_cartao_criar(p_conta, p_aberto);
  if p_aberto then
    update public.fin_lancamentos set nos_de_quem = 'eu' where conta_id = p_conta and nos_gasto_id is null and fatura is not null;
  else
    update public.fin_lancamentos set nos_de_quem = null where conta_id = p_conta and nos_de_quem = 'eu' and not nos_espelho;
    update public.fin_assinaturas set nos_de_quem = null where conta_id = p_conta and nos_de_quem = 'eu';
  end if;
end $$;

-- Não recebe mais compra nova. As que já existem continuam no acerto, inclusive as parcelas.
create or replace function public.nos_cartao_fechar(p_conta uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare k uuid;
begin
  select c.nos_cartao_id into k from public.fin_contas c join public.nos_cartoes n on n.id = c.nos_cartao_id
    join public.hub_membros m on m.id = n.dono and m.user_id = auth.uid() and m.ativo
  where c.id = p_conta and c.user_id = auth.uid();
  if k is null then raise exception 'Só o dono do cartão pode parar de compartilhar.'; end if;
  if exists (select 1 from public.nos_gastos where cartao_id = k) then
    update public.nos_cartoes set ativo = false where id = k;
  else
    delete from public.nos_cartoes where id = k;
  end if;
end $$;
create or replace function public.nos_parar_cartao(p_conta uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform public.nos_compartilhar_cartao(p_conta, false);
  perform public.nos_cartao_fechar(p_conta);
end $$;

-- Quem não é dono diz a qual cartão seu este corresponde (nulo = cria um). p_fora = compras que ficam
-- só com ele. O valor que ele deve não muda: cada parte vai para o acerto como está.
create or replace function public.nos_ligar_cartao(p_cartao uuid, p_conta uuid, p_fora uuid[] default '{}') returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.hub_membros := public.nos_exige_eu();
  k public.nos_cartoes;
  d public.fin_contas;
  c public.fin_contas;
  r public.fin_lancamentos;
  p public.fin_pagamentos_cartao;
  g public.nos_gastos;
  novo uuid;
begin
  select * into k from public.nos_cartoes where id = p_cartao and grupo_id = eu.grupo_id and dono <> eu.id and ativo for update;
  if k.id is null then raise exception 'Este cartão não está mais compartilhado.'; end if;
  if k.ligado then raise exception 'Você já ligou este cartão.'; end if;
  d := public.nos_conta_de(k.id, k.dono);

  if p_conta is null then
    insert into public.fin_contas (user_id, nome, tipo, cor, dia_fechamento, dia_vencimento, limite, de_terceiro)
    values (eu.user_id, k.nome, 'cartao_credito', k.cor, k.dia_fechamento, k.dia_vencimento, k.limite, true) returning * into c;
  else
    select * into c from public.fin_contas where id = p_conta and user_id = eu.user_id for update;
    if c.id is null or not c.de_terceiro or c.nos_cartao_id is not null then raise exception 'Escolha um cartão de outra pessoa que ainda não esteja ligado.'; end if;
    if c.saldo_inicial <> 0 then raise exception 'Este cartão tem uma dívida anterior sem compras. Lance essa dívida como um gasto no Nós, zere o campo no cartão e tente de novo.'; end if;
    -- o que já foi pago vira pagamento do Nós, para o dono confirmar
    for p in select * from public.fin_pagamentos_cartao where conta_id = c.id loop
      insert into public.nos_acertos (grupo_id, de, para, registrado_por, valor, data)
      values (k.grupo_id, eu.id, k.dono, eu.id, p.valor, p.data) returning id into novo;
      if p.conta_pagamento_id is not null then
        insert into public.fin_transferencias (user_id, origem_id, valor, data, observacao, nos_acerto_id)
        values (eu.user_id, p.conta_pagamento_id, p.valor, p.data, coalesce(p.observacao, 'Acerto'), novo);
      end if;
      delete from public.fin_pagamentos_cartao where id = p.id;
    end loop;
    -- fechamento que só ele tinha registrado
    insert into public.fin_faturas (user_id, conta_id, fatura, data_fechamento)
    select d.user_id, d.id, f.fatura, f.data_fechamento from public.fin_faturas f where f.conta_id = c.id
    on conflict (conta_id, fatura) do nothing;
  end if;

  update public.fin_contas set nos_cartao_id = k.id where id = c.id;
  update public.nos_cartoes set ligado = true where id = k.id;
  perform public.nos_cartao_acompanhar(k.id);

  -- as minhas compras passam a ser dos dois
  update public.fin_lancamentos set valor_pago = 0, data_pagamento = null where conta_id = c.id;
  update public.fin_assinaturas set nos_de_quem = case when dividida then 'metade' else 'eu' end
  where conta_id = c.id and not exists (select 1 from public.fin_lancamentos l where l.assinatura_id = fin_assinaturas.id and l.id = any (p_fora));
  for r in select * from public.fin_lancamentos where conta_id = c.id and fatura is not null and id <> all (coalesce(p_fora, '{}')) loop
    r.nos_de_quem := case when r.valor_compra is null then 'eu' else 'metade' end;
    r := public.nos_cartao_gravar(r);
    update public.fin_lancamentos set nos_gasto_id = r.nos_gasto_id, nos_de_quem = r.nos_de_quem, valor = r.valor, valor_compra = r.valor_compra
    where id = r.id;
    perform public.nos_cartao_copiar(r);
  end loop;
  -- e as que o dono já tinha compartilhado chegam para mim
  for g in select * from public.nos_gastos where cartao_id = k.id and lancado_por = k.dono and apagado_em is null loop
    select * into r from public.fin_lancamentos where nos_gasto_id = g.id and user_id = d.user_id;
    if r.id is not null then perform public.nos_cartao_copiar(r); end if;
  end loop;
end $$;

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
  if g.cartao_id is not null then raise exception 'Esta compra se corrige na fatura do cartão.'; end if;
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

-- ---------------------------------------------------------------- o financeiro com cartões dos dois

-- Igual à 0003, mas em cartão dos dois quem acerta é o Nós.
create or replace function public.fin_abater(p_conta uuid) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  c public.fin_contas;
begin
  select * into c from public.fin_contas where id = p_conta for update;
  if c.id is null or not c.de_terceiro or c.nos_cartao_id is not null then return; end if;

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

-- Igual à 0003, mais: as parcelas lançadas pelo outro também andam juntas.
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
    select l.id, l.parcelamento_id, l.nos_compra, p.modo
    from public.fin_lancamentos l
    left join public.fin_parcelamentos p on p.id = l.parcelamento_id
    where l.conta_id = p_conta and l.fatura = alvo and (terceiro or l.data_pagamento is null)
      and l.data_compra > least(antes, depois) and l.data_compra <= greatest(antes, depois)
  )
  update public.fin_lancamentos l set fatura = (l.fatura + passo)::date
  where l.conta_id = p_conta and (l.data_pagamento is null or (terceiro and l.fatura >= alvo))
    and (l.id in (select id from movidos)
      -- compra parcelada: as parcelas seguintes andam junto
      or l.parcelamento_id in (select parcelamento_id from movidos where modo = 'parcelado')
      or l.nos_compra in (select nos_compra from movidos));
end $$;

-- Igual à 0004, mais: de quem é a compra.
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
       conta_id, categoria_id, observacao, assinatura_id, competencia, nos_de_quem)
    select a.user_id, 'saida', a.descricao,
      case when a.dividida then round(a.valor / 2, 2) else a.valor end,
      case when a.dividida then a.valor end,
      d.data, d.data,
      -- compra de hoje, com o fechamento antecipado para hoje: já é da fatura seguinte
      (select (f.fatura + interval '1 month')::date from public.fin_faturas f
        where f.conta_id = a.conta_id and f.data_fechamento = d.data and d.data = public.fin_hoje()
          and f.fatura = public.fin_fatura_da_compra(a.conta_id, d.data)),
      a.conta_id, a.categoria_id, a.observacao, a.id, d.mes, a.nos_de_quem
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

-- Igual à 0006, com duas diferenças: o dono paga ao banco o valor cheio, e a parte de quem não é dono
-- está na soma do Nós, não no saldo do cartão.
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
    when c.de_terceiro then l.conta_id = c.id and c.nos_cartao_id is null and ((l.assinatura_id is null and not l.nos_recorrente) or l.data_compra <= public.fin_hoje())
    when c.tipo = 'cartao_credito' then l.conta_id = c.id and l.data_pagamento is null
      and ((l.assinatura_id is null and not l.nos_recorrente) or l.data_compra <= public.fin_hoje())
    else l.data_pagamento is not null and coalesce(l.conta_pagamento_id, l.conta_id) = c.id
  end
group by c.id, c.saldo_inicial;

-- Igual à 0007, mais: o limite conta o valor cheio.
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
        select coalesce(sum(coalesce(l.valor_compra, l.valor) * case when l.tipo = 'saida' then 1 else -1 end), 0) as usado
        from public.fin_lancamentos l
        where l.conta_id = c.id and l.data_pagamento is null and ((l.assinatura_id is null and not l.nos_recorrente) or l.data_compra <= h.hoje)) u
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

-- Igual à 0011, mais: a fatura do dono tem o valor cheio a pagar, e quem não é dono não paga nada ao banco.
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
    case when c.nos_cartao_id is not null and c.de_terceiro then 0
      when c.de_terceiro then x.sinal * l.valor - l.valor_pago
      else x.sinal * coalesce(l.valor_compra, l.valor) end as falta
    from (select case when l.tipo = 'saida' then 1 else -1 end as sinal) x) s
  where l.user_id = p_user and l.fatura is not null and l.data_vencimento between p_de and p_ate
  group by c.id, c.nome, c.de_terceiro, l.fatura, (l.data_pagamento is not null and not c.de_terceiro)
$$;

-- Igual à 0011, mais os cartões: a fatura do dono continua cheia, porque é ele quem paga ao banco. O cartão
-- do outro volta a ser um cartão de outra pessoa, quitado até hoje, já que a soma do que se deve acaba.
create or replace function public.hub_encerrar_grupo() returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu public.hub_membros := public.nos_exige_eu();
  c record;
begin
  delete from public.fin_lancamentos l using public.nos_gastos g
  where l.nos_gasto_id = g.id and g.grupo_id = eu.grupo_id and (
    (g.cartao_id is null and g.data_pagamento is null)
    -- cobrança futura copiada do outro: ninguém deste lado a cancelaria
    or (l.nos_espelho and l.nos_recorrente and l.data_compra > public.fin_hoje() and l.data_pagamento is null));
  update public.fin_lancamentos l set nos_gasto_id = null, nos_de_quem = null, nos_espelho = false,
    valor_compra = case when g.cartao_id is not null then l.valor_compra end
  from public.nos_gastos g where l.nos_gasto_id = g.id and g.grupo_id = eu.grupo_id;
  update public.fin_transferencias t set nos_gasto_id = null
  from public.nos_gastos g where t.nos_gasto_id = g.id and g.grupo_id = eu.grupo_id;
  update public.fin_transferencias t set nos_acerto_id = null
  from public.nos_acertos a where t.nos_acerto_id = a.id and a.grupo_id = eu.grupo_id;
  for c in
    select x.id, x.user_id, x.nos_cartao_id, (select sum(case when g.estorno then -g.parte_outro else g.parte_outro end) from public.nos_gastos g
      where g.cartao_id = x.nos_cartao_id and g.apagado_em is null and g.entra_em <= public.fin_hoje()) as acertado
    from public.fin_contas x join public.nos_cartoes k on k.id = x.nos_cartao_id
    where k.grupo_id = eu.grupo_id
  loop
    update public.fin_assinaturas set nos_de_quem = null where conta_id = c.id;
    update public.fin_contas set nos_cartao_id = null where id = c.id;
    if c.acertado > 0 and exists (select 1 from public.fin_contas x where x.id = c.id and x.de_terceiro) then
      insert into public.fin_pagamentos_cartao (user_id, conta_id, valor, data, observacao)
      values (c.user_id, c.id, c.acertado, public.fin_hoje(), 'Acertado pelo Nós');
    end if;
  end loop;
  update public.nos_cartoes set ativo = false where grupo_id = eu.grupo_id;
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
      'nos_conta_de', 'nos_entra_em', 'nos_cartao_copiar', 'nos_cartao_apagou', 'nos_cartao_acompanhar') then
      execute format('grant execute on function %s to authenticated', f.nome);
    end if;
  end loop;
end $$;
