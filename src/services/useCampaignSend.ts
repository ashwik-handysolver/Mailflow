import { useWorkspace } from '../app/WorkspaceContext';
import { EmailTemplate, Lead } from '../types/outreach';
import { refreshDeliveryEvents } from '../utils/deliveryEvents';
import { EmailStyle } from '../utils/emailTheme';
import { SendBatchRequest, useEmailProvider } from './emailProvider';

export interface CampaignSend {
  name: string;
  template: EmailTemplate | null;
  subject: string;
  bodyHtml: string;
  recipients: Lead[];
  files: File[];
  emailStyle: EmailStyle;
  withSignature: boolean;
  onProgress?: SendBatchRequest['onProgress'];
}

/** The one way emails leave the app: used by the composer and Quick Outreach. */
export function useCampaignSend() {
  const ws = useWorkspace();
  const provider = useEmailProvider();
  return async (c: CampaignSend) => {
    const ids = {
      campaignId: `camp_${Date.now()}`,
      campaignName: c.name,
      templateId: c.template?.id ?? 'custom',
      templateName: c.template?.name ?? 'Custom email',
    };
    const response = await provider.sendPersonalizedBatch({
      ...ids,
      subjectTemplate: c.subject,
      bodyHtmlTemplate: c.bodyHtml,
      recipients: c.recipients,
      attachments: c.files,
      emailStyle: c.emailStyle,
      settings: { ...ws.settings, includeSignatureByDefault: c.withSignature },
      onProgress: c.onProgress,
    });
    // Recorded only after the provider has returned its results.
    ws.recordSimulatedCampaign({
      ...ids,
      records: response.records,
      sentCount: response.sentCount,
      failedCount: response.failedCount,
      notify: false, // the caller shows the result itself
      simulated: response.simulated,
      opensTracked: !response.simulated && ws.settings.openTrackingEnabled === true,
    });
    if (!response.simulated) void refreshDeliveryEvents().then(ws.applyDeliveryEvents);
    const sent = new Set(response.records.filter((r) => r.status === 'Sent').map((r) => r.leadId));
    const fresh = c.recipients.filter((l) => sent.has(l.id) && l.status === 'New');
    if (fresh.length > 0) {
      ws.addToast({
        type: 'info',
        persistent: true,
        title: fresh.length === 1 ? `Mark ${fresh[0].fullName} as Contacted?` : `Mark ${fresh.length} new leads as Contacted?`,
        action: { label: 'Yes', onClick: () => ws.updateLeadsStatus(fresh.map((l) => l.id), 'Contacted') },
      });
    }
    return response;
  };
}
