-- Tira o que sobrou do cartão compartilhado da 0012. Aplicar depois que o site com a 0015 estiver no ar.
-- Pode rodar mais de uma vez.
alter table public.fin_lancamentos drop column if exists nos_compra;
alter table public.nos_gastos drop column if exists cartao_id, drop column if exists conferido;
alter table public.fin_contas drop column if exists nos_cartao_id;
drop table if exists public.nos_cartoes;
