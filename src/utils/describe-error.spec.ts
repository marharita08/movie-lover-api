import { AxiosError, AxiosHeaders } from 'axios';

import { describeError, errorStack } from './describe-error';

describe('describeError', () => {
  const axiosError = (status?: number, data?: unknown) => {
    const config = {
      method: 'get',
      url: '/tv/93535',
      headers: new AxiosHeaders({ Authorization: 'Bearer secret-token' }),
    };
    return new AxiosError(
      'Request failed with status code 404',
      AxiosError.ERR_BAD_REQUEST,
      config,
      undefined,
      status === undefined
        ? undefined
        : {
            status,
            statusText: '',
            data,
            headers: {},
            config,
          },
    );
  };

  it('describes an Axios error by method, path, status and TMDB message', () => {
    const description = describeError(
      axiosError(404, { status_message: 'Not found' }),
    );

    expect(description).toBe('GET /tv/93535 → 404: Not found');
    expect(description).not.toContain('secret-token');
  });

  it('falls back to the error code and message when there is no response', () => {
    expect(describeError(axiosError())).toBe(
      'GET /tv/93535 → ERR_BAD_REQUEST: Request failed with status code 404',
    );
  });

  it('describes a regular error by name and message', () => {
    const error = Object.assign(new Error('No text within 15000 ms'), {
      name: 'TimeoutError',
    });

    expect(describeError(error)).toBe('TimeoutError: No text within 15000 ms');
  });

  it('describes strings and other values', () => {
    expect(describeError('failed')).toBe('failed');
    expect(describeError({ code: 1 })).toBe('{"code":1}');
    expect(describeError(undefined)).toBe('undefined');
  });
});

describe('errorStack', () => {
  it('returns the stack of an error and undefined for other values', () => {
    const error = new Error('failed');

    expect(errorStack(error)).toBe(error.stack);
    expect(errorStack('failed')).toBeUndefined();
  });
});
