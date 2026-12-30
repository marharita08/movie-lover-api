import { HttpStatus, INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Server } from 'http';
import request from 'supertest';

import { ListController } from './list.controller';
import { ListService } from './list.service';
import { ListAnalyticsService } from './list-analytics.service';

describe('ListController PATCH /list/:id', () => {
  let app: INestApplication<Server>;
  const update = jest.fn().mockResolvedValue({});
  const url = '/list/7d9f0c5e-3f0b-4d0c-9a51-0a4b6c1d2e3f';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ListController],
      providers: [
        { provide: ListService, useValue: { update } },
        { provide: ListAnalyticsService, useValue: {} },
      ],
    }).compile();

    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
  });

  beforeEach(() => update.mockClear());
  afterAll(() => app.close());

  const lastCall = () => update.mock.calls[0] as unknown[];

  it('should accept a JSON body without a file', async () => {
    await request(app.getHttpServer())
      .patch(url)
      .send({ name: 'New' })
      .expect(HttpStatus.OK);

    expect(lastCall()[1]).toEqual({ name: 'New' });
    expect(lastCall()[2]).toBeUndefined();
  });

  it('should accept a multipart body with only a file', async () => {
    await request(app.getHttpServer())
      .patch(url)
      .attach('file', Buffer.from('Const\ntt1'), {
        filename: 'ratings.csv',
        contentType: 'text/csv',
      })
      .expect(HttpStatus.OK);

    expect(lastCall()[2]).toMatchObject({ originalname: 'ratings.csv' });
  });

  it('should reject a file that is not a CSV', async () => {
    await request(app.getHttpServer())
      .patch(url)
      .attach('file', Buffer.from('x'), 'ratings.txt')
      .expect(HttpStatus.BAD_REQUEST);
  });

  it.each([{ name: '' }, { name: null }])('should reject %j', async (body) => {
    await request(app.getHttpServer())
      .patch(url)
      .send(body)
      .expect(HttpStatus.BAD_REQUEST);
    expect(update).not.toHaveBeenCalled();
  });
});
