import { describe, expect, it } from 'vitest';
import { safeNext } from './api';

describe('safeNext (open redirect protection)', () => {
  it('keeps normal in-app paths, queries and hashes', () => {
    expect(safeNext('/dashboard')).toBe('/dashboard');
    expect(safeNext('/invite?token=abc_DEF-123')).toBe('/invite?token=abc_DEF-123');
    expect(safeNext('/settings/team#members')).toBe('/settings/team#members');
  });
  it('falls back for external, protocol-relative and scheme URLs', () => {
    for (const bad of ['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)', 'evil.com', '', undefined]) {
      expect(safeNext(bad as string | undefined)).toBe('/dashboard');
    }
  });
  it('falls back when tabs, newlines or other control characters could be stripped by the browser', () => {
    for (const bad of ['/\t/evil.com', '/\n/evil.com', '/\r/evil.com', '/ /evil.com', '/\u0000/evil.com', '/a\tb']) {
      expect(safeNext(bad)).toBe('/dashboard');
    }
  });
  it('uses the first value of repeated parameters and a custom fallback', () => {
    expect(safeNext(['/campaigns', '//evil.com'])).toBe('/campaigns');
    expect(safeNext('//evil.com', '/login')).toBe('/login');
  });
});
