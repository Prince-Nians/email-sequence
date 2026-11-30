import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { open, seal } from './crypto.service';

const key = randomBytes(32);
const AAD = 'mailbox:ws-1:mb-1';

describe('secret encryption (AES-256-GCM)', () => {
  it('round-trips a secret and never stores it readable', () => {
    const s = seal(key, 1, 'my app password', AAD);
    expect(s.keyVersion).toBe(1);
    expect(Buffer.from(s.ciphertext, 'base64').toString('utf8')).not.toContain('app password');
    expect(s.ciphertext).not.toContain('app password');
    expect(open(key, s, AAD)).toBe('my app password');
  });

  it('uses a fresh IV every time, so equal secrets look different', () => {
    const a = seal(key, 1, 'same', AAD);
    const b = seal(key, 1, 'same', AAD);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('refuses to open a value copied onto another row (the row id is part of what is checked)', () => {
    const s = seal(key, 1, 'secret', AAD);
    expect(() => open(key, s, 'mailbox:ws-2:mb-1')).toThrow(/could not be decrypted/);
    expect(() => open(key, s, 'mailbox:ws-1:mb-2')).toThrow(/could not be decrypted/);
  });

  it('refuses a tampered value and a different key, with the same message either way', () => {
    const s = seal(key, 1, 'secret', AAD);
    const raw = Buffer.from(s.ciphertext, 'base64');
    raw[0] = raw[0]! ^ 1;
    expect(() => open(key, { ...s, ciphertext: raw.toString('base64') }, AAD)).toThrow(/could not be decrypted/);
    expect(() => open(randomBytes(32), s, AAD)).toThrow(/could not be decrypted/);
  });

  it('rejects malformed stored values instead of guessing', () => {
    expect(() => open(key, { ciphertext: 'AAAA', iv: 'AAAA' }, AAD)).toThrow(/malformed/);
  });

  it('handles any text, including non-ASCII and quotes', () => {
    const text = 'pässwörd "quoted" \\ ✓ 密码';
    expect(open(key, seal(key, 1, text, AAD), AAD)).toBe(text);
  });
});
