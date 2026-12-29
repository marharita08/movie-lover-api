import {
  Inject,
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { HealthIndicatorService } from '@nestjs/terminus';
import Redis from 'ioredis';

import { redisConfig } from 'src/config';

import { REDIS_PING_TIMEOUT_MS } from './const/health-timeouts';

/** Reports Redis as `up` when it answers PING within the timeout. */
@Injectable()
export class RedisHealthIndicator implements OnModuleInit, OnModuleDestroy {
  private client: Redis;

  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    @Inject(redisConfig.KEY)
    private readonly config: ConfigType<typeof redisConfig>,
  ) {}

  onModuleInit(): void {
    this.client = new Redis({
      host: this.config.host,
      port: this.config.port,
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      connectTimeout: REDIS_PING_TIMEOUT_MS,
    });
    this.client.on('error', () => undefined);
  }

  onModuleDestroy(): void {
    this.client.disconnect();
  }

  async pingCheck<Key extends string>(key: Key) {
    const indicator = this.healthIndicatorService.check(key);
    let timer: NodeJS.Timeout | undefined;

    try {
      if (this.client.status === 'wait' || this.client.status === 'end') {
        await this.client.connect();
      }
      await Promise.race([
        this.client.ping(),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Redis ping timed out')),
            REDIS_PING_TIMEOUT_MS,
          );
        }),
      ]);
      return indicator.up();
    } catch (error) {
      return indicator.down({
        message:
          error instanceof Error ? error.message : 'Redis is unavailable',
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
