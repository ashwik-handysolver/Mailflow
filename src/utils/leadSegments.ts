import { Lead } from '../types/outreach';
import { FOLLOW_UP_AFTER_DAYS } from './followUps';

export type LeadSegment = 'all' | 'new' | 'contacted' | 'replied' | 'unresponsive';

export const LEAD_SEGMENTS: { value: LeadSegment; label: string }[] = [
  { value: 'all', label: 'All Leads' },
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'replied', label: 'Replied' },
  { value: 'unresponsive', label: 'Unresponsive' },
];

/**
 * Replied is marked by hand: the app can't detect replies. Unresponsive means
 * Contacted or Follow-up with no contact in the last week; those leads also stay in Contacted.
 */
export function inSegment(lead: Lead, segment: LeadSegment, now = Date.now()): boolean {
  switch (segment) {
    case 'all':
      return true;
    case 'new':
      return lead.status === 'New';
    case 'contacted':
      return lead.status === 'Contacted';
    case 'replied':
      return lead.status === 'Replied';
    case 'unresponsive':
      return (
        (lead.status === 'Contacted' || lead.status === 'Follow-up') &&
        lead.lastContacted !== null &&
        new Date(lead.lastContacted).getTime() < now - FOLLOW_UP_AFTER_DAYS * 86_400_000
      );
  }
}

/** "Company Size" -> "company_size", so it can be typed as {{company_size}}. */
export function variableKey(label: string): string {
  return label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

/** A safe https link for a LinkedIn value, or null if it isn't one. */
export function linkedinHref(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(v) ? v : 'https://' + v);
    return /(^|\.)linkedin\.com$/i.test(url.hostname) ? 'https://' + url.host + url.pathname : null;
  } catch {
    return null;
  }
}
