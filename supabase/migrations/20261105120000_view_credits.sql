-- Prompts de vue du service en ligne (voir `server/viewCredits.ts`) : en base plutôt qu'en mémoire,
-- pour que toutes les machines du serveur les voient et qu'un redéploiement ne les efface pas.
-- Comme `items`, les tables ne sont atteintes que par le serveur (clé secrète).

-- Ticket donné par la composition d'une vue : il paie les créations et retouches qu'elle demande.
create table public.view_tickets (
  id text primary key check (char_length(id) <= 64),
  user_id uuid not null references auth.users (id) on delete cascade,
  calls_left integer not null check (calls_left >= 0),
  expires_at timestamptz not null
);
create index view_tickets_expires on public.view_tickets (expires_at);

-- Fiche obtenue grâce à un ticket (par son empreinte) : l'enregistrer coûtera un prompt.
create table public.view_creations (
  user_id uuid not null references auth.users (id) on delete cascade,
  fingerprint text not null check (char_length(fingerprint) <= 64),
  expires_at timestamptz not null,
  primary key (user_id, fingerprint)
);
create index view_creations_expires on public.view_creations (expires_at);

alter table public.view_tickets enable row level security;
alter table public.view_creations enable row level security;
revoke all on public.view_tickets from anon, authenticated;
revoke all on public.view_creations from anon, authenticated;
grant select, insert, update, delete on public.view_tickets to service_role;
grant select, insert, update, delete on public.view_creations to service_role;

-- Nouveau ticket ; les tickets et fiches expirés de tous les comptes partent au passage.
create function public.grant_view_ticket(p_ticket text, p_user uuid, p_calls integer, p_seconds integer)
returns void
language sql
set search_path = ''
as $$
  delete from public.view_tickets where expires_at < now();
  delete from public.view_creations where expires_at < now();
  insert into public.view_tickets (id, user_id, calls_left, expires_at)
  values (p_ticket, p_user, p_calls, now() + make_interval(secs => p_seconds));
$$;

-- Prend un appel sur le ticket de `p_user`, s'il est encore valable (une seule instruction : deux
-- demandes simultanées ne prennent pas le même appel). Vrai si l'appel est accordé.
create function public.take_view_ticket(p_ticket text, p_user uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update public.view_tickets set calls_left = calls_left - 1
  where id = p_ticket and user_id = p_user and calls_left > 0 and expires_at > now();
  return found;
end;
$$;

-- Appel échoué : rendu au ticket.
create function public.give_back_view_ticket(p_ticket text)
returns void
language sql
set search_path = ''
as $$
  update public.view_tickets set calls_left = calls_left + 1 where id = p_ticket;
$$;

-- Fiche obtenue grâce à un ticket (de nouveau à payer si elle l'était déjà).
create function public.remember_view_creation(p_user uuid, p_fingerprint text, p_seconds integer)
returns void
language sql
set search_path = ''
as $$
  insert into public.view_creations (user_id, fingerprint, expires_at)
  values (p_user, p_fingerprint, now() + make_interval(secs => p_seconds))
  on conflict (user_id, fingerprint) do update set expires_at = excluded.expires_at;
$$;

-- Vrai si la fiche vient d'une vue et n'a pas encore été payée ; elle ne l'est qu'une fois.
create function public.claim_view_creation(p_user uuid, p_fingerprint text)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  delete from public.view_creations
  where user_id = p_user and fingerprint = p_fingerprint and expires_at > now();
  return found;
end;
$$;

revoke execute on function public.grant_view_ticket(text, uuid, integer, integer) from public, anon, authenticated;
revoke execute on function public.take_view_ticket(text, uuid) from public, anon, authenticated;
revoke execute on function public.give_back_view_ticket(text) from public, anon, authenticated;
revoke execute on function public.remember_view_creation(uuid, text, integer) from public, anon, authenticated;
revoke execute on function public.claim_view_creation(uuid, text) from public, anon, authenticated;
grant execute on function public.grant_view_ticket(text, uuid, integer, integer) to service_role;
grant execute on function public.take_view_ticket(text, uuid) to service_role;
grant execute on function public.give_back_view_ticket(text) to service_role;
grant execute on function public.remember_view_creation(uuid, text, integer) to service_role;
grant execute on function public.claim_view_creation(uuid, text) to service_role;
