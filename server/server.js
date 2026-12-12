/* Run the API as a normal Node server (for a host that is not Vercel, or for local testing).
   Usage:  cd server && npm run dev        (reads .env, Node 20.6+)    or    node server.js  with the settings already in the environment. */
'use strict';
const { createApp, readConfig } = require('../api/_lib/app.js');
const cfg = readConfig(process.env), missing = ['supabaseUrl', 'anonKey', 'serviceKey', 'siteUrl'].filter((k) => !cfg[k]);
if (missing.length) { console.error('Missing settings in .env: ' + missing.join(', ') + '. See .env.example.'); process.exit(1); }
if (!cfg.stripeKey || !cfg.webhookSecret) console.warn('Stripe is not configured: billing endpoints will answer "Payments are not set up yet".');
createApp(cfg).listen(cfg.port, () => console.log('CashPro API listening on port ' + cfg.port));
