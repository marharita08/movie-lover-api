import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';

import { jwtConfig } from 'src/config';
import { UserService } from 'src/modules/user/user.service';
import { TraceCalls } from 'src/tracing/trace-calls.decorator';

import { AuthUserDto } from '../dto';
import { JwtPayloadDto } from '../dto/jwt-payload.dto';
import { SessionService } from '../services';

@Injectable()
@TraceCalls()
export class AccessTokenStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    @Inject(jwtConfig.KEY)
    config: ConfigType<typeof jwtConfig>,
    private sessionService: SessionService,
    private userService: UserService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.secret,
    });
  }

  async validate(payload: JwtPayloadDto): Promise<AuthUserDto> {
    if (!payload.sessionId) {
      throw new UnauthorizedException('Invalid token payload');
    }

    const session = await this.sessionService.getById(payload.sessionId);

    if (!session?.user) {
      throw new UnauthorizedException('Session expired or not found');
    }

    return {
      ...this.userService.excludePrivateFields(session.user),
      sessionId: session.id,
    };
  }
}
