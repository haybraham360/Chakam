/**
 * Breaks things on purpose, dated yesterday, for reconciliation to find. The API must be running.
 * Of four real payments, one webhook never arrives. A fifth payment is invented.
 *
 *   npm run break -- 9052423359
 */
const [accountNumber] = process.argv.slice(2);
if (!/^\d{10}$/.test(accountNumber ?? '')) {
  console.error('Use it like this: npm run break -- 9052423359');
  process.exit(1);
}
const response = await fetch(`http://localhost:${process.env.PORT ?? 4000}/dev/break-books`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ accountNumber }),
});
if (!response.ok) throw new Error(`The API answered ${response.status}`);
const { day, dropped, invented } = (await response.json()) as Record<string, string>;
console.log(
  `\n  Broken for ${day}:\n  ${dropped} was paid, but its webhook was dropped\n  ${invented} is in our books, but nobody paid it\n`,
);

export {};
