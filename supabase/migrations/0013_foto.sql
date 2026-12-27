-- Foto de cada pessoa do grupo, já reduzida pelo site. Só o grupo lê, pela regra de hub_membros.
-- Pode rodar mais de uma vez.
alter table public.hub_membros add column if not exists foto text;
alter table public.hub_membros drop constraint if exists hub_membros_foto;
alter table public.hub_membros add constraint hub_membros_foto
  check (foto is null or (length(foto) <= 60000 and foto ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'));

create or replace function public.hub_guardar_foto(p_foto text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.hub_eu() is null then raise exception 'Ligue sua conta à de outra pessoa para usar uma foto.'; end if;
  update public.hub_membros set foto = p_foto where id = public.hub_eu();
end $$;
revoke execute on function public.hub_guardar_foto(text) from public, anon;
grant execute on function public.hub_guardar_foto(text) to authenticated;
