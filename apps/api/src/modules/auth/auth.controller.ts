import { Body, Controller, Get, HttpCode, Patch, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  forgotPasswordSchema, loginSchema, resetPasswordSchema, signupSchema, updateProfileSchema, verifyEmailSchema,
  type LoginInput, type SignupInput,
} from '@niansmail/shared';
import { z } from 'zod';
import { clientIp } from '../../common/client-ip';
import { ZodPipe } from '../../common/zod.pipe';
import { AuthService, type ClientMeta } from './auth.service';
import { CurrentAuth, SessionGuard, type AuthedSession } from './session.guard';
import { SessionService } from './session.service';

const meta = (req: Request): ClientMeta => ({ ip: clientIp(req), userAgent: req.get('user-agent') });
const ok = { data: { ok: true } };

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly sessions: SessionService) {}

  @Post('register')
  async register(@Body(new ZodPipe(signupSchema)) body: SignupInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const r = await this.auth.register(body, meta(req));
    this.sessions.setCookies(res, r.token, r.csrf, r.expiresAt);
    return { data: r.me };
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body(new ZodPipe(loginSchema)) body: LoginInput, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const r = await this.auth.login(body, meta(req));
    this.sessions.setCookies(res, r.token, r.csrf, r.expiresAt);
    return { data: r.me };
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async logout(@CurrentAuth() s: AuthedSession, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(s.id, s.userId, meta(req));
    this.sessions.clearCookies(res);
    return ok;
  }

  @Post('verify-email')
  @HttpCode(200)
  async verifyEmail(@Body(new ZodPipe(verifyEmailSchema)) body: z.infer<typeof verifyEmailSchema>, @Req() req: Request) {
    await this.auth.verifyEmail(body.token, meta(req));
    return ok;
  }

  @Post('resend-verification')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  async resend(@CurrentAuth() s: AuthedSession) {
    await this.auth.resendVerification(s.userId);
    return ok;
  }

  @Post('forgot-password')
  @HttpCode(200)
  async forgot(@Body(new ZodPipe(forgotPasswordSchema)) body: z.infer<typeof forgotPasswordSchema>, @Req() req: Request) {
    await this.auth.forgotPassword(body.email, meta(req));
    return ok;
  }

  @Post('reset-password')
  @HttpCode(200)
  async reset(@Body(new ZodPipe(resetPasswordSchema)) body: z.infer<typeof resetPasswordSchema>, @Req() req: Request) {
    await this.auth.resetPassword(body.token, body.password, meta(req));
    return ok;
  }
}

@Controller('me')
@UseGuards(SessionGuard)
export class MeController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  async me(@CurrentAuth() s: AuthedSession) {
    return { data: await this.auth.buildMe(s.userId, s.activeWorkspaceId) };
  }

  @Patch()
  async update(@CurrentAuth() s: AuthedSession, @Body(new ZodPipe(updateProfileSchema)) body: z.infer<typeof updateProfileSchema>) {
    await this.auth.updateName(s.userId, body.name);
    return { data: await this.auth.buildMe(s.userId, s.activeWorkspaceId) };
  }
}
