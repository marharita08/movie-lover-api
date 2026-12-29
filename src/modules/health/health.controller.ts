import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  HealthCheck,
  HealthCheckResult,
  HealthCheckService,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';

import { Public } from '../auth/decorators';

import { RedisHealthIndicator } from './redis.health';
import { HEALTH_PATH } from './const/health-path';
import { DATABASE_PING_TIMEOUT_MS } from './const/health-timeouts';
import { LivenessResponseDto } from './dto/liveness-response.dto';

@ApiTags('health')
@Public()
@SkipThrottle()
@Controller(HEALTH_PATH)
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: TypeOrmHealthIndicator,
    private readonly redis: RedisHealthIndicator,
  ) {}

  /** Reports that the server process is running, without checking its dependencies. */
  @Get()
  liveness(): LivenessResponseDto {
    return { status: 'ok' };
  }

  /** Checks that PostgreSQL and Redis are reachable; responds 503 when any of them is down. */
  @Get('ready')
  @HealthCheck()
  readiness(): Promise<HealthCheckResult> {
    return this.health.check([
      () =>
        this.database.pingCheck('database', {
          timeout: DATABASE_PING_TIMEOUT_MS,
        }),
      () => this.redis.pingCheck('redis'),
    ]);
  }
}
