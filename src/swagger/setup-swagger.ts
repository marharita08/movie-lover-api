import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { REFRESH_TOKEN_COOKIE } from '../modules/auth/const';

export const SWAGGER_PATH = 'docs';
export const ACCESS_TOKEN_AUTH = 'access-token';
export const REFRESH_TOKEN_AUTH = 'refresh-token';

/** Serves the OpenAPI UI at `/docs` and the JSON document at `/docs-json`. */
export const setupSwagger = (app: INestApplication): void => {
  const config = new DocumentBuilder()
    .setTitle('Movie Lover API')
    .setDescription(
      'Lists imported from IMDb, library analytics, TMDB lookups and the AI chat.',
    )
    .setVersion(process.env.npm_package_version ?? '0.0.1')
    .addBearerAuth(undefined, ACCESS_TOKEN_AUTH)
    .addCookieAuth(REFRESH_TOKEN_COOKIE, undefined, REFRESH_TOKEN_AUTH)
    .build();

  SwaggerModule.setup(SWAGGER_PATH, app, () =>
    SwaggerModule.createDocument(app, config),
  );
};
