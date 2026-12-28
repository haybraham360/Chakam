import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_AGE_SECONDS = 300;

const sign = (rawBody: Buffer, secret: string, time: string) =>
  createHmac('sha512', secret).update(`${time}.`).update(rawBody).digest();

/** Paystack's format: `t=<time>,v1=<key id>:<signature>`. Our simulator signs the same way. */
export function signWebhook(rawBody: Buffer, secret: string, nowSeconds: number) {
  return `t=${nowSeconds},v1=sim:${sign(rawBody, secret, String(nowSeconds)).toString('hex')}`;
}

/**
 * Only someone who knows the secret can make a matching signature, so this proves who sent it and
 * that nothing changed on the way. The time is signed too, so an old webhook cannot be sent again.
 */
export function verifySignature(
  rawBody: Buffer,
  header: string | undefined,
  secret: string,
  nowSeconds: number,
): boolean {
  const parts = (header ?? '').split(',').map((part) => part.trim());
  const time = parts.find((part) => part.startsWith('t='))?.slice(2);
  if (!time || !/^\d+$/.test(time)) return false;
  if (Math.abs(nowSeconds - Number(time)) > MAX_AGE_SECONDS) return false;

  const expected = sign(rawBody, secret, time);
  // While a secret is being changed there can be two signatures. Either may match.
  return parts
    .filter((part) => part.startsWith('v1='))
    .some((part) => {
      const hex = part.slice(part.lastIndexOf(':') + 1);
      if (!/^[0-9a-f]{128}$/.test(hex)) return false;
      // Takes the same time wherever the first difference is, so it gives no hints.
      return timingSafeEqual(Buffer.from(hex, 'hex'), expected);
    });
}
