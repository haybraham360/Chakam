import { apiErrorSchema } from '@chakam/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function request(path: string, method: 'GET' | 'POST' = 'GET', body: object = {}) {
  const response = await fetch(`/admin${path}`, {
    method,
    ...(method === 'POST' && {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  }).catch(() => {
    throw new ApiError(0, 'Can’t reach Chakam. Check your internet and try again.');
  });
  const reply: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const problem = apiErrorSchema.safeParse(reply);
    throw new ApiError(
      response.status,
      problem.data?.message ?? 'Something went wrong. Try again.',
    );
  }
  return reply;
}
