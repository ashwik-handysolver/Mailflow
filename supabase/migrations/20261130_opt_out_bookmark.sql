-- Separate bookmark for unsubscribe replies, so each reply is read once and an address
-- someone removes from the do-not-contact list is not re-added by an old message.
alter table public.sending_mailboxes
  add column if not exists last_optout_uid bigint not null default 0,
  add column if not exists last_optout_uidvalidity bigint;
