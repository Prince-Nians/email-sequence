import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

/** argon2id with OWASP's minimum parameters (19 MiB, 2 passes, 1 lane). */
const OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

@Injectable()
export class PasswordService {
  /** Verified against when the account does not exist, so response time does not reveal it. */
  private readonly decoy = argon2.hash('decoy-password-never-matches', OPTIONS);

  hash(password: string): Promise<string> { return argon2.hash(password, OPTIONS); }

  async verify(hash: string | null | undefined, password: string): Promise<boolean> {
    if (!hash) { await argon2.verify(await this.decoy, password).catch(() => false); return false; }
    return argon2.verify(hash, password).catch(() => false);
  }
}
