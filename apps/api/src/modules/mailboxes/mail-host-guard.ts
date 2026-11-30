import { lookup, Resolver as DnsResolver } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { IMAP_PORTS, SMTP_PORTS } from '@niansmail/shared';

/**
 * Connecting a mailbox makes this server open a connection to an address a user typed. Unchecked, that lets any
 * signed-in user probe the network the API runs in (the database, cloud metadata, other services). So a mail server must
 * resolve only to public addresses and sit on a standard mail port, and the connection is then made to the address that
 * was checked (not looked up again), so a name that changes its answer in between gains nothing.
 */
export class MailHostError extends Error {}

const blocked = new BlockList();
const V4: [string, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];
const V6: [string, number][] = [
  ['::', 96], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 32], ['2001:db8::', 32], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
];
for (const [net, bits] of V4) blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of V6) blocked.addSubnet(net, bits, 'ipv6');

/** True only for an address on the public internet. Anything unparseable counts as not public. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  if (family === 4) return !blocked.check(address, 'ipv4');
  // An IPv4 address written inside IPv6 (::ffff:7f00:1, ::ffff:127.0.0.1, 0:0:0:0:0:ffff:7f00:1 ...) must be judged as the IPv4
  // address it is. The URL parser writes every spelling of an IPv6 address the same way, so one pattern covers them all.
  let normal = address;
  try { normal = new URL(`http://[${address}]/`).hostname.slice(1, -1); } catch { return false; }
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(normal);
  if (mapped) {
    const a = parseInt(mapped[1]!, 16);
    const b = parseInt(mapped[2]!, 16);
    return isPublicAddress(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`);
  }
  address = normal;
  return !blocked.check(address, 'ipv6');
}

export type Resolver = (host: string) => Promise<{ address: string; family: number }[]>;

/**
 * Production lookups go through c-ares (its own sockets, a real timeout), not getaddrinfo: getaddrinfo runs on the small
 * thread pool the server shares with password hashing and file access, and a name server that never answers would hold
 * those threads. Only names a public DNS server answers are accepted, so hosts-file entries and odd numeric spellings of
 * addresses ("127.1", "2130706433") simply do not resolve.
 */
const caresResolver: Resolver = async (host) => {
  const r = new DnsResolver({ timeout: 2500, tries: 2 });
  const [v4, v6] = await Promise.allSettled([r.resolve4(host), r.resolve6(host)]);
  return [
    ...(v4.status === 'fulfilled' ? v4.value.map((address) => ({ address, family: 4 })) : []),
    ...(v6.status === 'fulfilled' ? v6.value.map((address) => ({ address, family: 6 })) : []),
  ];
};
/** Development only: the operating system's lookup, so "localhost" works for local test mail servers. */
const systemResolver: Resolver = (host) => lookup(host, { all: true, verbatim: true });

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms).unref())]);

/** One message for "no such name" and "names an internal address", so the error cannot be used to map internal DNS names. */
const refusal = (host: string) => `We could not connect to ${host}. Check the spelling, and use your email provider's public mail server name.`;

/**
 * Returns the address to connect to. With `relaxed` (development and tests only) private addresses are allowed,
 * because a local test mail server lives on loopback.
 */
export async function resolveMailHost(host: string, opts: { relaxed: boolean; resolver?: Resolver }): Promise<string> {
  const literal = isIP(host);
  let addresses: { address: string; family: number }[];
  if (literal) {
    addresses = [{ address: host, family: literal }];
  } else {
    try {
      addresses = await withTimeout((opts.resolver ?? (opts.relaxed ? systemResolver : caresResolver))(host), 6000);
    } catch {
      throw new MailHostError(refusal(host));
    }
  }
  if (addresses.length === 0) throw new MailHostError(refusal(host));
  if (!opts.relaxed && addresses.some((a) => !isPublicAddress(a.address))) throw new MailHostError(refusal(host));
  return (addresses.find((a) => a.family === 4) ?? addresses[0]!).address;
}

export function assertMailPort(kind: 'smtp' | 'imap', port: number, relaxed: boolean): void {
  if (relaxed) return;
  const allowed: readonly number[] = kind === 'smtp' ? SMTP_PORTS : IMAP_PORTS;
  if (!allowed.includes(port)) {
    throw new MailHostError(`Port ${port} is not a standard ${kind.toUpperCase()} port. Use ${allowed.join(', ')}.`);
  }
}
