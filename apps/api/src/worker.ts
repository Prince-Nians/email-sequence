import './common/load-env';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { loadConfig } from './common/config';

/**
 * Worker process entrypoint. Same codebase as the API, no HTTP listener.
 * M5 registers the scheduled_actions claim loop here (see WORKFLOW_ENGINE.md).
 */
async function bootstrap() {
  loadConfig();
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  app.get(Logger).log('Worker started (no job processors registered yet)');
}
void bootstrap();
