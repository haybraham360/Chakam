// Makes an owner with a shop, who invites output.phone. The other tests cover these screens.
const api = 'http://localhost:4000';
const owner = '081' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
let token;

function send(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const reply = http[method](api + path, { headers, body: JSON.stringify(body) });
  if (!reply.ok) throw new Error(path + ' said ' + reply.status + ': ' + reply.body);
  return reply.body ? json(reply.body) : undefined;
}

const { code } = send('post', '/auth/code', { phone: owner });
token = send('post', '/auth/verify', { phone: owner, code }).accessToken;
send('put', '/me/pin', { pin: '2580' });
const { shop } = send('post', '/shops', {
  shopName: 'Maestro Stores',
  ownerName: 'Chidinma Okafor',
  bvn: '22200000001',
});
output.accountNumber = shop.account.number;
send('post', '/staff/invites', { name: 'Blessing Ade', phone: output.phone });
