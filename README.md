# Chakam

**Test money only.** Chakam tells the person at a shop's counter when a bank transfer has really landed, without calling the owner and without showing them the owner's balance.

React Native (Expo), Node, PostgreSQL and TypeScript.

|                 |                                                                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Android app** | [Install the demo](https://expo.dev/accounts/haybee777/projects/chakam/builds/e02ce980-d2b2-4328-9f53-ba2995b2ee66). It talks to an API that runs online |
| **iPhone**      | Apple only allows shared test builds from a paid developer account, so watch the video                                                                   |
| **Video**       | Two minutes. Not recorded yet                                                                                                                            |

**Demo logins.** On the phone number screen, tap one of the two buttons. No text message is sent.

| Login | Button            | Number        | Code   | PIN  |
| ----- | ----------------- | ------------- | ------ | ---- |
| Owner | Be the shop owner | 0800 000 0001 | 000000 | 2580 |
| Staff | Be the staff      | 0800 000 0002 | 000000 | 2580 |

Everyone shares one demo shop, and it starts again at 3:00 AM Lagos time. To see a payment land, sign in as staff, start a sale, and tap **Demo: customer pays**. Two phones, one with each login, show it best.

## The problem

In many Nigerian shops, customers pay by bank transfer. The bank alert goes to the owner's phone, but the owner is often not the person selling. So the sales girl calls the owner, or trusts a screenshot that may be fake, while the customer waits.

Chakam gives the shop its own account number. When money lands there, every phone in the shop hears about it within seconds. Staff see payments and which sale each one was for. Only the owner sees the balance, withdraws, or changes the bank account, and the server enforces that, not the app.

It cannot see money sent straight to the owner's personal account.

## How it fits together

```mermaid
flowchart TB
  provider["Payment provider<br/>(simulated)"] -->|signed webhook| api
  clients["Phones and<br/>admin page"] -->|HTTPS| api
  api["Fastify API"] -->|"1. save it as it arrived"| saved[("PostgreSQL<br/>webhooks, job queue")]
  saved -->|"2. pick it up"| jobs["Background jobs<br/>pg-boss, in the same server"]
  jobs -->|"3. all in one transaction"| books[("PostgreSQL<br/>payment, sale, ledger")]
  jobs -->|"4. once it is saved"| live["Live updates<br/>WebSocket"]
  live -->|"something changed"| phones["Every phone<br/>in the shop"]
```

Withdrawals go the other way: the API saves one, and a job sends it to the provider.

A ₦5,000 transfer, step by step:

1. The provider sends a signed webhook. The API checks the signature, saves the message and answers at once.
2. A job takes the message. In **one database transaction** it saves the payment, matches it to a sale and posts it to the ledger.
3. Only after that has committed are the phones told that something changed.
4. The phones ask the API what is true, and the screen turns green.

| Folder                                 | What is in it                                             |
| -------------------------------------- | --------------------------------------------------------- |
| [apps/mobile](apps/mobile)             | The app for owners and staff                              |
| [apps/api](apps/api)                   | The API, the jobs, the ledger and the simulated provider  |
| [apps/admin](apps/admin)               | The web page for reconciliation and suspicious payments   |
| [packages/shared](packages/shared/src) | Types, money and rules used by all three                  |
| [design](design), [steps](steps)       | The screens it was built from, and the plan, step by step |

## Five decisions, and why

### 1. A double-entry ledger, not a balance column

Every movement of money is written as entries that must add up to zero. When ₦5,000 lands, the provider holds ₦5,000 more, and we owe the shop ₦5,000 more. A saved balance is kept beside the entries for speed, and can always be checked against them.

The database defends this, not just the code. Triggers refuse any change to an entry and any transaction that does not balance, and a constraint stops a shop's money going below zero. The API signs in as a database user that cannot alter those tables. Money is always a whole number of kobo.

_The cost:_ more tables, and mistakes can only be fixed with a new entry. For money, that is the point.

[postTransaction.ts](apps/api/src/ledger/postTransaction.ts) · [movements.ts](apps/api/src/ledger/movements.ts) · [0000_ledger.sql](apps/api/migrations/0000_ledger.sql)

### 2. Every request that moves money carries a key

Someone taps Withdraw, and the internet drops. Did it work? The phone cannot know, so it must be safe to ask again. It makes one key for each thing the person wants done, and sends the same key with every retry. The server saves the key in the same transaction as the work, and answers every repeat with the first result. Using a key again for something different is refused.

_The cost:_ the phone has to look after its keys, and the server stores every answer.

[idempotency.ts](apps/api/src/db/idempotency.ts)

### 3. Save the webhook first, think later

Webhooks arrive twice, late, out of order, or never. So the API only checks the signature against the exact bytes, saves the message, and says thank you. A job does the real work. If the server dies halfway, the message is still there, and a check that runs every minute finishes it.

A repeat is stopped at three places: the message, the payment and the ledger transaction each have a reference that can only be used once. For a webhook that never comes, a nightly job compares the provider's list with ours. The admin page shows any difference and can recover a missing payment.

_The cost:_ the phone turns green a moment later than if the webhook did everything itself.

[webhooks.ts](apps/api/src/modules/payments/webhooks.ts) · [process.ts](apps/api/src/modules/payments/process.ts) · [reconcile.ts](apps/api/src/modules/admin/reconcile.ts)

### 4. No answer from the bank is not a "no"

If the provider times out on a withdrawal, the money may already have gone. Giving it back could pay it twice. So the withdrawal is saved as `processing` **before** the provider is called, and the amount leaves the shop's balance. With no answer, it stays that way and we ask what happened: after 1, 5 and 15 minutes, then every hour. We only send it again, with the same reference, if the provider says it never heard of it. After a day it is flagged for a person.

If the bank rejects it, the shop gets back the amount and the fee. If the provider contradicts itself, nothing moves until a person has looked.

_The cost:_ an owner can wait with their money "on the way". That is better than guessing.

[payouts.ts](apps/api/src/modules/withdrawals/payouts.ts) · [rules.ts](apps/api/src/modules/withdrawals/rules.ts)

### 5. Match by amount, and ask when unsure

Every customer pays into the same account number, so the amount is all there is to go on. The sender's name proves nothing, because people pay from other people's accounts. If exactly one open sale needs exactly that amount, it is matched. If two do, the staff choose. If none do, the payment waits in the list. The shop has the money in every case, because the ledger never depends on the match.

_The cost:_ two customers paying the same amount at once need one extra tap. A wrong guess would hand goods to someone who has not paid.

[rules.ts](apps/api/src/modules/sales/rules.ts)

## Run it

You need Node 22 and Docker, and Expo Go on a phone on the same Wi-Fi.

```sh
npm run setup    # makes .env, installs, starts the database
npm run api      # leave it running
npm run mobile   # in a second terminal, then scan the code
```

In development the sign-in code fills itself in. To open a shop, use the test BVN `222 0000 0001`. **Never type a real one.**

For the admin page, run `npm run admin:add -- yourname` once, then `npm run admin`. After pulling a change that adds a migration, run `npm run db:migrate`.

### Check it

```sh
npm run typecheck
npm run lint
npm test
```

There are 520 tests, and 479 of them run the API's code, most against a real PostgreSQL. They cover repeated webhooks, two people acting on one payment, and withdrawals with no answer. GitHub runs them on every push.

Four more tests use the app the way a person would, on a virtual Android phone. They need [Maestro](https://docs.maestro.dev), Android Studio, a virtual phone called `chakam_test` with Expo Go on it, and the API and Expo running. They are in [apps/mobile/maestro/](apps/mobile/maestro/).

```sh
npm run test:app
npm run test:app -- 2-get-paid.yaml  # just one
```

## What is mocked

- **Money.** No bank or payment company is connected. A [simulator](apps/api/src/providers/simulator.ts) stands in for the provider: it creates account numbers, sends signed webhooks, and pays out, fails, reverses or goes silent. The plan allowed for Paystack's test mode too. That was not built.
- **Identity checks.** Only three made-up BVNs are accepted. Anything else is refused, so nobody can enter a real one.
- **Text messages.** None are sent. In development the code is filled in, and in the demo it is always `000000`.

There are no push notifications either. Phones update live while the app is open.

Chakam has never held real money and has no real users.

## What I would change for real use

- **A licence, or a licensed partner.** Holding money for shops needs one. Nothing below matters without it.
- **A real payment provider and identity service**, behind the same interfaces the simulator uses now.
- **The provider's own fees in the ledger.** Today it records our fee, but not what the provider would charge us.
- **Stronger device security.** Check that the app and phone have not been tampered with, confirm new phones, and pin the certificate.
- **Monitoring that wakes someone up.** Error reporting is in the code, with names and numbers removed, but nobody is on call. A day when the books do not balance must alert a person.
- **More than one server.** Live updates are kept in one server's memory, so several would need to share messages. And every payment locks the same `provider_cash` row, which would be the first thing to slow down. I would split that account into several.
