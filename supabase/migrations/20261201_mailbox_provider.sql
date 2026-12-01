-- Which mail service a mailbox belongs to. Existing mailboxes are Google.
alter table public.sending_mailboxes
  add column if not exists provider text not null default 'google' check (provider in ('google', 'hostinger'));
