# Chakam

Test money only. Chakam tells a shop when a bank transfer has really landed.

The plan is in [PROJECT.md](PROJECT.md), the steps are in [steps/](steps/) and the screens are in [design/](design/).

## Run it

You need Node 22 and Docker. Copy `.env.example` to `.env` and fill it in. The databases
are `localhost:5433/chakam_dev` and `.../chakam_test` (`TEST_DATABASE_URL`, as the owner). Each secret
(`JWT_SECRET`, `PIN_PEPPER`, `SIMULATOR_WEBHOOK_SECRET`) needs at least 32 characters, for example from
`openssl rand -hex 32`.

There are two database users. `MIGRATE_DATABASE_URL` is the owner, `postgres://chakam:chakam@...`.
`DATABASE_URL` is the API's own, such as `postgres://chakam_api:<a password you choose>@...`. It cannot
change the ledger's tables, and `npm run db:migrate` makes it for you.

```sh
npm install
npm run db:up
npm run db:migrate  # after every pull that adds a migration
npm run api      # http://localhost:4000/health
npm run mobile   # in a second terminal
```

## Check it

```sh
npm run typecheck
npm run lint
npm test
```

Four tests use the app the way a person would, in Expo Go on a virtual Android phone. They need
[Maestro](https://docs.maestro.dev), Android Studio, a virtual phone called `chakam_test` with Expo Go on
it, and the API and Expo running. The tests are in [apps/mobile/maestro/](apps/mobile/maestro/).

```sh
npm run test:app
npm run test:app -- 2-get-paid.yaml  # just one
```
