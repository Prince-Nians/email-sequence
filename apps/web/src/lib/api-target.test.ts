import { describe, expect, it } from 'vitest';
import { describeApiTarget, normalizeApiUrl } from './api-target';

describe('normalizeApiUrl', () => {
  it('accepts a clean address unchanged', () => {
    expect(normalizeApiUrl('https://niansmail-api.onrender.com')).toBe('https://niansmail-api.onrender.com');
  });
  it('forgives spaces, trailing slashes and a pasted /api/v1 (each one used to turn into a failing request)', () => {
    expect(normalizeApiUrl('  https://niansmail-api.onrender.com/ ')).toBe('https://niansmail-api.onrender.com');
    expect(normalizeApiUrl('https://niansmail-api.onrender.com/api/v1')).toBe('https://niansmail-api.onrender.com');
    expect(normalizeApiUrl('https://niansmail-api.onrender.com/api/v1/')).toBe('https://niansmail-api.onrender.com');
    expect(normalizeApiUrl('https://niansmail-api.onrender.com/api')).toBe('https://niansmail-api.onrender.com');
  });
  it('falls back to localhost only when nothing usable is set', () => {
    expect(normalizeApiUrl(undefined)).toBe('http://localhost:4000');
    expect(normalizeApiUrl('')).toBe('http://localhost:4000');
    expect(normalizeApiUrl('   ')).toBe('http://localhost:4000');
  });
});

describe('describeApiTarget', () => {
  it('names the problem for the operator without revealing paths', () => {
    expect(describeApiTarget(undefined)).toMatch(/not set/);
    expect(describeApiTarget('niansmail-api.onrender.com')).toMatch(/not a valid URL/);
    expect(describeApiTarget('https://niansmail-api.onrender.com/api/v1/')).toBe('https://niansmail-api.onrender.com');
  });
});
