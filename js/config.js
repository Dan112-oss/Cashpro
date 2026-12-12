/* CashPro configuration  (js/config.js)
   Load this FIRST on every page (before utils.js). It is the only file you edit to switch backends.

   backend: 'demo'      everything runs in the browser with sample data (no server needed)
            'supabase'  real accounts and data in your Supabase project (see docs/SUPABASE-SETUP.md)
   The Supabase anon key is meant to be public: your data is protected by the Row Level Security rules in supabase/schema.sql.
   NEVER put the service_role key, Stripe keys or any other secret in this file. */
window.CashPro = window.CashPro || {};
window.CashPro.config = {
  backend: 'supabase',
  supabaseUrl: 'https://vmxoswogbisqrpqxdyxj.supabase.co',          /* e.g. https://abcdefgh.supabase.co */
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZteG9zd29nYmlzcXJwcXhkeXhqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcwMzU0NjgsImV4cCI6MjExMjYxMTQ2OH0.Va5nwdr_3xRCZ8o8BBt99efjfxbIqIJUkBOtRBWXM34',      /* Project Settings > API > anon public key */
  apiBase: '',              /* your Node server, e.g. https://api.yourdomain.com  (blank = same site) */
  supabaseLib: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js'   /* pinned version */
};
