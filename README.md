# Task board starter

A private weekly task board with projects, a monthly calendar, formatted descriptions, saved card order, and branded email-code sign-in. This starter contains the current application features and a generic placeholder logo.

## Start with Codex

Open this folder in Codex. Fill in the settings in BUILD_PROMPT.txt and paste that prompt into the chat. Codex can use the included source to customize branding, verify the application, and configure your own hosting.

## Local development

Install Node.js 22.12 or later and npm. A current supported Node.js LTS release is suitable.

```sh
npm ci
npm run db:local
npm run dev
```

Open http://127.0.0.1:5173. Development uses a fresh local D1 database and allows access from the loopback address. The development email binding simulates delivery. The production Worker requires a valid session.

```sh
npm run typecheck
npm run test:auth
```

The authentication test uses a disposable database, example addresses, simulated email, and a fresh signing key generated during each test run.

## Branding and calendar timezone

Edit shared/branding.ts to set the brand name, app name, logo path, and IANA timezone. Replace public/logo.svg and public/favicon.svg with your assets. The board, sign-in page, browser title, and sign-in email use the branding settings. The default calendar timezone is America/Vancouver.

Column colors and card shadows are in src/styles.css. The seven weekday colors, white columns, rounded header corners, and soft card shadows match the supplied design.

## Configure your Cloudflare account

The checked-in wrangler.jsonc has an all-zero placeholder database ID, example email addresses, and an empty route list. Configure it for your own resources before deployment.

1. Authenticate Wrangler and verify the account with npx wrangler whoami. Set account_id in wrangler.jsonc to your chosen account.
2. Create a new D1 database using npx wrangler d1 create task-board-starter. Set database_id to its returned ID. Keep database_name synchronized with the npm scripts if you rename it.
3. Set BOARD_ORIGIN to your final HTTPS origin, OWNER_EMAIL to your email address, and LOGIN_FROM to the address on your verified sending domain. Use a lowercase OWNER_EMAIL. Set send_email.destination_address to the same owner email.
4. Verify your recipient address in Cloudflare Email Service. Configure a dedicated sender domain or subdomain using the current Cloudflare instructions. Preserve existing business email and website records. Disable email-content previews for the sending domain.
5. For a hostname in a Cloudflare-managed zone, set routes to an array containing your hostname with custom_domain set to true. For example, an object with pattern set to tasks.yourdomain.com and custom_domain set to true. For external authoritative DNS, configure a supported arrangement for your actual domain before publishing.
6. Generate a new signing secret and install it on your own Worker. The following command generates a fresh value and pipes it directly to Wrangler.

```sh
node -e 'process.stdout.write(require("node:crypto").randomBytes(48).toString("base64url"))' | npx wrangler secret put OTP_SIGNING_KEY
```

Keep AUTH_MODE set to board for the included application sign-in. ACCESS_ISSUER and ACCESS_AUD are blank optional settings for the generic Access verifier retained in the source. The included login uses the board session implementation.

After configuring your resources, run the migrations and deployment from this folder.

```sh
npx wrangler d1 migrations apply task-board-starter --remote
npm run deploy
```

Both workers_dev and preview_urls are false. Verify your configured custom hostname over HTTPS. A signed-out /api/board request returns 401, and the board redirects to /login. Sign in using your verified email, create a test task, and confirm it survives reload.

Use the current Cloudflare pricing and account entitlements to confirm a free setup. Sending to verified destination addresses has a dedicated free delivery path. Domain and sender prerequisites depend on the account and DNS configuration. Enable paid services only with your own approval. [Cloudflare Email Service pricing](https://developers.cloudflare.com/email-service/platform/pricing/)

## Included behavior

- Monday-through-Sunday board with Today and week navigation.
- Monthly sidebar calendar with month navigation, today and active-week highlights, and date selection.
- Project creation, renaming, filtering, and inline creation in the task editor.
- Tasks with an action title, optional project and rich text, date, and completion state.
- Dragging within or between days with above/below insertion indicators and saved order.
- Completion moves a task to the bottom of its day and saves that position.
- Current-week Overdue lane that preserves original dates and avoids duplicate cards.
- Mobile project selector, collapsible calendar, and horizontally scrolling day columns.
- Owner-only email-code login with expiry, rate limits, single-use redemption, secure cookies, and sign-out.
- Retryable save errors that preserve editor drafts.

## Source map

src contains the React interface and CSS. shared contains branding, calendar helpers, types, and rich text rules. worker contains the API and authentication handlers. migrations contains schema-only SQL and the internal login delivery counter initialization. tests contains the authentication integration check. BUILD_PROMPT.txt contains the reusable setup and customization prompt.

Local and remote databases are created separately. Authentication secrets are stored through Wrangler. This archive includes the three schema migrations, with projects and tasks initially empty.

## Official references

[Workers Vite plugin](https://developers.cloudflare.com/workers/vite-plugin/) · [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/) · [Worker custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) · [Email send bindings](https://developers.cloudflare.com/email-service/configuration/send-bindings/)
