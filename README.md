# Chakam

Test money only. Chakam tells a shop when a bank transfer has really landed.

The plan is in [PROJECT.md](PROJECT.md), the steps are in [steps/](steps/) and the screens are in [design/](design/).

## Run it

You need Node 22 and Docker. Copy `.env.example` to `.env` and fill it in. The database URLs are
`postgres://chakam:chakam@localhost:5433/chakam_dev` and `.../chakam_test`. Each secret
(`JWT_SECRET`, `PIN_PEPPER`, `SIMULATOR_WEBHOOK_SECRET`) needs at least 32 characters, for example from
`openssl rand -hex 32`.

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
