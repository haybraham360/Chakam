/**
 * Sends many payments to one shop, to test a long list. The API must be running.
 *
 *   npm run simulate -- 9052423359 500
 */
const [accountNumber, howMany = '500'] = process.argv.slice(2);
const total = Number(howMany);
if (!/^\d{10}$/.test(accountNumber ?? '') || !Number.isInteger(total) || total < 1) {
  console.error('Use it like this: npm run simulate -- 9052423359 500');
  process.exit(1);
}

const url = `http://localhost:${process.env.PORT ?? 4000}/dev/simulate-payment`;
const names = [
  ['Tunde', 'Aisha', 'Emeka', 'Funmi', 'Ibrahim', 'Grace', 'Blessing', 'Sadiq', 'Ngozi', 'Yusuf'],
  ['Bakare', 'Bello', 'Obi', 'Ade', 'Sani', 'Eze', 'Okafor', 'Musa', 'Adeyemi', 'Danjuma'],
];
const banks = ['OPay', 'GTBank', 'Kuda', 'Zenith', 'PalmPay', 'UBA', 'Access', 'First Bank'];
const pick = (list: string[] = []) => list[Math.floor(Math.random() * list.length)] ?? '';

let sent = 0;
async function sendSome() {
  while (sent < total) {
    sent += 1;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        accountNumber,
        // ₦100 to ₦50,000, in steps of ₦50.
        amountKobo: (2 + Math.floor(Math.random() * 999)) * 5_000,
        senderName: names.map(pick).join(' '),
        senderBank: pick(banks),
      }),
    });
    if (!response.ok) throw new Error(`The API answered ${response.status}`);
  }
}
await Promise.all(Array.from({ length: 10 }, sendSome));
console.log(`Sent ${total} payments to ${accountNumber}. They land over the next few seconds.`);

export {};
