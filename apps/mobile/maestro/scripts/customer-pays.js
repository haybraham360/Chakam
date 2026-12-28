const reply = http.post('http://localhost:4000/dev/simulate-payment', {
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ accountNumber: output.accountNumber, amountKobo: Number(NAIRA) * 100 }),
});
if (!reply.ok) throw new Error('The payment was not sent: ' + reply.body);
