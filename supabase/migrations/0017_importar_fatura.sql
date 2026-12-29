-- Importar fatura: a IA lê o PDF ou os prints da fatura, a pessoa confere a lista e lança tudo de uma vez.
-- A função "gastos" grava a leitura em fin_importacoes; o arquivo não é guardado. Pode rodar mais de uma vez.

create table if not exists public.fin_importacoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  estado text not null default 'lendo' check (estado in ('lendo','pronta','falhou')),
  erro text,
  arquivo_nome text not null,
  conta_id uuid references public.fin_contas(id) on delete set null,
  -- 1º dia do mês em que a fatura vence; nulo = a fatura aberta do cartão
  fatura date check (extract(day from fatura) = 1),
  -- o que está escrito na fatura: {cartao, vencimento, dia_fechamento, limite, total}
  lido jsonb not null default '{}' check (jsonb_typeof(lido) = 'object'),
  -- as compras, com as correções da pessoa; ver ItemFatura em src/modules/financeiro/importar.ts
  itens jsonb not null default '[]' check (jsonb_typeof(itens) = 'array'),
  created_at timestamptz not null default now()
);
create index if not exists fin_importacoes_user on public.fin_importacoes (user_id, created_at);
create index if not exists fin_importacoes_conta on public.fin_importacoes (conta_id);

alter table public.fin_importacoes enable row level security;
drop policy if exists "dono" on public.fin_importacoes;
create policy "dono" on public.fin_importacoes for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (conta_id is null or exists (select 1 from public.fin_contas c where c.id = conta_id and c.user_id = (select auth.uid())))
  );
revoke all on public.fin_importacoes from anon, authenticated;
grant select, delete, update (conta_id, fatura, itens) on public.fin_importacoes to authenticated;
grant select, insert, update, delete on public.fin_importacoes to service_role;

-- Lança as compras escolhidas, todas ou nenhuma, e tira a importação da lista. Cada item:
--   {tipo, descricao, valor, valor_compra, nos_de_quem, categoria_id, data (nula = desconhecida),
--    forma: avista | parcelado | recorrente, parcela, parcelas}
-- Compra dos dois: valor cheio em valor e a marca em nos_de_quem; o gatilho do Nós separa a parte de cada um.
-- Dividida em cartão de outra pessoa: a minha parte em valor e o cheio em valor_compra.
-- Roda com as permissões de quem chama: as regras de dono e do Nós são as mesmas de um lançamento feito à mão.
create or replace function public.fin_importar_fatura(p_id uuid, p_conta uuid, p_fatura date, p_itens jsonb) returns int
language plpgsql security invoker set search_path = '' as $$
declare
  i record;
  novo uuid;
  cheio numeric;
  minha numeric;
  metade boolean;
  fecha date;
  feitos int := 0;
begin
  if not exists (select 1 from public.fin_contas c where c.id = p_conta and c.user_id = auth.uid() and c.tipo = 'cartao_credito'
     and c.dia_fechamento is not null and c.dia_vencimento is not null) then
    raise exception 'Informe o fechamento e o vencimento do cartão antes de lançar.';
  end if;
  -- apagar primeiro garante que dois toques não lançam a fatura duas vezes
  delete from public.fin_importacoes where id = p_id and user_id = auth.uid() and estado = 'pronta';
  if not found then raise exception 'Esta fatura já foi lançada ou descartada.'; end if;
  fecha := least(public.fin_fechamento(p_conta, p_fatura), public.fin_hoje());

  for i in
    select * from jsonb_to_recordset(p_itens) as x(tipo text, descricao text, valor numeric, valor_compra numeric, nos_de_quem text,
      categoria_id uuid, data date, forma text, parcela int, parcelas int)
  loop
    cheio := coalesce(i.valor_compra, i.valor);
    metade := i.valor_compra is not null or coalesce(i.nos_de_quem = 'metade', false);
    minha := case when i.valor_compra is null and metade then round(cheio / 2, 2) else i.valor end;
    if i.forma = 'recorrente' and i.tipo = 'saida' then
      insert into public.fin_assinaturas (conta_id, descricao, valor, dividida, categoria_id, nos_de_quem, dia, data_inicio)
      values (p_conta, trim(i.descricao), cheio, metade, i.categoria_id, i.nos_de_quem,
        extract(day from coalesce(i.data, fecha))::int, coalesce(i.data, fecha))
      returning id into novo;
      -- a primeira cobrança é a que está na fatura, mesmo que o banco feche em outro dia
      update public.fin_lancamentos set fatura = p_fatura
      where assinatura_id = novo and competencia = date_trunc('month', coalesce(i.data, fecha)::timestamp)::date and fatura <> p_fatura;
    elsif i.forma = 'parcelado' then
      if i.parcelas is null or i.parcelas not between 2 and 360 or i.parcela is null or i.parcela not between 1 and i.parcelas then
        raise exception 'Confira as parcelas de "%".', i.descricao;
      end if;
      insert into public.fin_parcelamentos (descricao, modo, tipo, valor_total, num_parcelas, data_primeira, conta_id, categoria_id)
      values (trim(i.descricao), 'parcelado', i.tipo, minha * i.parcelas, i.parcelas,
        coalesce(i.data, (public.fin_dia_no_mes(p_fatura, (select c.dia_vencimento from public.fin_contas c where c.id = p_conta))
          - make_interval(months => i.parcela - 1))::date),
        p_conta, i.categoria_id)
      returning id into novo;
      -- sem a data da compra, cada parcela guarda o vencimento da fatura em que está, como em "Já em andamento"
      insert into public.fin_lancamentos (tipo, descricao, valor, valor_compra, nos_de_quem, data_compra, data_vencimento, fatura, conta_id,
        categoria_id, parcelamento_id, parcela_num)
      select i.tipo, trim(i.descricao), i.valor, i.valor_compra, i.nos_de_quem, coalesce(i.data, v.vence), v.vence, v.mes, p_conta,
        i.categoria_id, novo, i.parcela + v.n
      from (
        select n, (p_fatura + make_interval(months => n))::date as mes,
          public.fin_dia_no_mes((p_fatura + make_interval(months => n))::date, (select c.dia_vencimento from public.fin_contas c where c.id = p_conta)) as vence
        from generate_series(0, i.parcelas - i.parcela) n
      ) v order by v.n;
    else
      insert into public.fin_lancamentos (tipo, descricao, valor, valor_compra, nos_de_quem, data_compra, data_vencimento, fatura, conta_id, categoria_id)
      values (i.tipo, trim(i.descricao), i.valor, i.valor_compra, i.nos_de_quem, coalesce(i.data, fecha), coalesce(i.data, fecha), p_fatura, p_conta, i.categoria_id);
    end if;
    feitos := feitos + 1;
  end loop;
  return feitos;
end $$;
revoke execute on function public.fin_importar_fatura(uuid, uuid, date, jsonb) from public, anon;
grant execute on function public.fin_importar_fatura(uuid, uuid, date, jsonb) to authenticated;
