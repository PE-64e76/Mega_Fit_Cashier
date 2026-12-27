# Mega Fit Cashier API

[![Tests](https://github.com/PE-64e76/Mega_Fit_Cashier/actions/workflows/tests.yml/badge.svg)](https://github.com/PE-64e76/Mega_Fit_Cashier/actions/workflows/tests.yml)

Backend of the point of sale built for a real gym shop: products, stock, invoices and profit reports.

**Stack:** Node.js, TypeScript, Express 5, MongoDB (Mongoose), Redis, Zod, JWT, Nodemailer.

## Features

- **Sales:** the stock and the invoice are saved in one transaction. Parallel sales never oversell, and a double click makes one invoice.
- **Boxes and pieces:** a product is sold by the box or by the piece from one stock. Three pieces of a box of three always cost exactly one box.
- **Fixed products:** coffee, shakes and other items that have a price but no stock.
- **Cancel:** gives the stock back once and records who canceled and when.
- **Reports:** daily sales, products sold per day and monthly profit, for the admin only.
- **Accounts:** one admin and one cashier. The first two sign-ups take the roles, then sign-up closes for good.
- **Security:** a refresh token renews the session, logout ends it, and a new password ends every older session. Reset codes are stored hashed, last 2 minutes and stop after 5 wrong tries. Auth routes are rate limited per IP.

## Project structure

```
src/
  modules/      auth, user, account, product, fixedProduct, sale
  DB/           connection, Mongoose models and repositories
  middleware/   authentication, authorization, validation, error handler
  common/       token, Redis and email services, exceptions, shared utilities
  config/       environment variables
  scripts/      create the accounts, import data from an older system
test/           runs the API tests on throw-away databases
```

## Run it

You need Node.js 20+, MongoDB running as a replica set, and Redis.

```bash
git clone https://github.com/PE-64e76/Mega_Fit_Cashier.git
cd Mega_Fit_Cashier
npm install
cp .env.example .env.development   # then fill in the secrets
npm run build
npm run start:dev                  # http://localhost:3000
```

For production, put the settings in `.env.production` (or in the host's environment variables) and run `npm run build`, then `npm start` with `NODE_ENV=production`. `GET /health` answers 200 only when both MongoDB and Redis are connected.

Good to know before deploying:

- The first sign-up becomes the admin. Create both accounts before opening the server to others, or use `npm run seed:accounts`.
- The server trusts one reverse proxy in front of it.
- Amounts are Egyptian pounds, and every invoice total is a whole number.

## Tests

```bash
npm test             # unit tests
npm run test:api     # API and transaction tests, needs MongoDB and Redis
```

The API tests cover permissions, parallel sales, double submits, canceling, reports and accounts. They **drop the databases** `mega_cashier_test_*` and **flush Redis databases 1 and 2**, and only accept servers on this computer. Set `TEST_MONGO_URI` and `TEST_REDIS_URI` to use other ports.
