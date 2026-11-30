import { Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { loadConfig } from './config';

/** What is stored for one secret: base64 text, safe to keep in a column. */
export interface Sealed { ciphertext: string; iv: string; keyVersion: number }

const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * AES-256-GCM with a fresh random IV per value. `aad` (authenticated data) is not stored and not secret; it binds the
 * ciphertext to the row it belongs to, so copying a value onto another row (or another workspace's row) fails to open.
 */
export function seal(key: Buffer, keyVersion: number, plaintext: string, aad: string): Sealed {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return { ciphertext: Buffer.concat([body, cipher.getAuthTag()]).toString('base64'), iv: iv.toString('base64'), keyVersion };
}

export function open(key: Buffer, sealed: Pick<Sealed, 'ciphertext' | 'iv'>, aad: string): string {
  const raw = Buffer.from(sealed.ciphertext, 'base64');
  const iv = Buffer.from(sealed.iv, 'base64');
  if (iv.length !== IV_BYTES || raw.length < TAG_BYTES) throw new Error('The stored secret is malformed.');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
  try {
    return Buffer.concat([decipher.update(raw.subarray(0, raw.length - TAG_BYTES)), decipher.final()]).toString('utf8');
  } catch {
    // Wrong key, wrong row or tampered data all look the same on purpose; the cause is never printed.
    throw new Error('The stored secret could not be decrypted.');
  }
}

/**
 * Encrypts secrets (mailbox passwords, later OAuth tokens) with the key from ENCRYPTION_KEY. Values record the key
 * version they were sealed with so a new key can be introduced later and old values re-sealed in the background.
 */
@Injectable()
export class CryptoService {
  static readonly CURRENT_VERSION = 1;
  private readonly keys = new Map<number, Buffer>([[CryptoService.CURRENT_VERSION, Buffer.from(loadConfig().ENCRYPTION_KEY, 'base64')]]);

  seal(plaintext: string, aad: string): Sealed {
    return seal(this.keys.get(CryptoService.CURRENT_VERSION)!, CryptoService.CURRENT_VERSION, plaintext, aad);
  }

  open(sealed: Sealed, aad: string): string {
    const key = this.keys.get(sealed.keyVersion);
    if (!key) throw new Error('The stored secret was sealed with a key this server does not have.');
    return open(key, sealed, aad);
  }
}
