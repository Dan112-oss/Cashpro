# Going live with Supabase and Stripe

CashPro runs in two modes, chosen in one file, `js/config.js`:

- `backend: 'demo'` (the default) keeps everything in the visitor's browser with sample data. No setup needed.
- `backend: 'supabase'` uses real accounts and a real database. Follow this guide to switch.

Leave `config.js` on `demo` until every step below is done.

## What you will set up

| Part | What it does | Where it lives |
|---|---|---|
| Supabase | Logins, the database, and the security rules | supabase.com |
| Your website | The pages in this project | Vercel |
| API (`/api`) | Team invites, Stripe, contact forms, deleting a workspace | Runs on Vercel together with the website |
| Stripe (optional) | Taking payments | stripe.com |

## 1. Create the Supabase project

1. Create a project at supabase.com and wait for it to finish starting.
2. Open **SQL Editor** and run the whole of `supabase/schema.sql` once (on a fresh project).
3. Run `supabase/tests.sql` next. It tries to break the security rules and rolls everything back. Every line should say it passed. If a line fails, send me the message.

## 2. Authentication settings

In **Authentication**:

- **Providers → Email:** keep **Confirm email** ON.
- **URL Configuration:** set **Site URL** to your website address, and add these under **Redirect URLs**:
  - `https://yourdomain.com/pages/login.html`
  - `https://yourdomain.com/pages/reset-password.html`
- **Email Templates:** edit the Confirm, Invite and Reset emails if you want your own wording. Keep the link variable in each one.
- For real use, set up your own **SMTP** (Project Settings → Authentication). The built-in email sender is limited to a few emails per hour.

## 3. Point the website at Supabase

Edit `js/config.js`:

```js
backend: 'supabase',
supabaseUrl: 'https://YOUR-PROJECT.supabase.co',
supabaseAnonKey: 'your anon public key',
apiBase: '',   // blank: the API is on the same site (step 4)
```

The anon key is meant to be public. **Never** put the service_role key or any Stripe key in this file or in any file on your website.

## 4. Put the website and the API on Vercel

The `api` folder in this project is a Vercel function, so the website and the API deploy together to one address. No separate server is needed, and `apiBase` in `config.js` stays blank.

1. Put the whole project in a GitHub repo (the `.gitignore` keeps secrets out) and **Import** it in Vercel. No build command or framework is needed.
2. In Vercel open **Settings → Environment Variables** and add these, then **Redeploy**:
   `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SITE_URL` (your final address, for example `https://yourdomain.com`, no trailing slash), `TRUST_PROXY` = `1`, and later the Stripe ones from `server/.env.example`.
3. Open `https://yourdomain.com/api/health`. You should see `{"ok":true}`. If you see "The server is not configured yet", a variable from step 2 is missing.
4. Add a custom domain under **Settings → Domains** and use it as `SITE_URL`, in Supabase's redirect URLs, and in Stripe.
5. Keep the production domain public. If **Deployment Protection** is on for it, Stripe cannot reach the webhook.

Good to know:

- The `supabase`, `docs` and `server` folders stay in your repo but are not uploaded to Vercel (see `.vercelignore`).
- Rate limits held in memory only see one running copy of the function. The contact form also has a shared cap of 30 messages per 10 minutes, and you can add a rule in **Vercel → Firewall** for stronger protection.
- To run the API on your computer instead: `cd server`, copy `.env.example` to `.env`, then `npm run dev` (Node 20.6+). The same code also runs on any normal Node host (`node server/server.js`).
- To run the checks: `cd server && npm test`.
- Keep browser scripts out of the project's top folder and out of `api/`. Vercel runs anything it finds there as server code, and browser code crashes with "document is not defined".

## 5. Stripe (when you want payments)

1. In Stripe create three **Products** (Starter, Growth, Premium), each with a monthly and a yearly recurring **Price**. Copy each `price_...` id into the `STRIPE_PRICE_*` settings.
2. **Developers → Webhooks → Add endpoint:** `https://yourdomain.com/api/stripe/webhook`. Select these events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
3. **Settings → Billing → Customer portal:** turn on cancelling (at the end of the period), updating the payment method, and switching plans (add your three products).
4. Test with `sk_test_` keys and card `4242 4242 4242 4242` before using live keys.

Good to know:

- Choosing **Subscribe** opens Stripe Checkout and charges straight away. Remaining free-trial days are not carried over.
- Changing plan, cancelling, resuming and updating the card happen in Stripe's customer portal. The webhook then updates the workspace.
- Until someone subscribes, a company can switch plans freely during its trial at no cost.

## 6. Go-live checklist

- [ ] `schema.sql` ran, and `tests.sql` passed
- [ ] Confirm email is ON, redirect URLs added
- [ ] Your own SMTP set up
- [ ] `config.js` filled in with `backend: 'supabase'`
- [ ] Deployed on Vercel with the environment variables, `/api/health` works, `SITE_URL` matches your address
- [ ] Sign up with a new email, confirm it, log in, add a transaction
- [ ] Invite a second email on a Premium workspace and accept the invite (the invite link opens the "set password" page)
- [ ] Stripe test purchase works and the plan changes on the Billing page
- [ ] Switch Stripe to live keys
- [ ] `.env` is not in your GitHub repo

## How it is protected

- The database re-checks every change (roles, plan limits, the approval rule for large payments, and the read-only lock when a trial ends). The browser is never trusted.
- Each company can only ever see its own rows (Row Level Security).
- Billing fields (plan, status, trial dates) can only be changed by the server, using the service_role key.
- Contact-form messages are saved to the `submissions` table. View them in Supabase under **Table Editor**.

## Troubleshooting

| Problem | Likely cause |
|---|---|
| "Supabase is not configured yet" | `supabaseUrl` or `supabaseAnonKey` is empty in `config.js` |
| Sign-up says "check your email" but no email arrives | Check spam; set up your own SMTP |
| Invite or billing says "Could not reach the server" | A Vercel environment variable is missing (open `/api/health`), or you haven't redeployed since adding them |
| "Your role does not allow this" | The database blocked it: wrong role, a plan feature that isn't included, or an ended trial |
| Invite link says "link has expired or is not valid" | The link is single-use and expires; send a new invite |
| Stripe payment succeeded but plan didn't change | Check the webhook endpoint address and events, that `STRIPE_WEBHOOK_SECRET` matches, and in Stripe's webhook log for a 400 (bad signature) or 401/403 (Deployment Protection) |
