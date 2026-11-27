import { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { loadConfig, webOrigins } from './common/config';
import { originCheck } from './common/origin.middleware';

export function configureApp(app: INestApplication): void {
  const config = loadConfig();
  app.useLogger(app.get(Logger));
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.use(cookieParser());
  app.use(originCheck(webOrigins(config)));
  app.enableCors({ origin: webOrigins(config), credentials: true });
  app.enableShutdownHooks();
}
