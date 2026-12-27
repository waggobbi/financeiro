-- Transferência entre contas, etiquetas e comprovantes.
-- Pode rodar mais de uma vez.

-- Transferência: muda o saldo das duas contas, mas não é entrada nem saída.
-- Conta excluída: a transferência fica, para não alterar o saldo da outra.
create table if not exists public.fin_transferencias (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  origem_id uuid references public.fin_contas(id) on delete set null,
  destino_id uuid references public.fin_contas(id) on delete set null,
  valor numeric(14,2) not null check (valor > 0),
  data date not null,
  observacao text,
  created_at timestamptz not null default now(),
  constraint fin_transferencias_contas check (origem_id <> destino_id)
);
create index if not exists fin_transf_user on public.fin_transferencias (user_id, data);
create index if not exists fin_transf_origem on public.fin_transferencias (origem_id);
create index if not exists fin_transf_destino on public.fin_transferencias (destino_id);

create or replace function public.fin_checa_transferencia() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if exists (
    select 1 from unnest(array[new.origem_id, new.destino_id]) as x(id)
    where x.id is not null and not exists
      (select 1 from public.fin_contas c where c.id = x.id and c.user_id = new.user_id and c.tipo <> 'cartao_credito')
  ) then
    raise exception 'conta inválida';
  end if;
  return new;
end $$;
drop trigger if exists fin_checa_transferencia on public.fin_transferencias;
create trigger fin_checa_transferencia before insert or update on public.fin_transferencias
  for each row execute function public.fin_checa_transferencia();

-- Etiquetas: somam gastos de categorias diferentes (uma viagem, uma reforma).
alter table public.fin_lancamentos add column if not exists etiquetas text[] not null default '{}';
alter table public.fin_assinaturas add column if not exists etiquetas text[] not null default '{}';
create index if not exists fin_lanc_etiquetas on public.fin_lancamentos using gin (etiquetas);

-- A cobrança de uma compra recorrente nasce com as etiquetas dela.
create or replace function public.fin_lanc_etiquetas() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.assinatura_id is not null and new.etiquetas = '{}' then
    new.etiquetas := coalesce((select a.etiquetas from public.fin_assinaturas a where a.id = new.assinatura_id), '{}');
  end if;
  return new;
end $$;
drop trigger if exists fin_lanc_etiquetas on public.fin_lancamentos;
create trigger fin_lanc_etiquetas before insert on public.fin_lancamentos
  for each row execute function public.fin_lanc_etiquetas();

-- Troca o nome de uma etiqueta em tudo; p_para nulo apaga a etiqueta e mantém os lançamentos.
create or replace function public.fin_trocar_etiqueta(p_de text, p_para text) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.fin_lancamentos
  set etiquetas = case when p_para is null or p_para = any(array_remove(etiquetas, p_de))
    then array_remove(etiquetas, p_de) else array_replace(etiquetas, p_de, p_para) end
  where user_id = (select auth.uid()) and etiquetas @> array[p_de];
  update public.fin_assinaturas
  set etiquetas = case when p_para is null or p_para = any(array_remove(etiquetas, p_de))
    then array_remove(etiquetas, p_de) else array_replace(etiquetas, p_de, p_para) end
  where user_id = (select auth.uid()) and etiquetas @> array[p_de];
end $$;
revoke execute on function public.fin_trocar_etiqueta(text, text) from public, anon;
grant execute on function public.fin_trocar_etiqueta(text, text) to authenticated;

-- Comprovantes: o arquivo fica no Storage, em <user_id>/<id>. O Storage não deixa apagar arquivo
-- por SQL; por isso o lançamento excluído só solta o comprovante, e o site apaga os soltos.
create table if not exists public.fin_comprovantes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  lancamento_id uuid references public.fin_lancamentos(id) on delete set null,
  nome text not null check (length(trim(nome)) > 0),
  caminho text not null unique,
  created_at timestamptz not null default now()
);
create index if not exists fin_comprov_user on public.fin_comprovantes (user_id);
create index if not exists fin_comprov_lanc on public.fin_comprovantes (lancamento_id);

create or replace function public.fin_checa_comprovante() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.lancamento_id is not null and not exists
     (select 1 from public.fin_lancamentos l where l.id = new.lancamento_id and l.user_id = new.user_id) then
    raise exception 'lançamento inválido';
  end if;
  return new;
end $$;
drop trigger if exists fin_checa_comprovante on public.fin_comprovantes;
create trigger fin_checa_comprovante before insert or update on public.fin_comprovantes
  for each row execute function public.fin_checa_comprovante();

do $$
declare t text;
begin
  foreach t in array array['fin_transferencias','fin_comprovantes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "dono" on public.%I', t);
    execute format(
      'create policy "dono" on public.%I for all to authenticated
         using ((select auth.uid()) = user_id)
         with check ((select auth.uid()) = user_id)', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprovantes', 'comprovantes', false, 10485760, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "comprovantes do dono" on storage.objects;
create policy "comprovantes do dono" on storage.objects for all to authenticated
  using (bucket_id = 'comprovantes' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'comprovantes' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Igual à 0005, mais as transferências.
create or replace view public.fin_saldos with (security_invoker = true) as
select
  c.id as conta_id,
  c.saldo_inicial
    + coalesce(sum(case when l.tipo = 'entrada' then l.valor else -l.valor end), 0)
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
