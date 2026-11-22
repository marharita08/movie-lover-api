import { ValidationPipe } from '@nestjs/common';
import { ConfigType } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

import { AppModule } from './app.module';
import { appConfig } from './config';
import { injectUserMiddleware } from './modules/auth/middleware/inject-user.middleware';
import { HEALTH_PATH } from './modules/health/const/health-path';
import { setupSwagger } from './swagger/setup-swagger';
import { skipTracingMiddleware } from './tracing/trace-log';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();

  const config = app.get<ConfigType<typeof appConfig>>(appConfig.KEY);

  app.use(`/${HEALTH_PATH}`, skipTracingMiddleware);
  app.use(helmet());
  app.enableCors({
    origin: config.frontendUrl,
    credentials: true,
  });
  app.use(cookieParser());
  app.use(injectUserMiddleware);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
      validateCustomDecorators: true,
    }),
  );

  setupSwagger(app);

  await app.listen(config.port);
}
void bootstrap();
