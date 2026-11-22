import { ApiOkResponse } from '@nestjs/swagger';

/** Documents a 200 response that maps each value to the number of list items with it. */
export const ApiCountsResponse = (
  description: string,
  example: Record<string, number>,
) =>
  ApiOkResponse({
    description,
    schema: {
      type: 'object',
      additionalProperties: { type: 'number' },
      example,
    },
  });
