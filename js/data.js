/* ==========================================================
   Cashpro - data.js
   Single source of truth for plans, roles, routes and demo data.
   Front-end only for now: when a real backend arrives, this file
   and auth.js are the two places that change.
   ========================================================== */
window.CASHPRO = {
  /* Paths are relative to the /pages/ and /app/ folders (one level below the site root) */
  routes: {
    home: '../index.html',
    login: '../pages/login.html',
    signup: '../pages/signup.html',
    forgot: '../pages/forgot-password.html',
    dashboard: '../app/dashboard.html',
    terms: '../pages/terms.html',
    privacy: '../pages/privacy.html'
  },

  /* Matches the Pricing section on the landing page */
  plans: [
    { id: 'starter', name: 'Starter', price: 26, users: 1 },
    { id: 'growth', name: 'Growth', price: 110, users: 5 },
    { id: 'premium', name: 'Cashpro Premium', price: 220, users: Infinity }
  ],

  /* Role model (proposed): the person who signs up is always the Owner */
  roles: [
    { id: 'owner', name: 'Owner / Admin', can: 'Full access, billing, invites, approvals' },
    { id: 'finance', name: 'Finance Manager', can: 'Transactions, scheduled payments, reports' },
    { id: 'viewer', name: 'Viewer / Accountant', can: 'Read-only dashboard and reports' }
  ],

  /* A ready-made account so the login page can be tested straight away */
  demoUser: {
    name: 'Demo Founder',
    business: 'Demo Business Ltd',
    email: 'demo@cashpro.com',
    password: 'Demo@1234',
    plan: 'growth',
    role: 'owner'
  }
};
