-- Contas da casa que vencem uma vez por ano (seguro) ou em um número certo de parcelas (IPTU), além das de todo mês.
-- Pode rodar mais de uma vez. Depende da 0015. Se rodar de novo a 0011, rode esta em seguida.

alter table public.nos_contas_casa
  -- de quantos em quantos meses vence: 1 = todo mês, 12 = todo ano
  add column if not exists intervalo int not null default 1 check (intervalo between 1 and 12),
  -- nulo = sem data para acabar
  add column if not exists parcelas int check (parcelas between 2 and 60);

-- Lança os vencimentos que faltam, até 12 meses à frente.
create or replace function public.nos_gerar() returns void
language plpgsql security definer set search_path = '' as $$
declare
  c public.nos_contas_casa;
  ate date := (date_trunc('month', public.fin_hoje()::timestamp) + interval '12 months')::date;
  inicio date;
  novo uuid;
  mes date;
  n int;
begin
  for c in select * from public.nos_contas_casa
    where grupo_id = public.hub_meu_grupo() and encerrada_em is null and (gerada_ate is null or gerada_ate < ate)
    order by id for update
  loop
    inicio := date_trunc('month', c.data_inicio::timestamp)::date;
    for mes, n in
      select x.m::date, x.ordem from generate_series(inicio, ate, make_interval(months => c.intervalo)) with ordinality x(m, ordem)
      where (c.gerada_ate is null or x.m::date > c.gerada_ate) and (c.parcelas is null or x.ordem <= c.parcelas)
    loop
      insert into public.nos_gastos (grupo_id, lancado_por, pago_por, responsavel, descricao, valor, data_vencimento, conta_casa_id, competencia,
        parcela_num, num_parcelas)
      values (c.grupo_id, c.criado_por, c.pago_por, c.responsavel, c.descricao, c.valor, public.fin_dia_no_mes(mes, c.dia), c.id, mes,
        case when c.parcelas is not null then n end, c.parcelas)
      returning id into novo;
      perform public.nos_espelhar(novo);
    end loop;
    update public.nos_contas_casa set gerada_ate = ate where id = c.id;
  end loop;
end $$;

-- Cria (p_id nulo) ou muda uma conta da casa. Mudar vale para o que vence de hoje em diante e não foi pago;
-- de quanto em quanto tempo ela vence se escolhe só ao criar.
drop function if exists public.nos_salvar_conta_casa(uuid, text, numeric, date, int, boolean, text);
create or replace function public.nos_salvar_conta_casa(
  p_id uuid, p_descricao text, p_valor numeric, p_primeiro date, p_dia int, p_eu_pago boolean, p_de_quem text,
  p_intervalo int default 1, p_parcelas int default null) returns void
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
    insert into public.nos_contas_casa (grupo_id, criado_por, descricao, valor, dia, data_inicio, pago_por, responsavel, intervalo, parcelas)
    values (eu.grupo_id, eu.id, trim(p_descricao), p_valor, extract(day from p_primeiro), p_primeiro, paga, resp, coalesce(p_intervalo, 1), p_parcelas);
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
revoke execute on function public.nos_salvar_conta_casa(uuid, text, numeric, date, int, boolean, text, int, int) from public, anon;
grant execute on function public.nos_salvar_conta_casa(uuid, text, numeric, date, int, boolean, text, int, int) to authenticated;
