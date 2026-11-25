-- Demandes d'accès à la bêta : une adresse refusée par le crochet d'inscription y est notée, pour qu'Hugo
-- l'invite sans avoir à recueillir les adresses ailleurs (`npm run beta:requests`, puis `beta:invite`).
create table public.beta_requests (
  email text primary key check (email = lower(email) and char_length(email) <= 320 and position('@' in email) > 1),
  locale text check (char_length(locale) <= 10),
  attempts integer not null default 1,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);

alter table public.beta_requests enable row level security;
revoke all on public.beta_requests from anon, authenticated;
grant select, insert, update, delete on public.beta_requests to service_role;

-- Écriture par le crochet (rôle `supabase_auth_admin`).
grant select, insert, update on public.beta_requests to supabase_auth_admin;
create policy "lecture par le crochet d'inscription" on public.beta_requests for select to supabase_auth_admin using (true);
create policy "ajout par le crochet d'inscription" on public.beta_requests for insert to supabase_auth_admin with check (true);
create policy "mise à jour par le crochet d'inscription" on public.beta_requests for update to supabase_auth_admin using (true);

-- Le crochet note la demande avant de refuser. Plafond de 20 000 demandes : des adresses inventées en masse
-- ne remplissent pas la base (au-delà, refus sans note). Une erreur d'écriture ne doit jamais changer la
-- réponse du crochet : on l'ignore.
create or replace function public.hook_beta_invite(event jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  address text := lower(event -> 'user' ->> 'email');
begin
  if exists (select 1 from public.beta_invites where email = address) then
    return '{}'::jsonb;
  end if;
  begin
    if address is not null and position('@' in address) > 1 and char_length(address) <= 320 then
      update public.beta_requests set attempts = attempts + 1, last_at = now() where email = address;
      if not found and (select count(*) from public.beta_requests) < 20000 then
        insert into public.beta_requests (email, locale)
        values (address, left(event -> 'user' -> 'user_metadata' ->> 'locale', 10))
        on conflict (email) do nothing;
      end if;
    end if;
  exception when others then
    null;
  end;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'notInvited'));
end;
$$;

revoke execute on function public.hook_beta_invite(jsonb) from public, anon, authenticated;
grant execute on function public.hook_beta_invite(jsonb) to supabase_auth_admin;
