/**
 * Makes payments that the fraud checks should notice within a minute. The API must be running.
 *
 *   npm run suspicious -- 9052423359
 */
const [accountNumber] = process.argv.slice(2);
if (!/^\d{10}$/.test(accountNumber ?? '')) {
  console.error('Use it like this: npm run suspicious -- 9052423359');
  process.exit(1);
}
const url = `http://localhost:${process.env.PORT ?? 4000}/dev/suspicious-payments`;
const response = await fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ accountNumber }),
});
if (!response.ok) throw new Error(`The API answered ${response.status}`);
console.log(
  '\n  Sent one payment of ₦2,000,000 from Femi Cole, and six in a row from Sade Bello.\n  They show under Flagged payments within a minute or so.\n',
);

export {};
