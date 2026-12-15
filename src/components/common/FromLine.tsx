import { useWorkspace } from '../../app/WorkspaceContext';
import { useSendingIdentity } from '../../utils/mailboxes';

/** The From name and address previews should show: the real sending mailbox when one is connected. */
export function useFromLine(): { fromName: string; fromEmail: string; note?: string } {
  const id = useSendingIdentity();
  const { settings } = useWorkspace();
  if (!id) return { fromName: settings.userName || 'You', fromEmail: 'simulation: no mailbox connected' };
  return {
    fromName: id.name || id.email,
    fromEmail: id.email,
    note: id.others > 0 ? `or one of ${id.others} other connected ${id.others === 1 ? 'mailbox' : 'mailboxes'}` : undefined,
  };
}
