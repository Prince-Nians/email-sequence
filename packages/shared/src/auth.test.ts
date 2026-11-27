import { describe, expect, it } from 'vitest';
import { loginSchema, passwordStrength, signupSchema } from './auth';

describe('auth schemas', () => {
  it('normalizes email and accepts a valid signup', () => {
    const r = signupSchema.parse({ name: '  Ada Lovelace ', email: ' Ada@Example.COM ', password: 'correct horse 9' });
    expect(r).toEqual({ name: 'Ada Lovelace', email: 'ada@example.com', password: 'correct horse 9' });
  });
  it('returns fixable messages per field', () => {
    const r = signupSchema.safeParse({ name: '', email: 'nope', password: 'short' });
    expect(r.success).toBe(false);
    if (!r.success) {
      const m = Object.fromEntries(r.error.issues.map((i) => [i.path[0], i.message]));
      expect(m.name).toMatch(/name/);
      expect(m.email).toMatch(/valid email/);
      expect(m.password).toMatch(/10 characters/);
    }
  });
  it('refuses control characters and line breaks in names (email subject injection)', () => {
    expect(signupSchema.safeParse({ name: 'Ada\r\nBcc: x@evil.com', email: 'a@b.co', password: 'correct horse battery 9' }).success).toBe(false);
    expect(signupSchema.safeParse({ name: 'Ada Lovelace', email: 'a@b.co', password: 'correct horse battery 9' }).success).toBe(true);
  });
  it('login only requires a non-empty password (never reveal rules at login)', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
  });
  it('rates password strength', () => {
    expect(passwordStrength('abc').label).toBe('Too short');
    expect(passwordStrength('aaaaaaaaaaaa').label).toBe('Weak');
    expect(passwordStrength('abcdefghij').score).toBe(1);
    expect(passwordStrength('Abcdefghij1').score).toBeGreaterThanOrEqual(2);
    expect(passwordStrength('Correct-Horse-Battery-9').label).toBe('Strong');
  });
});
