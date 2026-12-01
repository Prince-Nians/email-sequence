import { describe, expect, it } from 'vitest';
import { emptyForm, FIELDS, refusalText, validateForm } from './connection-form';

const SID = `AC${'a1'.repeat(16)}`;
const TOKEN = 'b2c3'.repeat(8);

describe('the forms', () => {
  it('ask for the details each provider needs, with the secret ones marked', () => {
    expect(FIELDS.sms.map((f) => f.key)).toEqual(['accountSid', 'authToken', 'phoneNumber']);
    expect(FIELDS.whatsapp.map((f) => f.key)).toEqual(['apiKey', 'companyId', 'phoneNumberId', 'wabaId']);
    expect(FIELDS.sms.filter((f) => f.secret).map((f) => f.key)).toEqual(['authToken']);
    expect(FIELDS.whatsapp.filter((f) => f.secret).map((f) => f.key)).toEqual(['apiKey']);
    expect(emptyForm('sms')).toEqual({ accountSid: '', authToken: '', phoneNumber: '' });
  });
});

describe('validateForm', () => {
  it('accepts good SMS details and tidies the number', () => {
    expect(validateForm('sms', { accountSid: SID, authToken: TOKEN, phoneNumber: '+1 (555) 555-0100' })).toEqual({ ok: true, data: { accountSid: SID, authToken: TOKEN, phoneNumber: '+15555550100' } });
  });
  it('names each wrong field, in words, for SMS and for WhatsApp', () => {
    const sms = validateForm('sms', emptyForm('sms'));
    expect(sms.ok).toBe(false);
    expect(Object.keys(!sms.ok ? sms.errors : {}).sort()).toEqual(['accountSid', 'authToken', 'phoneNumber']);
    const wa = validateForm('whatsapp', { apiKey: 'x', companyId: '', phoneNumberId: 'abc', wabaId: '2222222222222222' });
    expect(!wa.ok && Object.keys(wa.errors).sort()).toEqual(['apiKey', 'companyId', 'phoneNumberId']);
  });
});

describe('refusalText', () => {
  it('uses the reason the server gave, and falls back when there is none', () => {
    expect(refusalText({ ok: false, message: 'That number is not on this Twilio account.' }, 'Nothing was saved.')).toBe('That number is not on this Twilio account.');
    for (const none of [undefined, null, {}, { message: 5 }, { message: '' }, 'text']) expect(refusalText(none, 'Nothing was saved.')).toBe('Nothing was saved.');
  });
});
