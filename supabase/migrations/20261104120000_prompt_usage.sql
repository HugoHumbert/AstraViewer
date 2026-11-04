-- Prompts consommés par compte et par jour (UTC) : quota du service en ligne.
-- Comme `items`, la table n'est atteinte que par le serveur (clé secrète).
create table public.prompt_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  prompts integer not null default 0 check (prompts >= 0),
  primary key (user_id, day)
);

alter table public.prompt_usage enable row level security;
revoke all on public.prompt_usage from anon, authenticated;
grant select, insert, update, delete on public.prompt_usage to service_role;

-- Prend un prompt s'il en reste (en une seule instruction : deux demandes simultanées ne dépassent
-- pas la limite). Renvoie vrai si le prompt est accordé.
create function public.consume_prompt(p_user uuid, p_day date, p_limit integer)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  n integer;
begin
  if p_limit <= 0 then
    return false;
  end if;
  insert into public.prompt_usage as u (user_id, day, prompts)
  values (p_user, p_day, 1)
  on conflict (user_id, day) do update set prompts = u.prompts + 1 where u.prompts < p_limit
  returning u.prompts into n;
  return n is not null;
end;
$$;

-- Rend un prompt dont l'appel à l'IA a échoué.
create function public.refund_prompt(p_user uuid, p_day date)
returns void
language sql
set search_path = ''
as $$
  update public.prompt_usage set prompts = greatest(prompts - 1, 0) where user_id = p_user and day = p_day;
$$;

revoke execute on function public.consume_prompt(uuid, date, integer) from public, anon, authenticated;
revoke execute on function public.refund_prompt(uuid, date) from public, anon, authenticated;
grant execute on function public.consume_prompt(uuid, date, integer) to service_role;
grant execute on function public.refund_prompt(uuid, date) to service_role;
