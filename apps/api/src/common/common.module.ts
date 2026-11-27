import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service';
import { PrismaService } from './prisma.service';
import { RateLimiter } from './rate-limiter';

@Global()
@Module({ providers: [PrismaService, AuditService, RateLimiter], exports: [PrismaService, AuditService, RateLimiter] })
export class CommonModule {}
