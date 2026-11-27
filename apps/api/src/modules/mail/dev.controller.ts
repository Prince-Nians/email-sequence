import { Controller, Get } from '@nestjs/common';
import { DevMailer } from './mailer';

/** Development only: lets you read the emails the app would have sent. Not registered in production. */
@Controller('dev')
export class DevController {
  constructor(private readonly mailer: DevMailer) {}
  @Get('outbox')
  outbox() { return { data: this.mailer.outbox }; }
}
