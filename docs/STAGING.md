# Staging: a second Pages project, not a branch of the first

**Failure mode:** testing on the site and taking the live page down with it, or filling the real order book with test orders.

Staging is its own Cloudflare Pages project with its own D1 database and its own KV namespace. It is opt-in: nothing here runs until you create `wrangler.staging.toml`.

## Why a second project

A Pages custom domain always serves its project's production deployment. A branch deployment only gets a `<branch>.<project>.pages.dev` alias. So a staging domain added to the live project would serve the live site. A project of its own, deployed from a staging branch, never touches the live one.

It needs its own database and KV because settings such as the coming-soon gate live in KV, and orders, signups and the catalog live in D1. Sharing them would let a staging session flip a live setting or put a test order in the real book.

## Set up

```bash
bunx wrangler pages project create <app>-staging
bunx wrangler d1 create <app>-staging-db
bunx wrangler kv namespace create "KV"            # and again with --preview
cp wrangler.staging.example.toml wrangler.staging.toml   # then paste staging's own ids
export CLOUDFLARE_ACCOUNT_ID=...                 # wrangler's own variable; no id is stored in the repo
bun run db:migrate:staging                        # schema first: staging is where a migration is wrong first
bun run deploy:staging
bun run env:diff
```

`wrangler.staging.toml` is git-ignored because it holds real resource ids (the example file holds placeholders only).

## The rules the scripts enforce

- `scripts/lib/staging.mjs` (`checkStaging`) refuses to deploy or migrate when staging has no project name or production's name, a placeholder or production's D1 or KV id, or production's database name. `deploy:staging`, `db:migrate:staging` and `env:diff` all run it. `check-bindings.mjs` is run on the staging file too.
- **Never `wrangler pages deploy --config`.** Pages rejects it and reads the live `wrangler.toml` from the working directory instead, which would hand staging the production database. `scripts/deploy-staging.mjs` writes the staging config to a scratch directory under `.llm-outputs/` and runs wrangler from there, with the build output named by absolute path. The real `wrangler.toml` is never moved or edited. `node scripts/deploy-staging.mjs --dry-run` checks everything and prints the plan.
- The git branch is `STAGING_BRANCH` (default `staging`). The account is wrangler's `CLOUDFLARE_ACCOUNT_ID`. Nothing else is hardcoded: the project name and ids come from the two config files.
- **Secrets do not carry over.** A Pages project has its own. Give staging its own `SESSION_SECRET` and nothing else; integrations degrade rather than throw, so staging comes up working, unpaid and sending no mail.
- **R2 may be shared** when the deploy token has no R2 scope. `env:diff` warns: test uploads then land in the live bucket. Give staging its own bucket when you can.
- **Customer data is not copied down.** Staging is the environment with the weaker way in; seed what a test needs instead.
- The site's own origin is a code constant (`site.url` in `src/lib/site.config.ts`). A staging build that must emit its own absolute URLs needs that value changed for the build; this template does not do it for you.

## Know which differences are faults: `bun run env:diff`

| kind        | what                                                                                                                                  | a difference means                                              |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| must match  | code (`PROD_BRANCH` vs `STAGING_BRANCH` tree), schema, behaviour settings (`admin_first_login_completed`, plus `ENV_DIFF_MATCH_KEYS`) | staging is not testing the real site                            |
| must differ | the database, the KV namespace, `SESSION_SECRET`, payment and mail credentials                                                        | identical would let staging take real money or edit the real DB |
| may differ  | content and data volume (`ENV_DIFF_COUNT_TABLES`, default `users`)                                                                    | an empty staging shop is not a fault                            |

Key names are compared; values are printed only for the short must-match list. `auth_config:*` holds OAuth client secrets and is compared by presence only (its absence is often deliberate: register staging's callback URL first). `kv key list` counts against a small daily allowance, so this is a command to run, not something to put on a timer. It exits non-zero when something that must match does not.

Tests: `tests/unit/staging.test.ts` (the pure parts, plus a dry run in a scratch copy).
