import { myoperatorConnectSchema, twilioConnectSchema, type ConnectionChannel } from '@niansmail/shared';

export interface FieldSpec { key: string; label: string; secret?: boolean; placeholder?: string; hint?: string; inputMode?: 'numeric' | 'text' }

/** What each channel asks for. The secret fields are shown as passwords and are cleared as soon as they are sent. */
export const FIELDS: Record<ConnectionChannel, FieldSpec[]> = {
  sms: [
    { key: 'accountSid', label: 'Account SID', placeholder: 'AC…', hint: 'On the home page of the Twilio console. It starts with AC.' },
    { key: 'authToken', label: 'Auth Token', secret: true, hint: 'Next to the Account SID in the Twilio console. It is stored encrypted and never shown again.' },
    { key: 'phoneNumber', label: 'Twilio phone number', placeholder: '+15551234567', hint: 'A number you bought in Twilio, with SMS turned on, written with its country code.' },
  ],
  whatsapp: [
    { key: 'apiKey', label: 'API key', secret: true, hint: 'The WhatsApp API key in your MyOperator panel. It is stored encrypted and never shown again.' },
    { key: 'companyId', label: 'Company ID', hint: 'In your MyOperator panel, with the WhatsApp API settings.' },
    { key: 'phoneNumberId', label: 'Phone number ID', inputMode: 'numeric', hint: 'The id of the WhatsApp number you send from, as MyOperator lists it.' },
    { key: 'wabaId', label: 'WhatsApp Business Account (WABA) ID', inputMode: 'numeric', hint: 'The id of your WhatsApp Business Account.' },
  ],
};

export const emptyForm = (channel: ConnectionChannel): Record<string, string> => Object.fromEntries(FIELDS[channel].map((f) => [f.key, '']));

/** Checks what was typed with the same rules the server applies, and says what is wrong with each field. */
export function validateForm(channel: ConnectionChannel, values: Record<string, string>): { ok: true; data: Record<string, string> } | { ok: false; errors: Record<string, string> } {
  const r = (channel === 'sms' ? twilioConnectSchema : myoperatorConnectSchema).safeParse(values);
  if (r.success) return { ok: true, data: r.data as Record<string, string> };
  const errors: Record<string, string> = {};
  for (const i of r.error.issues) errors[String(i.path[0] ?? 'form')] ??= i.message;
  return { ok: false, errors };
}

/** The server's refusal of a connect comes back with the reason in `details.message`; fall back to the general message. */
export function refusalText(details: unknown, fallback: string): string {
  const m = (details as { message?: unknown } | null | undefined)?.message;
  return typeof m === 'string' && m ? m : fallback;
}
