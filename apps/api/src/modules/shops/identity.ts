import { ApiError } from '../../errors';

/**
 * A mock. A real check goes to an approved identity service, and only a licensed business or its
 * partner may do it. Only the three test numbers are accepted, so nobody can enter a real BVN.
 */
export async function checkIdentity(bvn: string): Promise<{ status: 'passed'; bvnLast4: string }> {
  switch (bvn) {
    case '22200000001':
      return { status: 'passed', bvnLast4: bvn.slice(-4) };
    case '22200000002':
      throw new ApiError(
        422,
        'name_mismatch',
        'This name does not match the BVN. Check the spelling.',
      );
    case '22200000003':
      throw new ApiError(
        503,
        'identity_unavailable',
        'We can’t check your identity right now. Try again in a few minutes.',
      );
    default:
      throw new ApiError(
        400,
        'unknown_bvn',
        'This is a demo. Use the test BVN 222 0000 0001, never your real one.',
      );
  }
}
