/* Vercel entry point: every /api/... request lands here. The real work is in api/_lib/app.js. */
'use strict';
const { createApp, readConfig } = require('./_lib/app.js');

let app = null;
function get() {
  if (app) return app;
  const cfg = readConfig(process.env), missing = ['supabaseUrl', 'anonKey', 'serviceKey', 'siteUrl'].filter((k) => !cfg[k]);
  if (missing.length) return { missing };
  return (app = createApp(cfg));
}

module.exports = async (req, res) => {
  const a = get();
  if (a.missing) {
    console.error('Missing environment variables: ' + a.missing.join(', '));
    res.writeHead(503, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ code: 'server', message: 'The server is not configured yet.' }));
  }
  return a.handle(req, res);
};
/* keep the raw request body: Stripe's signature check needs it */
module.exports.config = { api: { bodyParser: false } };
