import { describe, expect, it } from 'vitest';
import { assertMailPort, isPublicAddress, MailHostError, resolveMailHost, type Resolver } from './mail-host-guard';

describe('which addresses count as public', () => {
  it('accepts ordinary public addresses', () => {
    for (const a of ['8.8.8.8', '142.250.80.109', '52.96.108.34', '2607:f8b0:4004:c07::6c', '2a00:1450:4001:828::200e']) expect(isPublicAddress(a), a).toBe(true);
  });

  it('refuses loopback, private, link-local (cloud metadata), shared and reserved IPv4', () => {
    for (const a of ['127.0.0.1', '127.8.8.8', '10.0.0.5', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '198.18.0.1', '192.0.2.10']) {
      expect(isPublicAddress(a), a).toBe(false);
    }
  });

  it('refuses the private edges only: addresses just outside them are public', () => {
    for (const a of ['172.15.255.255', '172.32.0.1', '11.0.0.1', '100.63.255.255', '100.128.0.1', '192.167.255.255', '169.253.255.255']) expect(isPublicAddress(a), a).toBe(true);
  });

  it('refuses loopback, unique-local, link-local, multicast and documentation IPv6', () => {
    for (const a of ['::1', '::', 'fc00::1', 'fd12:3456:789a::1', 'fe80::1', 'ff02::1', '2001:db8::1', '64:ff9b::7f00:1', '64:ff9b:1::1', '::7f00:1']) expect(isPublicAddress(a), a).toBe(false);
  });

  it('judges an IPv4 address written inside IPv6 as the IPv4 address it is', () => {
    expect(isPublicAddress('::ffff:127.0.0.1')).toBe(false);
    expect(isPublicAddress('::ffff:7f00:1')).toBe(false);
    expect(isPublicAddress('::ffff:10.1.2.3')).toBe(false);
    expect(isPublicAddress('::ffff:a9fe:a9fe')).toBe(false); // 169.254.169.254
    expect(isPublicAddress('::ffff:8.8.8.8')).toBe(true);
  });

  it('refuses anything that is not an address', () => {
    for (const a of ['', 'localhost', 'example.com', '999.1.1.1', '1.2.3']) expect(isPublicAddress(a), a).toBe(false);
  });
});

const answers = (map: Record<string, string[]>): Resolver => async (host) => {
  const list = map[host];
  if (!list) throw new Error('ENOTFOUND');
  return list.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
};

describe('resolving a mail server name', () => {
  it('returns the vetted public address to connect to, preferring IPv4', async () => {
    const resolver = answers({ 'smtp.example.test': ['2607:f8b0::1', '203.0.114.7'] });
    expect(await resolveMailHost('smtp.example.test', { relaxed: false, resolver })).toBe('203.0.114.7');
  });

  it('refuses a name that points at an internal address', async () => {
    const resolver = answers({ 'evil.example.test': ['10.0.0.8'], 'meta.example.test': ['169.254.169.254'], 'lo.example.test': ['127.0.0.1'] });
    for (const h of ['evil.example.test', 'meta.example.test', 'lo.example.test']) {
      await expect(resolveMailHost(h, { relaxed: false, resolver })).rejects.toThrow(MailHostError);
    }
  });

  it('refuses a name if any one of its addresses is internal (a mixed answer is how rebinding tricks start)', async () => {
    const resolver = answers({ 'mixed.example.test': ['203.0.114.7', '192.168.0.9'] });
    await expect(resolveMailHost('mixed.example.test', { relaxed: false, resolver })).rejects.toThrow(/could not connect to/);
  });

  it('refuses an internal address typed directly, and accepts a public one', async () => {
    await expect(resolveMailHost('127.0.0.1', { relaxed: false })).rejects.toThrow(/could not connect to/);
    await expect(resolveMailHost('169.254.169.254', { relaxed: false })).rejects.toThrow(/could not connect to/);
    expect(await resolveMailHost('203.0.114.7', { relaxed: false })).toBe('203.0.114.7');
  });

  it('gives the same answer for a name that does not exist and a name that points inside, so internal DNS names cannot be mapped', async () => {
    const resolver = answers({ 'inside.example.test': ['10.0.0.8'] });
    const missing = await resolveMailHost('missing.example.test', { relaxed: false, resolver }).catch((e: Error) => e.message);
    const inside = await resolveMailHost('inside.example.test', { relaxed: false, resolver }).catch((e: Error) => e.message);
    expect(missing).toBe(`We could not connect to missing.example.test. Check the spelling, and use your email provider's public mail server name.`);
    expect(inside.replace('inside.example.test', 'missing.example.test')).toBe(missing);
  });

  it('refuses odd numeric spellings of loopback: public DNS does not answer for them, so they never resolve', async () => {
    for (const h of ['127.1', '2130706433', '0x7f000001', '0.0.0.0', 'localhost']) {
      await expect(resolveMailHost(h, { relaxed: false, resolver: answers({}) }), h).rejects.toThrow(/could not connect to/);
    }
  });

  it('connects to the address it checked, not to the name it was given', async () => {
    // Whatever the system makes of an odd spelling, the address that was vetted is the one returned for connecting.
    const addr = await resolveMailHost('203.0.114.7', { relaxed: false });
    expect(addr).toBe('203.0.114.7');
    expect(await resolveMailHost('mail.example.test', { relaxed: false, resolver: answers({ 'mail.example.test': ['203.0.114.9'] }) })).toBe('203.0.114.9');
  });

  it('says so when the name does not exist', async () => {
    await expect(resolveMailHost('nope.example.test', { relaxed: false, resolver: answers({}) })).rejects.toThrow(/could not connect to nope\.example\.test/);
  });

  it('allows internal addresses only in the relaxed development mode', async () => {
    expect(await resolveMailHost('127.0.0.1', { relaxed: true })).toBe('127.0.0.1');
    expect(await resolveMailHost('lo.example.test', { relaxed: true, resolver: answers({ 'lo.example.test': ['10.0.0.8'] }) })).toBe('10.0.0.8');
  });
});

describe('ports', () => {
  it('accepts the standard mail ports and refuses others, so a mailbox cannot be aimed at an arbitrary service', () => {
    for (const p of [25, 465, 587, 2525]) expect(() => assertMailPort('smtp', p, false)).not.toThrow();
    for (const p of [143, 993]) expect(() => assertMailPort('imap', p, false)).not.toThrow();
    for (const p of [22, 80, 443, 3306, 5432, 6379, 8080]) expect(() => assertMailPort('smtp', p, false)).toThrow(MailHostError);
    expect(() => assertMailPort('imap', 465, false)).toThrow(/not a standard IMAP port/);
    expect(() => assertMailPort('smtp', 993, false)).toThrow(/not a standard SMTP port/);
  });

  it('allows any port in the relaxed development mode', () => {
    expect(() => assertMailPort('smtp', 54321, true)).not.toThrow();
  });
});
