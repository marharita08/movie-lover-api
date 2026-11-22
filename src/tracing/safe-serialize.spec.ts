import { of } from 'rxjs';

import { isSensitiveKey, safeSerialize } from './safe-serialize';

describe('safeSerialize', () => {
  it('serializes plain values as JSON', () => {
    expect(safeSerialize({ id: 1, name: 'Dune', tags: ['a', null] })).toBe(
      '{"id":1,"name":"Dune","tags":["a",null]}',
    );
  });

  it('masks sensitive keys at any depth', () => {
    expect(
      safeSerialize({
        email: 'a@b.c',
        password: 'secret-1',
        nested: { refreshToken: 'abc', otp: '123456', code: '42' },
      }),
    ).toBe(
      '{"email":"a@b.c","password":"***","nested":{"refreshToken":"***","otp":"***","code":"***"}}',
    );
  });

  it('masks an api key nested inside a model instance', () => {
    expect(
      safeSerialize(
        { lc_kwargs: { model: 'gemini-2.5-flash', apiKey: 'AIza-secret' } },
        500,
      ),
    ).toBe('{"lc_kwargs":{"model":"gemini-2.5-flash","apiKey":"***"}}');
  });

  it('marks circular references', () => {
    const list: Record<string, unknown> = { id: 1 };
    list.self = list;

    expect(safeSerialize(list)).toBe('{"id":1,"self":"[Circular]"}');
  });

  it('cuts long output to the limit', () => {
    expect(safeSerialize('x'.repeat(50), 10)).toBe(`"${'x'.repeat(9)}…`);
  });

  it('describes buffers, errors, dates, promises and observables', () => {
    expect(
      safeSerialize(
        [
          Buffer.from('abc'),
          new Error('boom'),
          new Date('2026-01-02T03:04:05.000Z'),
          Promise.resolve(1),
          of(1),
        ],
        500,
      ),
    ).toBe(
      '[<Buffer 3 bytes>,"Error: boom","2026-01-02T03:04:05.000Z",[Promise],[Observable]]',
    );
  });

  it('omits undefined properties and keeps top-level undefined', () => {
    expect(safeSerialize({ a: 1, b: undefined })).toBe('{"a":1}');
    expect(safeSerialize(undefined)).toBe('undefined');
  });
});

describe('isSensitiveKey', () => {
  it.each([
    'password',
    'newPassword',
    'accessToken',
    'token',
    'passwordHash',
    'apiKey',
    'api_key',
    'GEMINI_API_KEY',
    'privateKey',
    'accessKeyId',
    'authorization',
    'cookie',
  ])('treats %s as sensitive', (key) => expect(isSensitiveKey(key)).toBe(true));

  it.each(['tokens', 'input_tokens', 'title', 'userId', 'key', 'cacheKey'])(
    'treats %s as safe',
    (key) => expect(isSensitiveKey(key)).toBe(false),
  );
});
