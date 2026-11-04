-- Bibliothèque du service en ligne : une ligne par création, vignettes dans un espace de stockage privé.
-- Seul le serveur (clé secrète, rôle service_role) y accède : le navigateur ne parle jamais à la base.

create table public.items (
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (type ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  id text not null check (id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  name text not null check (char_length(name) <= 80),
  version integer not null,
  params jsonb not null,
  has_thumbnail boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, type, id)
);

-- Liste d'un onglet, la plus récente d'abord.
create index items_user_type_updated on public.items (user_id, type, updated_at desc);

-- Sécurité ligne par ligne sans aucune règle : les rôles du navigateur (anon, authenticated) ne voient rien,
-- service_role passe outre. Les droits sont retirés en plus, par prudence.
alter table public.items enable row level security;
revoke all on public.items from anon, authenticated;
grant select, insert, update, delete on public.items to service_role;

-- Vignettes PNG : <utilisateur>/<type>/<id>.png, privées, 2 Mo au plus.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('thumbnails', 'thumbnails', false, 2097152, array['image/png'])
on conflict (id) do nothing;
