-- Bêta sur invitation : adresses autorisées à créer un compte (et, côté serveur, à se servir du
-- service si SERVICE_INVITE_ONLY est actif). Gérées par `npm run beta:invite` (clé secrète).
create table public.beta_invites (
  email text primary key check (email = lower(email) and char_length(email) <= 320 and position('@' in email) > 1),
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);

alter table public.beta_invites enable row level security;
revoke all on public.beta_invites from anon, authenticated;
grant select, insert, update, delete on public.beta_invites to service_role;

-- Le crochet « Before User Created » de Supabase Auth tourne sous `supabase_auth_admin` : lecture seule.
grant usage on schema public to supabase_auth_admin;
grant select on public.beta_invites to supabase_auth_admin;
create policy "lecture par le crochet d'inscription" on public.beta_invites for select to supabase_auth_admin using (true);

-- Crochet « Before User Created » (à activer dans Authentication > Hooks) : une adresse hors de la liste
-- est refusée avant la création du compte, donc avant tout envoi de code par e-mail.
create function public.hook_beta_invite(event jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.beta_invites where email = lower(event -> 'user' ->> 'email')) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'notInvited'));
end;
$$;

revoke execute on function public.hook_beta_invite(jsonb) from public, anon, authenticated;
grant execute on function public.hook_beta_invite(jsonb) to supabase_auth_admin;
