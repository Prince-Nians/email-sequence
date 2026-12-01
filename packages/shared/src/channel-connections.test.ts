import { describe, expect, it } from 'vitest';
import { e164Schema, hintOf, isConnectionChannel, myoperatorConnectSchema, parseTemplateVariables, PROVIDER_FOR, twilioConnectSchema, whatsappTestSchema } from './channel-connections';

const SID = `AC${'a1'.repeat(16)}`;
const TOKEN = 'b2'.repeat(16);

describe('phone numbers', () => {
  it('accepts E.164 and removes the spaces, dashes and brackets people type', () => {
    expect(e164Schema.parse('+1 (815) 984-5508')).toBe('+18159845508');
    expect(e164Schema.parse(' +44 20 7946 0958 ')).toBe('+442079460958');
  });
  it('refuses a number without a country code, letters, or something too short or long', () => {
    for (const bad of ['8159845508', '+0123456789', '+1', '+1234567890123456', 'phone', '', '+1 555 abc 1234']) expect(e164Schema.safeParse(bad).success).toBe(false);
  });
});

describe('Twilio details', () => {
  it('accepts a well-formed account', () => {
    expect(twilioConnectSchema.parse({ accountSid: SID, authToken: TOKEN, phoneNumber: '+1 555 555 0100' })).toEqual({ accountSid: SID, authToken: TOKEN, phoneNumber: '+15555550100' });
  });
  it('says what is wrong with each field, in words', () => {
    const r = twilioConnectSchema.safeParse({ accountSid: 'SK123', authToken: 'short', phoneNumber: '123' });
    expect(r.success).toBe(false);
    const msgs = !r.success ? Object.fromEntries(r.error.issues.map((i) => [i.path.join('.'), i.message])) : {};
    expect(msgs.accountSid).toMatch(/starts with AC/);
    expect(msgs.authToken).toMatch(/32 letters and digits/);
    expect(msgs.phoneNumber).toMatch(/country code/);
  });
  it('refuses an Account SID that is an API key (SK...) or has stray characters', () => {
    expect(twilioConnectSchema.safeParse({ accountSid: `SK${'a1'.repeat(16)}`, authToken: TOKEN, phoneNumber: '+15555550100' }).success).toBe(false);
    expect(twilioConnectSchema.safeParse({ accountSid: `${SID}\n`, authToken: TOKEN, phoneNumber: '+15555550100' }).success).toBe(true); // trimmed
    expect(twilioConnectSchema.safeParse({ accountSid: `${SID}x`, authToken: TOKEN, phoneNumber: '+15555550100' }).success).toBe(false);
  });
});

describe('MyOperator details', () => {
  const ok = { apiKey: 'k'.repeat(40), companyId: '0123456789abcdef', phoneNumberId: '1111111111111111', wabaId: '2222222222222222' };
  it('accepts well-formed details and trims them', () => {
    expect(myoperatorConnectSchema.parse({ ...ok, apiKey: `  ${ok.apiKey} ` })).toEqual(ok);
  });
  it('refuses a short or spaced key, a company id with odd characters, and non-numeric ids', () => {
    expect(myoperatorConnectSchema.safeParse({ ...ok, apiKey: 'short' }).success).toBe(false);
    expect(myoperatorConnectSchema.safeParse({ ...ok, apiKey: 'has a space inside the key 123456' }).success).toBe(false);
    expect(myoperatorConnectSchema.safeParse({ ...ok, apiKey: `${'k'.repeat(20)}\u0000${'k'.repeat(20)}` }).success).toBe(false);
    expect(myoperatorConnectSchema.safeParse({ ...ok, companyId: 'abc/../x' }).success).toBe(false);
    expect(myoperatorConnectSchema.safeParse({ ...ok, phoneNumberId: '12ab' }).success).toBe(false);
    expect(myoperatorConnectSchema.safeParse({ ...ok, wabaId: '' }).success).toBe(false);
  });
});

describe('helpers', () => {
  it('shows only the end of an identifier', () => {
    expect(hintOf(SID, 'AC')).toBe(`AC…${SID.slice(-4)}`);
    expect(hintOf('0123456789abcdef')).toBe('…cdef');
  });
  it('knows the channels and which provider serves each', () => {
    expect(isConnectionChannel('sms')).toBe(true);
    expect(isConnectionChannel('email')).toBe(false);
    expect(isConnectionChannel('__proto__')).toBe(false);
    expect(PROVIDER_FOR).toEqual({ whatsapp: 'myoperator', sms: 'twilio' });
  });
});

describe('template variables', () => {
  it('reads name: value lines, allowing = and our own {{...|fallback}} values', () => {
    expect(parseTemplateVariables('customer_name: {{first_name|there}}\nsale_month = June\n\n')).toEqual({ vars: { customer_name: '{{first_name|there}}', sale_month: 'June' }, problems: [] });
    expect(parseTemplateVariables(undefined)).toEqual({ vars: {}, problems: [] });
  });
  it('reports a line that is not a variable, a repeat, a long value and too many', () => {
    expect(parseTemplateVariables('just words').problems[0]).toMatch(/not a variable/);
    expect(parseTemplateVariables('a: 1\na: 2').problems[0]).toMatch(/listed twice/);
    expect(parseTemplateVariables(`a: ${'x'.repeat(501)}`).problems[0]).toMatch(/too long/);
    expect(parseTemplateVariables(Array.from({ length: 11 }, (_, i) => `v${i}: 1`).join('\n')).problems.at(-1)).toMatch(/10 variables or fewer/);
    expect(parseTemplateVariables('bad name: 1').problems[0]).toMatch(/not a variable/);
  });
});

describe('a WhatsApp test', () => {
  const base = { countryCode: '91', number: '70110 69829', mode: 'template', templateName: 'start_chat', confirmed: true };
  it('accepts a template or a text test, tidies the number, and defaults the language', () => {
    expect(whatsappTestSchema.parse(base)).toMatchObject({ countryCode: '91', number: '7011069829', language: 'en', templateName: 'start_chat' });
    expect(whatsappTestSchema.parse({ countryCode: '1', number: '555-555-0100', mode: 'text', message: 'Hello', confirmed: true }).number).toBe('5555550100');
  });
  it('needs the person to confirm, a template or a message, and a sensible number', () => {
    const issues = (x: object) => { const r = whatsappTestSchema.safeParse(x); return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`); };
    expect(issues({ ...base, confirmed: false }).join()).toMatch(/confirmed: Confirm that this person agreed/);
    expect(issues({ ...base, confirmed: undefined }).join()).toMatch(/confirmed/);
    expect(issues({ ...base, templateName: undefined }).join()).toMatch(/templateName: Choose the template/);
    expect(issues({ ...base, mode: 'text' }).join()).toMatch(/message: Write the message/);
    expect(issues({ ...base, countryCode: '+91' }).join()).toMatch(/countryCode/);
    expect(issues({ ...base, number: '12' }).join()).toMatch(/number/);
    expect(issues({ ...base, countryCode: '123', number: '1234567890123' }).join()).toMatch(/too long/);
    expect(issues({ ...base, templateName: '../x' }).join()).toMatch(/templateName/);
    expect(issues({ ...base, variables: 'oops' }).join()).toMatch(/variables: .*not a variable/);
  });
});
