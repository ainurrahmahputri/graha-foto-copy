-- Riwayat chatbot FAQ. Aman dijalankan ulang.

-- Riwayat chatbot FAQ per perangkat (X-Client-Id). Hanya teks percakapan: tanpa isi dokumen, kunci, atau data pembayaran.
create table if not exists public.chat_messages (
  id          bigint generated always as identity primary key,
  client_id   uuid not null,
  peran       text not null check (peran in ('user', 'bot')),
  isi         text not null check (char_length(isi) between 1 and 2000),
  intent      text,
  sumber      jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists chat_messages_client_idx on public.chat_messages (client_id, id);

alter table public.chat_messages enable row level security;
revoke all on public.chat_messages from anon, authenticated;
grant select, insert, delete on public.chat_messages to service_role;

notify pgrst, 'reload schema';
