import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service';
import { CryptoService } from './crypto.service';
import { PrismaService } from './prisma.service';
import { RateLimiter } from './rate-limiter';

@Global()
@Module({ providers: [PrismaService, AuditService, RateLimiter, CryptoService], exports: [PrismaService, AuditService, RateLimiter, CryptoService] })
export class CommonModule {}
