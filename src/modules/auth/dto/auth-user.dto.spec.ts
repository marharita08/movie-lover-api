import {
  ArgumentMetadata,
  BadRequestException,
  ValidationPipe,
} from '@nestjs/common';

import { Language } from 'src/entities';
import { UserDto } from 'src/modules/user/dto';

import { AuthUserDto } from './auth-user.dto';

describe('AuthUserDto validation of the @GetUser() value', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
    validateCustomDecorators: true,
  });

  const requestUser = {
    id: '7a1c2e64-5d3b-4f6a-9c8e-1b2d3e4f5a6b',
    name: 'Ann',
    email: 'ann@example.com',
    isEmailVerified: true,
    lastLoginAt: new Date(),
    lastActiveAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    language: Language.ENGLISH,
    sessionId: 'mZ3b0n1o+Qk2y8m4Zc1x9w==',
  };

  const customParam = (metatype: ArgumentMetadata['metatype']) => ({
    type: 'custom' as const,
    metatype,
  });

  it('accepts the user with its session id', async () => {
    await expect(
      pipe.transform(requestUser, customParam(AuthUserDto)),
    ).resolves.toMatchObject({ sessionId: requestUser.sessionId });
  });

  it('rejects the session id when the parameter is typed as UserDto', async () => {
    await expect(
      pipe.transform(requestUser, customParam(UserDto)),
    ).rejects.toThrow(BadRequestException);
  });
});
