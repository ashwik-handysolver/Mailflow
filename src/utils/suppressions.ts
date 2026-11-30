import { useSyncExternalStore } from 'react';
import { supabase } from '../lib/supabase';

/** The do-not-contact list, shared by every screen. The server enforces it; this is for display and selection. */
let blocked: ReadonlyMap<string, string> = new Map();
const listeners = new Set<() => void>();
const set = (next: ReadonlyMap<string, string>) => {
  blocked = next;
  listeners.forEach((l) => l());
};

/** Keeps the last known list if the request fails. */
export async function refreshSuppressions(): Promise<void> {
  if (!supabase) return;
  const { data, error } = await supabase.from('suppressions').select('email, reason');
  if (!error) set(new Map((data ?? []).map((r: { email: string; reason: string }) => [r.email.toLowerCase(), r.reason])));
}

export const clearSuppressions = () => set(new Map());

export function useSuppressions(): ReadonlyMap<string, string> {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => blocked
  );
}

export function blockLabel(reason: string): string {
  return reason === 'bounced' ? 'Bounced' : reason === 'manual' ? 'Do not contact' : 'Unsubscribed';
}

export const isBlocked = (list: ReadonlyMap<string, string>, email: string) => list.has(email.trim().toLowerCase());
