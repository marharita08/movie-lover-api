import { Module } from '@nestjs/common';
import { ConfigModule, ConfigType } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { appConfig, databaseConfig } from 'src/config';
import { NodeEnv } from 'src/config/node-env.enum';
import { INVALID_WHERE_VALUES_BEHAVIOR } from 'src/const/invalid-where-values-behavior';
import {
  ChatMessage,
  ChatSummary,
  List,
  ListMediaItem,
  MediaItem,
  MediaPerson,
  Otp,
  Person,
  ResetPasswordToken,
  Session,
  TasteProfile,
  User,
  UserPreference,
} from 'src/entities';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [databaseConfig.KEY, appConfig.KEY],
      useFactory: (
        dbConfig: ConfigType<typeof databaseConfig>,
        app: ConfigType<typeof appConfig>,
      ) => ({
        type: 'postgres',
        host: dbConfig.host,
        port: dbConfig.port,
        username: dbConfig.username,
        password: dbConfig.password,
        database: dbConfig.name,
        entities: [
          ChatMessage,
          ChatSummary,
          User,
          Otp,
          ResetPasswordToken,
          Session,
          List,
          ListMediaItem,
          MediaItem,
          Person,
          MediaPerson,
          TasteProfile,
          UserPreference,
        ],
        synchronize: app.nodeEnv === NodeEnv.DEVELOPMENT,
        invalidWhereValuesBehavior: INVALID_WHERE_VALUES_BEHAVIOR,
      }),
    }),
  ],
})
export class TypeormModule {}
