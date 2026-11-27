import { Global, Module } from '@nestjs/common';
import { AuthController, MeController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { SessionGuard } from './session.guard';
import { SessionService } from './session.service';

@Global()
@Module({
  controllers: [AuthController, MeController],
  providers: [AuthService, PasswordService, SessionService, SessionGuard],
  exports: [AuthService, SessionService, SessionGuard, PasswordService],
})
export class AuthModule {}
