-- A executer dans Supabase > SQL Editor
create table if not exists wa_auth (
  k text primary key,
  v jsonb not null,
  updated_at timestamptz default now()
);

create table if not exists wa_memory (
  id bigserial primary key,
  jid text not null,
  role text not null,
  content text not null,
  created_at timestamptz default now()
);

create index if not exists wa_memory_jid_idx on wa_memory (jid, created_at desc);

alter table wa_auth enable row level security;
alter table wa_memory enable row level security;
-- Le serveur utilise la cle service_role, donc aucune politique publique n'est necessaire.
