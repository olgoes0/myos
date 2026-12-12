# Life OS Worker + free-tier Web Push

This Worker keeps Life OS's existing AI endpoint (`POST /v1/chat`) and adds standard Web Push endpoints backed by Cloudflare D1. Firebase remains the sign-in and app-data sync provider; the Worker verifies Firebase ID tokens, then stores only the signed-in user's reminder schedule and browser push subscriptions in D1. It does not use Firebase Cloud Messaging or scheduled Firebase Functions.

Android Chrome and supported desktop browsers can receive notifications while the app tab is closed. Installing the PWA is optional; the user must open the HTTPS site, sign in, grant notification permission, and enable push once per browser/device.

## Cost and limits

The configuration is designed for Cloudflare's Free plan and does not require enabling Cloudflare billing or Firebase Blaze billing. Current documented Cloudflare Free allowances include 100,000 Worker requests per day, 10 ms CPU per invocation, and D1 allowances of 5 million rows read/day, 100,000 rows written/day, and 5 GB total storage. The minute Cron uses about 1,440 scheduled invocations/day; a second daily Cron removes old delivery records. Quotas and terms can change, so check Cloudflare's current pricing/limits before setup.

This is a low-volume personal scheduler, not a promise of unlimited or guaranteed zero-cost delivery. It caps each account at 50 reminders and 10 browser subscriptions, and each Cron invocation at two outgoing push attempts to bound CPU and subrequests. The Web Push encryption and VAPID signing pass local tests, but actual Worker CPU consumption cannot be certified until the code is run in the target Cloudflare account. If an invocation reaches the 10 ms Free CPU limit, that delivery can be retried on the next minute while it remains within the five-minute grace window. Push services can also rate-limit or expire subscriptions.

Firebase Cloud Billing has not been enabled. No Cloudflare database, Worker deployment, Cron Trigger, secret, or other live cloud resource was created by this code change.

## Local checks

Run from the repository root:

```sh
npm --prefix cloudflare-worker install
npm --prefix cloudflare-worker test
```

The tests cover AI Worker contracts, authenticated push APIs, schedule validation/recurrence, D1 call contracts, and actual RFC 8291/VAPID payload encryption. Wrangler's local bundle check can be run with:

```sh
cd cloudflare-worker
npm exec -- wrangler deploy --dry-run
```

The dry run does not deploy or create cloud resources.

## One-time Cloudflare setup (manual; creates live resources)

Do not run these steps unless you are ready to create/deploy the Cloudflare resources. They were **not** run for this change.

1. Install Node.js 22 or newer. From this directory, run `npm install` and authenticate Wrangler with `npx wrangler login`.
2. Create the D1 database:

   ```sh
   npx wrangler d1 create lifeos-reminders
   ```

   Copy its returned UUID into `database_id` in `wrangler.toml` (replacing the all-zero placeholder), then apply the schema:

   ```sh
   npx wrangler d1 migrations apply lifeos-reminders --remote
   ```

3. Generate a VAPID key pair locally. The script prints the public key and private key; keep the private key out of Git, browser code, and chat:

   ```sh
   npm run generate:vapid
   ```

   Store the values as Worker secrets when prompted:

   ```sh
   npx wrangler secret put VAPID_PUBLIC_KEY
   npx wrangler secret put VAPID_PRIVATE_KEY
   npx wrangler secret put VAPID_SUBJECT
   ```

   Use a VAPID subject such as `mailto:you@example.com`. Copy only the public key into `webPushVapidKey` in the root `firebase-config.js`.

4. `wrangler.toml` names the existing Worker `lifeos-assistant` and includes the existing `AI` binding plus the new `DB` binding and Cron Triggers. Confirm that this is the intended Worker name/account before deploying. `npx wrangler deploy` replaces that Worker with this source; preserve the Cloudflare Workers AI access/binding and any custom-domain settings you rely on. If you use a different Worker URL, update both `cloudflareWorkerUrl` in `firebase-config.js` and the existing `AI_WORKER_URL` in `app.js`.
5. Only after the D1 migration, secrets, Worker, and Cron Triggers are ready, set `pushBackendDeployed = true` in `firebase-config.js` and publish the updated app. Keep it `false` until then so the UI does not claim that push works prematurely.
6. On each phone/computer, open the HTTPS app, sign in, go to **Przypomnienia**, choose **Włącz na tym urządzeniu**, and allow notifications. The service worker uses the browser's native Push API; no FCM token or app installation is needed.

## API and scheduling behavior

- `POST /v1/push/schedule` replaces the authenticated account's reminder schedule only when its normalized content changes. The client calls it after app-data sync and after applying remote app data.
- `POST /v1/push/subscribe` stores a native `PushSubscription` for one browser and syncs that account's current reminders. `POST /v1/push/unsubscribe` removes only that account/device subscription.
- Auth uses the same Firebase ID-token verification and project ID as `/v1/chat`; CORS is restricted to the published app and Arena preview origins. Push endpoints are limited to standard browser push-service hosts to avoid turning the Worker into an arbitrary URL fetcher.
- One-time, daily, and Monday-indexed selected weekdays are supported. Each reminder keeps its saved IANA time zone and follows daylight-saving changes. The Worker checks every minute, sends up to five minutes late, and skips older missed occurrences. A nonexistent wall-clock time during a spring-forward DST gap is skipped.
- Delivery state is tracked per reminder occurrence and device so successful devices are not resent if another device temporarily fails. Expired subscriptions are removed; transient failures retry during the grace window. Old delivery records are pruned after 30 days.
- Reminder content and push subscription endpoints/keys are stored in D1. Other Life OS data remains in Firestore. The Worker never receives Firebase Admin credentials.
