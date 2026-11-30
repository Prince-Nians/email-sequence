import type { MailboxDto } from '@niansmail/shared';
import { describe, expect, it } from 'vitest';
import { newStep, type Step } from '@/features/sequence/model';
import { describeTestResult, emailStepsInOrder, senderFor, testBlockReason } from './test-send';

const mb = (id: string, status: MailboxDto['status']) => ({ id, email: `${id}@example.test`, status } as MailboxDto);
const withBranches = (): Step[] => {
  const cond = { ...newStep('condition', 'c'), yes: [newStep('email', 'yes1'), newStep('wait', 'w1')], no: [newStep('email', 'no1')] };
  return [newStep('email', 'a'), newStep('wait', 'w'), cond, newStep('email', 'last')];
};

describe('which emails a test covers', () => {
  it('lists email steps in the order a lead meets them, including inside if/else branches', () => {
    expect(emailStepsInOrder(withBranches()).map((s) => s.id)).toEqual(['a', 'yes1', 'no1', 'last']);
    expect(emailStepsInOrder([])).toEqual([]);
    expect(emailStepsInOrder([newStep('wait', 'w'), newStep('stop', 's')])).toEqual([]);
  });
});

describe('which mailbox sends the test', () => {
  it('uses the chosen mailbox, otherwise the first connected one', () => {
    const list = [mb('a', 'error'), mb('b', 'connected'), mb('c', 'connected')];
    expect(senderFor(list, 'c')?.id).toBe('c');
    expect(senderFor(list, null)?.id).toBe('b');
    expect(senderFor(list, 'gone')?.id).toBe('b'); // a removed mailbox falls back
    expect(senderFor([mb('a', 'error')], null)).toBeUndefined();
    expect(senderFor(undefined, null)).toBeUndefined();
  });

  it('says why a test cannot be sent, and nothing when it can', () => {
    expect(testBlockReason(undefined, undefined)).toMatch(/Checking/);
    expect(testBlockReason([], undefined)).toMatch(/Connect a mailbox first/);
    expect(testBlockReason([mb('a', 'error')], undefined)).toMatch(/No mailbox is working/);
    expect(testBlockReason([mb('a', 'paused')], mb('a', 'paused'))).toMatch(/a@example\.test is paused/);
    expect(testBlockReason([mb('a', 'connected')], mb('a', 'connected'))).toBe('');
  });
});

describe('result wording', () => {
  it('says where a sent test went, and gives the reason and the server reply when it failed', () => {
    expect(describeTestResult({ ok: true, to: 'me@x.test', subject: '[Test] Hi' })).toEqual({ ok: true, text: 'Sent "[Test] Hi" to me@x.test. Check that inbox.' });
    expect(describeTestResult({ ok: false, to: 'me@x.test', subject: 's', message: 'The mail server refused the recipient address.', detail: '550 user unknown' }))
      .toEqual({ ok: false, text: 'The mail server refused the recipient address. The server said: 550 user unknown' });
    expect(describeTestResult({ ok: false, to: 'a', subject: 's' }).text).toBe('The test email could not be sent.');
  });
});
