import {
  api,
  autoDetectRemoteBackend,
  getBackendConfig,
  saveBackendConfig,
  INTEGRATION_PROVIDERS,
  PLAN_RULES,
  PLAN_PRICING,
  canAccessTier,
  isMonitoringCheckoutConfigured,
  getMonitoringMissingLsFields
} from './api.js';
import { icons, providerIcon } from './icons.js';
import { normalizeUrl, runLocalScanSimulation, getSuggestedAutoFix, LIFECYCLE_STAGES } from './scanner.js';
import { esc, getLifecycleBadge, renderCodeDiffViewer, APP_BASE, wmUrl } from './ui-charts.js';
import { renderLandingPage } from './views-landing.js';
import {
  renderOverviewView,
  renderSitesView,
  renderIssuesView,
  renderAutoFixCenterView,
  renderScansView,
  renderIntegrationsView,
  renderSettingsView
} from './views-app.js';

const THEME_KEY = 'detectbug_theme_v1';
const PENDING_QP_KEY = 'detectbug_pending_qp_v1';
const appEl = document.getElementById('app');
const toastRoot = document.getElementById('toast-root');

function readSavedTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function applyTheme(theme) {
  const clean = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', clean);
  try {
    localStorage.setItem(THEME_KEY, clean);
  } catch {}
  return clean;
}

window.addEventListener('storage', (ev) => {
  if (ev.key === THEME_KEY && (ev.newValue === 'light' || ev.newValue === 'dark')) {
    state.theme = applyTheme(ev.newValue);
    render();
  }
});

function readPendingQpUrl() {
  try { return sessionStorage.getItem(PENDING_QP_KEY) || ''; } catch { return ''; }
}
function savePendingQpUrl(url) {
  state.pendingQuickPreviewUrl = url || '';
  try {
    if (url) sessionStorage.setItem(PENDING_QP_KEY, url);
    else sessionStorage.removeItem(PENDING_QP_KEY);
  } catch {}
}

const state = {
  theme: applyTheme(readSavedTheme()),
  route: '/',
  redirectAfterAuth: null,
  pendingPlan: null,
  pendingQuickPreviewUrl: readPendingQpUrl(),
  autoTriggerQuickPreview: false,
  verifyEmailAddress: '',
  verifyPreviewCode: '',
  resetEmail: '',
  resetPreviewCode: '',
  pendingScanUrl: null,
  user: api.auth.getSessionUser(),
  megaMenu: null,
  mobileMenuOpen: false,
  mobileAccordion: 'product',
  dashSidebarOpen: false,
  annualBilling: false,
  heroDemo: { url: readPendingQpUrl() || '', scanning: false, progress: 0, stageLabel: '', error: '', result: null },
  sites: [],
  scans: [],
  issues: [],
  integrations: [],
  integrationLogs: [],
  activity: [],
  metrics: null,
  invoices: [],
  integrationCat: 'all',
  siteSearch: '',
  issueFilter: { severity: 'all', status: 'all', siteId: 'all' },
  autoFixTab: 'attention',
  selectedAutoFixId: null,
  trendSiteId: 'all',
  selectedTrendIdx: null,
  modal: null
};

function isDemoUser() {
  return Boolean(state.user && (state.user.isDemo || state.user.plan === 'Demo' || state.user.email === 'demo@sitepulse.io'));
}

function showToast(message, type = 'success') {
  while (toastRoot.children.length >= 2) {
    toastRoot.firstElementChild.remove();
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `${type === 'error' ? icons.alert : icons.check}<span>${esc(message)}</span>`;
  toastRoot.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

function clearWorkspaceState() {
  state.user = null;
  state.sites = [];
  state.scans = [];
  state.issues = [];
  state.integrations = [];
  state.integrationLogs = [];
  state.activity = [];
  state.metrics = null;
  state.invoices = [];
}

async function refreshWorkspaceData() {
  if (!state.user) return;
  const [sites, scans, issues, integRes, invoices, metrics, activity] = await Promise.all([
    api.sites.list(),
    api.scans.list(),
    api.issues.list(),
    api.integrations.list(),
    api.billing.listInvoices(),
    api.metrics.get(),
    api.activity.list()
  ]);
  state.sites = sites;
  state.scans = scans;
  state.issues = issues;
  state.integrations = integRes.connected || [];
  state.integrationLogs = integRes.logs || [];
  state.invoices = invoices || [];
  state.metrics = metrics || null;
  state.activity = activity || [];
}

function handleActionError(err) {
  const msg = String(err?.message || 'Action failed.');
  if (msg.startsWith('DEMO_READONLY:')) {
    state.modal = { type: 'demo-locked', message: msg.slice('DEMO_READONLY:'.length) };
    render();
    return;
  }
  if (msg.startsWith('UPGRADE_REQUIRED:')) {
    const rest = msg.slice('UPGRADE_REQUIRED:'.length);
    const colonIdx = rest.indexOf(':');
    const targetPlan = colonIdx > 0 && ['Pro', 'Agency'].includes(rest.slice(0, colonIdx)) ? rest.slice(0, colonIdx) : 'Pro';
    const cleanReason = colonIdx > 0 ? rest.slice(colonIdx + 1).trim() : rest;
    state.modal = { type: 'checkout', plan: targetPlan, cycle: state.annualBilling ? 'annual' : 'monthly', reason: cleanReason };
    render();
    return;
  }
  if (msg.startsWith('PLAN_LIMIT:')) {
    const nextPlan = state.user?.plan === 'Pro' ? 'Agency' : 'Pro';
    state.modal = { type: 'checkout', plan: nextPlan, cycle: state.annualBilling ? 'annual' : 'monthly', reason: msg.slice('PLAN_LIMIT:'.length) };
    render();
    return;
  }
  showToast(msg, 'error');
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* ---------- Navigation & Protected Route Links ---------- */
const IS_LOCAL_4173 = ['127.0.0.1', 'localhost'].includes(window.location.hostname) && window.location.port === '4173';
const CONFIGURED_SITE_BASE = String(window.MONITORING_CONFIG?.mainSiteBase || '').trim().replace(/\/+$/, '');
const SITE_MOUNT_ROOT = APP_BASE.replace(/\/website-monitoring$/, '');
const MAIN_SITE_BASE = CONFIGURED_SITE_BASE || (IS_LOCAL_4173 ? 'http://127.0.0.1:4176' : '');
const HOME_PAGE = MAIN_SITE_BASE ? `${MAIN_SITE_BASE}/` : (APP_BASE ? `${SITE_MOUNT_ROOT}/` : wmUrl('/'));
const PINSNAP_PAGE = MAIN_SITE_BASE ? `${MAIN_SITE_BASE}/pinsnap.html` : (APP_BASE ? `${SITE_MOUNT_ROOT}/pinsnap.html` : 'https://hpdeveloper786.github.io/PinSnap/pinsnap.html');
const AUDITSNAP_PAGE = MAIN_SITE_BASE ? `${MAIN_SITE_BASE}/auditsnap.html` : (APP_BASE ? `${SITE_MOUNT_ROOT}/auditsnap.html` : 'https://hpdeveloper786.github.io/PinSnap/auditsnap.html');

const DASH_ROUTES = ['/dashboard', '/sites', '/issues', '/autofix', '/scans', '/integrations', '/settings'];
const PUBLIC_ROUTES = ['/', '/login', '/signup', '/verify-email', '/forgot-password', '/reset-password', '/pricing'];
const ALL_ROUTES = [...PUBLIC_ROUTES, ...DASH_ROUTES];

function normalizeRouteTarget(target) {
  const clean = String(target || '/').trim().replace(/^#/, '') || '/';
  const qIdx = clean.indexOf('?');
  const pathRaw = qIdx >= 0 ? clean.slice(0, qIdx) : clean;
  const query = qIdx >= 0 ? clean.slice(qIdx) : '';
  let rel = pathRaw || '/';
  if (APP_BASE && rel.startsWith(APP_BASE)) rel = rel.slice(APP_BASE.length) || '/';
  if (rel === '/index.html' || rel === '') rel = '/';
  if (rel.length > 1 && rel.endsWith('/')) rel = rel.slice(0, -1);
  if (rel === '/auto-fix') rel = '/autofix';
  const route = ALL_ROUTES.includes(rel) ? rel : '/';
  return { route, query };
}

function parseRoute() {
  const hash = window.location.hash || '';
  const hasOAuthFragment = hash.includes('auth_token=') || hash.includes('access_token=') || hash.includes('oauth_error=');
  if (!hasOAuthFragment && hash.startsWith('#/')) {
    const { route, query } = normalizeRouteTarget(hash.slice(1));
    history.replaceState(null, '', wmUrl(`${route}${query}`));
    return { route, params: new URLSearchParams(query.replace(/^\?/, '')) };
  }

  const searchParams = new URLSearchParams(window.location.search || '');
  const queryRoute = searchParams.get('route');
  if (queryRoute) {
    searchParams.delete('route');
    const qs = searchParams.toString();
    const { route, query } = normalizeRouteTarget(`${queryRoute}${qs ? `?${qs}` : ''}`);
    history.replaceState(null, '', wmUrl(`${route}${query}`));
    return { route, params: new URLSearchParams(query.replace(/^\?/, '')) };
  }

  let relPath = window.location.pathname || '/';
  if (APP_BASE && relPath.startsWith(APP_BASE)) {
    relPath = relPath.slice(APP_BASE.length) || '/';
  }
  if (relPath === '/index.html' || relPath === '') relPath = '/';
  if (relPath.length > 1 && relPath.endsWith('/')) relPath = relPath.slice(0, -1);
  if (relPath === '/auto-fix') relPath = '/autofix';

  const normalized = ALL_ROUTES.includes(relPath) ? relPath : '/';
  const expectedPath = wmUrl(normalized);
  if (window.location.pathname !== expectedPath && !hasOAuthFragment) {
    history.replaceState(null, '', `${expectedPath}${window.location.search || ''}`);
  }
  return { route: normalized, params: new URLSearchParams(window.location.search || '') };
}

function navigate(target, options = {}) {
  const { route, query } = normalizeRouteTarget(target);
  const nextFull = wmUrl(`${route}${query}`);
  const currentFull = `${window.location.pathname}${window.location.search || ''}`;
  if (currentFull !== nextFull) {
    if (options.replace) history.replaceState(null, '', nextFull);
    else history.pushState(null, '', nextFull);
  }
  handleRoute();
}

async function handleRoute() {
  const { route: routePath, params } = parseRoute();

  if (routePath === '/pricing') {
    state.route = '/';
    state.megaMenu = null;
    state.mobileMenuOpen = false;
    history.replaceState(null, '', wmUrl('/'));
    render();
    setTimeout(() => document.getElementById('pricing-section')?.scrollIntoView({ behavior: 'smooth' }), 60);
    return;
  }

  state.route = routePath;
  state.megaMenu = null;
  state.mobileMenuOpen = false;

  const requestedPlan = params.get('plan');
  if (routePath === '/signup' && ['Pro', 'Agency'].includes(requestedPlan)) {
    state.pendingPlan = requestedPlan;
  }
  const urlParam = params.get('url');
  if (urlParam) {
    const norm = normalizeUrl(urlParam);
    if (norm) savePendingQpUrl(norm);
  }
  if (params.get('next') === 'quick-preview') {
    state.redirectAfterAuth = '/?quickPreview=run';
  }

  state.user = api.auth.getSessionUser();
  if (DASH_ROUTES.includes(routePath) && !state.user) {
    state.redirectAfterAuth = `${routePath}${window.location.search || ''}`;
    showToast('Log in or create a free DetectBug account to open your workspace', 'info');
    navigate('/login', { replace: true });
    return;
  }

  if (state.user) {
    await refreshWorkspaceData();
  }
  render();

  if (routePath === '/' && (params.get('quickPreview') === 'run' || state.autoTriggerQuickPreview) && state.user && !state.user.isDemo) {
    const target = state.pendingQuickPreviewUrl || state.heroDemo.url;
    state.autoTriggerQuickPreview = false;
    if (target) {
      runAuthenticatedQuickPreview(target);
    }
  }
}

function renderMegaPanelMarkup() {
  return `
    <div class="mega-col-products">
      <div class="mega-label">Products</div>
      <div class="mega-product-list">
        <a class="mega-product-card" href="${PINSNAP_PAGE}">
          <span class="mega-icon pinsnap" aria-hidden="true">${icons.eye}</span>
          <div>
            <span class="mega-product-title">PinSnap</span>
            <span class="mega-product-desc">Visual bug &amp; client feedback right where you see it, with console &amp; XHR logs.</span>
          </div>
        </a>
        <a class="mega-product-card" href="${AUDITSNAP_PAGE}">
          <span class="mega-icon auditsnap" aria-hidden="true">${icons.gauge}</span>
          <div>
            <span class="mega-product-title">AuditSnap</span>
            <span class="mega-product-desc">1-click 18-point SEO, speed &amp; accessibility audits plus white-label cold pitches.</span>
          </div>
        </a>
        <a class="mega-product-card is-current" href="${wmUrl('/')}" aria-current="page">
          <span class="mega-icon monitoring" aria-hidden="true">${icons.activity}</span>
          <div>
            <span class="mega-product-title">DetectBug <span class="mega-badge-new">BuildMesh</span></span>
            <span class="mega-product-desc">24/7 website monitoring, broken link &amp; JS error detection, AI diagnosis &amp; Auto-Fix.</span>
          </div>
        </a>
      </div>
    </div>
    <div class="mega-col-integrations">
      <div class="mega-label">Integrations</div>
      <div class="mega-int-list">
        <a class="mega-int-item" href="${wmUrl('/integrations?provider=jira')}"><span class="mega-int-badge" aria-hidden="true">${providerIcon('jira')}</span><span>Jira <span class="mega-int-sub">2-way ticket &amp; log sync</span></span></a>
        <a class="mega-int-item" href="${wmUrl('/integrations?provider=linear')}"><span class="mega-int-badge" aria-hidden="true">${providerIcon('linear')}</span><span>Linear <span class="mega-int-sub">Clean markdown bug issues</span></span></a>
        <a class="mega-int-item" href="${wmUrl('/integrations?provider=clickup')}"><span class="mega-int-badge" aria-hidden="true">${providerIcon('clickup')}</span><span>ClickUp <span class="mega-int-sub">Client QA &amp; audit tasks</span></span></a>
      </div>
      <div class="mega-int-icons">
        <a class="mega-mini-chip" href="${wmUrl('/integrations?provider=notion')}">Notion</a>
        <a class="mega-mini-chip" href="${wmUrl('/integrations?provider=github')}">GitHub</a>
        <a class="mega-mini-chip" href="${wmUrl('/integrations?provider=asana')}">Asana</a>
        <a class="mega-mini-chip" href="${wmUrl('/integrations?provider=trello')}">Trello</a>
        <a class="mega-mini-chip" href="${wmUrl('/integrations?provider=slack')}">Slack</a>
        <a class="mega-mini-chip" href="${wmUrl('/integrations?provider=webhook')}">Webhook</a>
      </div>
      <a class="mega-view-all" href="${wmUrl('/integrations')}">View all integrations &rarr;</a>
    </div>
  `;
}

function renderBrandLockup(href = wmUrl('/'), idAttr = '') {
  return `
    <a class="site-brand" href="${href}" aria-label="DetectBug" ${idAttr}>
      ${icons.detectbugMark}
      <span class="brand-lockup-text" aria-hidden="true">
        <span class="brand-wordmark">Detect<span class="brand-wordmark-accent">Bug</span></span>
        <span class="brand-byline">by BuildMesh</span>
      </span>
    </a>
  `;
}

function renderHeader() {
  const isProd = state.megaMenu === 'product';
  return `
    <header class="site-nav ${window.scrollY > 10 ? 'is-scrolled' : ''}" id="site-nav">
      <div class="site-nav-inner">
        ${renderBrandLockup(HOME_PAGE)}

        <div class="site-nav-mobile-right">
          <button type="button" class="theme-toggle-btn theme-toggle-mobile" data-toggle-theme aria-label="${state.theme === 'light' ? 'Day mode (Click for Night mode)' : 'Night mode (Click for Day mode)'}" title="${state.theme === 'light' ? 'Day mode (Click for Night mode)' : 'Night mode (Click for Day mode)'}" aria-pressed="${state.theme === 'light'}">
            ${state.theme === 'light' ? icons.sun : icons.moon}
          </button>
          <button type="button" class="site-nav-toggle" id="nav-toggle" aria-label="Toggle navigation" aria-expanded="${state.mobileMenuOpen}" aria-controls="site-nav-menu">
            ${state.mobileMenuOpen ? icons.close : icons.menu}
          </button>
        </div>

        <div class="site-nav-menu ${state.mobileMenuOpen ? 'is-open' : ''}" id="site-nav-menu">
          <nav class="site-nav-links" aria-label="Primary navigation">
            <a class="site-nav-link" href="${HOME_PAGE}">Home</a>
            <div class="site-nav-dropdown ${isProd ? 'is-open' : ''}" id="product-dropdown">
              <button type="button" class="site-nav-trigger is-current" id="product-trigger" aria-expanded="${isProd}" aria-controls="mega-panel">
                <span>Products</span>
                <svg class="site-nav-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              <div class="mega-panel" id="mega-panel" role="region" aria-label="Products and integrations">
                ${renderMegaPanelMarkup()}
              </div>
            </div>
            <a class="site-nav-link" href="#features-section" data-scroll="features-section">Features</a>
            <a class="site-nav-link" href="#autofix-showcase" data-scroll="autofix-showcase">AI Auto-Fix</a>
            <a class="site-nav-link" href="#pricing-section" data-scroll="pricing-section">Pricing</a>
            <a class="site-nav-link" href="#faq-section" data-scroll="faq-section">FAQ</a>
          </nav>
          <div class="site-nav-actions">
            <button type="button" class="theme-toggle-btn site-nav-theme-desktop" data-toggle-theme aria-label="${state.theme === 'light' ? 'Day mode (Click for Night mode)' : 'Night mode (Click for Day mode)'}" title="${state.theme === 'light' ? 'Day mode (Click for Night mode)' : 'Night mode (Click for Day mode)'}" aria-pressed="${state.theme === 'light'}">
              ${state.theme === 'light' ? icons.sun : icons.moon}
            </button>
            ${
              state.user
                ? `<button type="button" id="header-logout-btn" class="site-nav-secondary">Log out</button>
                   <a class="site-nav-cta" href="${wmUrl('/dashboard')}">Dashboard</a>`
                : `<a class="site-nav-secondary" href="${wmUrl('/login')}">Log in</a>
                   <a class="site-nav-cta" href="${wmUrl('/signup')}">Start Free</a>`
            }
          </div>
        </div>
      </div>
    </header>
  `;
}

function renderFooter() {
  return `
    <footer class="site-footer">
      <div class="container footer-grid">
        <div class="brand-logo" style="font-size:13.5px;">
          ${icons.detectbugMark}
          <span>&copy; 2026 PinSnap, AuditSnap &amp; DetectBug (BuildMesh) &middot; <span class="mono-text">detectbug.dev</span></span>
        </div>
        <div class="footer-links">
          <a href="${HOME_PAGE}">Suite Home</a>
          <a href="${PINSNAP_PAGE}">PinSnap</a>
          <a href="${AUDITSNAP_PAGE}">AuditSnap</a>
          <a href="${MAIN_SITE_BASE ? `${MAIN_SITE_BASE}/privacy.html` : (SITE_MOUNT_ROOT ? `${SITE_MOUNT_ROOT}/privacy.html` : '/privacy.html')}">Privacy</a>
          <a href="${MAIN_SITE_BASE ? `${MAIN_SITE_BASE}/terms.html` : (SITE_MOUNT_ROOT ? `${SITE_MOUNT_ROOT}/terms.html` : '/terms.html')}">Terms</a>
          <a href="${wmUrl('/login')}">Log in</a>
          <a href="${wmUrl('/signup')}">Sign up</a>
        </div>
      </div>
    </footer>
  `;
}

function renderAuthView(mode) {
  if (mode === 'verify-email') {
    const email = state.verifyEmailAddress || '';
    return `
      ${renderHeader()}
      <main class="auth-page">
        <div class="auth-card auth-verify-card">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
            ${icons.detectbugMark}
            <span class="tag-badge tag-info">Email Verification Required</span>
          </div>
          <h1 style="margin:0 0 6px;font-size:23px;font-weight:800;">Verify your DetectBug email</h1>
          <p class="muted-text" style="margin:0 0 16px;font-size:13.5px;">
            Enter the 6-digit verification code sent to <strong>${esc(email || 'your email')}</strong>.
            ${state.pendingQuickPreviewUrl ? ` You will return directly to Quick Preview for <code>${esc(state.pendingQuickPreviewUrl)}</code>.` : ''}
          </p>
          ${state.verifyPreviewCode ? `<div class="notice-banner info" style="margin-bottom:14px;"><strong>Dev / Local Verification Code:</strong> <code>${esc(state.verifyPreviewCode)}</code> (Live email transport is not configured yet).</div>` : ''}
          <div id="auth-error-banner" class="error-banner" hidden></div>
          <form id="verify-email-form" style="display:flex;flex-direction:column;gap:13px;" novalidate>
            <div class="form-group">
              <label class="form-label" for="verify-email-input">Email</label>
              <input id="verify-email-input" type="email" class="form-input" value="${esc(email)}" placeholder="you@company.com" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="verify-code-input">6-Digit Verification Code</label>
              <input id="verify-code-input" type="text" class="form-input mono-text" maxlength="10" placeholder="Enter 6-digit code" required />
            </div>
            <button type="submit" class="btn btn-primary" style="width:100%;">Verify &amp; Continue →</button>
          </form>
          <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);" class="auth-sub-links">
            <button type="button" id="resend-verify-btn" class="btn btn-secondary btn-sm">Resend Code</button>
            <a href="${wmUrl('/login')}" style="color:var(--cyan);font-weight:600;">Back to Log in</a>
          </div>
        </div>
      </main>
    `;
  }

  if (mode === 'forgot-password') {
    return `
      ${renderHeader()}
      <main class="auth-page">
        <div class="auth-card">
          <h1 style="margin:0 0 6px;font-size:23px;font-weight:800;">Reset your password</h1>
          <p class="muted-text" style="margin:0 0 18px;font-size:13.5px;">Enter the email tied to your DetectBug workspace to request a password reset code.</p>
          <div id="auth-error-banner" class="error-banner" hidden></div>
          <form id="forgot-password-form" style="display:flex;flex-direction:column;gap:13px;" novalidate>
            <div class="form-group">
              <label class="form-label" for="forgot-email-input">Work Email</label>
              <input id="forgot-email-input" type="email" class="form-input" value="${esc(state.resetEmail)}" placeholder="you@company.com" required />
            </div>
            <button type="submit" class="btn btn-primary" style="width:100%;">Send Reset Code →</button>
          </form>
          <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border);" class="auth-sub-links">
            <a href="${wmUrl('/reset-password')}" style="color:var(--cyan);font-weight:600;">Already have a reset code?</a>
            <a href="${wmUrl('/login')}" class="muted-text">Back to Log in</a>
          </div>
        </div>
      </main>
    `;
  }

  if (mode === 'reset-password') {
    return `
      ${renderHeader()}
      <main class="auth-page">
        <div class="auth-card">
          <h1 style="margin:0 0 6px;font-size:23px;font-weight:800;">Create new password</h1>
          <p class="muted-text" style="margin:0 0 16px;font-size:13.5px;">Enter your email, reset code, and new password.</p>
          ${state.resetPreviewCode ? `<div class="notice-banner info" style="margin-bottom:14px;"><strong>Dev / Local Reset Code:</strong> <code>${esc(state.resetPreviewCode)}</code></div>` : ''}
          <div id="auth-error-banner" class="error-banner" hidden></div>
          <form id="reset-password-form" style="display:flex;flex-direction:column;gap:13px;" novalidate>
            <div class="form-group">
              <label class="form-label" for="reset-email-input">Email</label>
              <input id="reset-email-input" type="email" class="form-input" value="${esc(state.resetEmail)}" placeholder="you@company.com" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="reset-token-input">Reset Code</label>
              <input id="reset-token-input" type="text" class="form-input mono-text" placeholder="e.g. A1B2C3D4" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="reset-password-input">New Password</label>
              <input id="reset-password-input" type="password" class="form-input" placeholder="Minimum 8 characters" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="reset-confirm-input">Confirm New Password</label>
              <input id="reset-confirm-input" type="password" class="form-input" placeholder="Re-enter new password" required />
            </div>
            <button type="submit" class="btn btn-primary" style="width:100%;">Update Password →</button>
          </form>
        </div>
      </main>
    `;
  }

  const isSignup = mode === 'signup';
  return `
    ${renderHeader()}
    <main class="auth-page">
      <div class="auth-card">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
          ${icons.detectbugMark}
          <div>
            <div style="font-weight:800;font-size:15px;">DetectBug <span style="color:var(--muted);font-weight:600;">by BuildMesh</span></div>
            <div class="mono-text muted-text" style="font-size:11px;">detectbug.dev</div>
          </div>
        </div>
        <h1 style="margin:0 0 6px;font-size:24px;font-weight:800;">${isSignup ? 'Create your DetectBug account' : 'Log in to DetectBug'}</h1>
        <p class="muted-text" style="margin:0 0 18px;font-size:13.5px;">
          ${isSignup ? 'Start on Starter (Free) with Quick Preview &amp; up to 3 monitored websites.' : 'Sign in to run live website checks, AI diagnostics, and Auto-Fix workflows.'}
        </p>

        ${state.pendingQuickPreviewUrl ? `<div class="notice-banner info" style="margin-bottom:12px;"><strong>Quick Preview Ready:</strong> Verify your account to automatically scan <code>${esc(state.pendingQuickPreviewUrl)}</code>.</div>` : ''}
        ${state.pendingPlan && isSignup ? `<div class="notice-banner info" style="margin-bottom:12px;">Selected: <strong>${esc(state.pendingPlan)}</strong> — create your free workspace first; Lemon Squeezy upgrade opens separately once credentials are configured.</div>` : ''}

        <div class="oauth-row" role="group" aria-label="Single sign-on options">
          <button type="button" class="oauth-btn" id="oauth-google-btn" data-oauth-provider="google">${icons.google}<span>Continue with Google</span></button>
          <button type="button" class="oauth-btn" id="oauth-github-btn" data-oauth-provider="github">${icons.github}<span>Continue with GitHub</span></button>
        </div>

        <div class="auth-divider"><span>or use work email</span></div>

        <div id="auth-error-banner" class="error-banner" hidden></div>

        <form id="auth-form" data-mode="${mode}" style="display:flex;flex-direction:column;gap:13px;" novalidate>
          ${
            isSignup
              ? `<div class="form-group">
                  <label class="form-label" for="auth-name">Full Name</label>
                  <input id="auth-name" type="text" class="form-input" placeholder="e.g. Alex Rivera" required />
                  <span class="field-error" id="err-name"></span>
                </div>`
              : ''
          }
          <div class="form-group">
            <label class="form-label" for="auth-email">Work Email</label>
            <input id="auth-email" type="email" class="form-input" placeholder="you@company.com" required />
            <span class="field-error" id="err-email"></span>
          </div>
          <div class="form-group">
              <div style="display:flex;justify-content:space-between;align-items:center;">
              <label class="form-label" for="auth-password">Password</label>
              ${!isSignup ? `<a href="${wmUrl('/forgot-password')}" style="font-size:12px;color:var(--cyan);font-weight:600;">Forgot password?</a>` : ''}
            </div>
            <input id="auth-password" type="password" class="form-input" placeholder="${isSignup ? 'Minimum 8 characters' : 'Enter password'}" required />
            <span class="field-error" id="err-password"></span>
          </div>
          ${
            isSignup
              ? `<div class="form-group">
                  <label class="form-label" for="auth-confirm">Confirm Password</label>
                  <input id="auth-confirm" type="password" class="form-input" placeholder="Re-enter password" required />
                  <span class="field-error" id="err-confirm"></span>
                </div>`
              : ''
          }
          <button type="submit" class="btn btn-primary" style="width:100%;margin-top:4px;">${isSignup ? 'Create Account &amp; Verify Email →' : 'Log In to DetectBug →'}</button>
        </form>

        <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px;">
          ${isSignup ? `<span class="muted-text">Already registered? <a href="${wmUrl('/login')}" style="color:var(--cyan);font-weight:600;">Log in</a></span>` : `<span class="muted-text">No account? <a href="${wmUrl('/signup')}" style="color:var(--cyan);font-weight:600;">Create Free Account</a></span>`}
          <button type="button" id="demo-login-btn" class="btn btn-ghost btn-sm">Demo Preview</button>
        </div>
      </div>
    </main>
  `;
}

function renderDashboardShell(pageTitle, bodyHtml) {
  const openCount = state.issues.filter((i) => i.status !== 'resolved').length;
  const pendingFixes = state.issues.filter((i) => ['awaiting_approval', 'fix_proposed'].includes(i.lifecycle)).length;
  const verifiedInt = state.integrations.filter((i) => i.verified).length;
  const cfg = getBackendConfig();

  const navItems = [
    { hash: '/dashboard', label: 'Overview', icon: icons.chart },
    { hash: '/sites', label: 'Websites', icon: icons.globe, count: state.sites.length },
    { hash: '/issues', label: 'AI Diagnostics', icon: icons.cpu, count: openCount },
    { hash: '/autofix', label: 'Auto-Fix Center', icon: icons.wrench, count: pendingFixes },
    { hash: '/scans', label: 'Scan History', icon: icons.clock, count: state.scans.length },
    { hash: '/integrations', label: 'Integrations', icon: icons.link, count: verifiedInt },
    { hash: '/settings', label: 'Billing & Settings', icon: icons.settings }
  ];

  return `
    <div class="dash-shell">
      ${state.dashSidebarOpen ? `<div class="dash-sidebar-backdrop" id="dash-sidebar-backdrop"></div>` : ''}
      <aside class="dash-sidebar ${state.dashSidebarOpen ? 'mobile-open' : ''}">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;padding:4px;">
            <a href="${wmUrl('/')}" id="dash-home-exit" class="brand-logo" style="font-size:15px;">
              ${icons.detectbugMark}
              <span class="brand-lockup-text">
                <span class="brand-wordmark" style="font-size:15px;">Detect<span class="brand-wordmark-accent">Bug</span></span>
                <span class="brand-byline">BuildMesh SaaS</span>
              </span>
            </a>
            <button type="button" class="btn btn-ghost btn-sm dash-mobile-bar" id="close-dash-sidebar" aria-label="Close navigation">${icons.close}</button>
          </div>

          <nav class="dash-nav" aria-label="Dashboard navigation">
            ${navItems
              .map(
                (item) => `
              <button type="button" class="dash-nav-btn ${state.route === item.hash ? 'active' : ''}" data-nav="${item.hash}">
                <span class="dash-nav-left">${item.icon}<span>${item.label}</span></span>
                ${typeof item.count === 'number' ? `<span class="dash-count">${item.count}</span>` : ''}
              </button>
            `
              )
              .join('')}
          </nav>
        </div>

        <div class="dash-sidebar-footer">
          <div class="sidebar-meta-card">
            <div>
              <div class="sidebar-label">Current Plan</div>
              <div class="sidebar-value">${esc((PLAN_RULES[state.user.plan] || PLAN_RULES.Starter).label)}</div>
            </div>
            ${!isDemoUser() && state.user.plan !== 'Agency' ? `<button type="button" id="open-upgrade-btn" class="btn btn-primary btn-sm">Upgrade</button>` : ''}
          </div>

          <div class="sidebar-meta-card">
            <div>
              <div class="sidebar-label">Data Source</div>
              <div class="sidebar-value" style="display:flex;align-items:center;gap:6px;">
                <span class="status-dot ${cfg.mode === 'remote' ? 'healthy' : 'warning'}"></span>
                <span>${cfg.mode === 'remote' ? 'Production Backend API' : 'Local Preview Only'}</span>
              </div>
            </div>
          </div>

          <div class="user-card">
            <div style="display:flex;align-items:center;gap:8px;min-width:0;">
              <span class="user-avatar" aria-hidden="true">${esc(state.user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</span>
              <div style="min-width:0;">
                <div style="font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(state.user.name)}</div>
                <div class="muted-text" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(state.user.email)}</div>
              </div>
            </div>
            <button type="button" id="logout-btn" class="btn btn-secondary btn-sm" aria-label="Exit Dashboard">${icons.logout}</button>
          </div>
        </div>
      </aside>

      <div class="dash-main">
        <header class="dash-topbar">
          <div class="dash-topbar-left">
            <button type="button" id="open-dash-sidebar" class="btn btn-secondary btn-sm dash-mobile-bar" aria-label="Open navigation">${icons.menu}</button>
            <h1 style="margin:0;font-size:18px;font-weight:800;">${pageTitle}</h1>
            ${isDemoUser() ? `<span class="tag-badge tag-warning">Demo Mode (Read-Only)</span>` : `<span class="tag-badge tag-success">${esc(state.user.plan)}</span>`}
          </div>
          <div class="dash-topbar-actions">
            <button type="button" class="theme-toggle-btn" data-toggle-theme aria-label="${state.theme === 'light' ? 'Day mode (Click for Night mode)' : 'Night mode (Click for Day mode)'}" title="${state.theme === 'light' ? 'Day mode (Click for Night mode)' : 'Night mode (Click for Day mode)'}" aria-pressed="${state.theme === 'light'}">${state.theme === 'light' ? icons.sun : icons.moon}</button>
            ${
              isDemoUser()
                ? `<button type="button" id="demo-to-signup-btn" class="btn btn-primary btn-sm">Create Real Account →</button>`
                : `<button type="button" id="open-add-site-btn" class="btn btn-primary btn-sm" data-open-add-site>${icons.plus} Add Website</button>`
            }
            <button type="button" id="exit-dashboard-btn" class="btn btn-secondary btn-sm">${icons.logout} <span>Exit</span></button>
          </div>
        </header>

        <nav class="dash-mobile-subnav" aria-label="Quick dashboard section navigation">
          ${navItems
            .map(
              (item) => `
            <button type="button" class="dash-subnav-pill ${state.route === item.hash ? 'active' : ''}" data-nav="${item.hash}">
              ${item.icon}
              <span>${item.label}</span>
            </button>
          `
            )
            .join('')}
        </nav>

        <main class="dash-content">
          ${
            isDemoUser()
              ? `<section class="notice-banner" role="status" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:0;">
                  <div><strong>Demo Environment — Simulated Monitoring Telemetry Only:</strong> Create a free account to monitor your real websites and store real scan history.</div>
                  <button type="button" id="demo-to-signup-btn-banner" class="btn btn-primary btn-sm">Create Free Account →</button>
                </section>`
              : ''
          }
          ${bodyHtml}
        </main>
      </div>
    </div>
  `;
}

function renderModal() {
  if (!state.modal) return '';

  if (state.modal.type === 'add-site') {
    const isStarter = !canAccessTier(state.user?.plan, 'pro');
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="add-site-title">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <h2 id="add-site-title" style="margin:0;font-size:18px;font-weight:800;">Add Website to Monitor</h2>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>
          <form id="add-site-form" style="display:flex;flex-direction:column;gap:13px;">
            <div class="form-group">
              <label class="form-label" for="new-site-url">Website URL</label>
              <input id="new-site-url" type="url" class="form-input" placeholder="https://example.com" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="new-site-name">Display Name (Optional)</label>
              <input id="new-site-name" type="text" class="form-input" placeholder="e.g. Client Marketing Site" />
            </div>
            <div class="modal-two-col">
              <div class="form-group">
                <label class="form-label" for="new-site-mode">Scan Mode</label>
                <select id="new-site-mode" class="form-select">
                  <option value="automatic" selected>Automatic Scheduled</option>
                  <option value="manual">Manual Only</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label" for="new-site-schedule">Cadence</label>
                <select id="new-site-schedule" class="form-select">
                  <option value="Daily" selected>Daily</option>
                  <option value="Weekly">Weekly</option>
                  <option value="Hourly">${isStarter ? 'Hourly (Requires Pro)' : 'Hourly'}</option>
                  <option value="Every 15m">${isStarter ? 'Every 15m (Requires Pro)' : 'Every 15 minutes'}</option>
                </select>
              </div>
            </div>
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;padding:10px 12px;border-radius:8px;background:var(--primary-soft);border:1px solid var(--info-border);">
              <input id="new-site-autosolve" type="checkbox" checked />
              <span>Prepare verified AI Auto-Fix diff proposals on detected bugs (approval required before deploy)</span>
            </label>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px;">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
              <button type="submit" class="btn btn-primary btn-sm">Add Website →</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'verify-site') {
    const site = state.sites.find((s) => s.id === state.modal.siteId);
    if (!site) return '';
    const vToken = site.verificationToken || '';
    let hostLabel = '';
    try { hostLabel = new URL(site.url).hostname.replace(/^www\./i, ''); } catch {}
    const fileUrl = hostLabel ? `https://${hostLabel}/.well-known/detectbug-verification.txt` : `${site.url.replace(/\/$/, '')}/.well-known/detectbug-verification.txt`;
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card wide" role="dialog" aria-modal="true" aria-labelledby="verify-site-title">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <h2 id="verify-site-title" style="margin:0;font-size:18px;font-weight:800;">Verify Website Ownership</h2>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>
          ${site.verified ? `<div class="notice-banner info" style="margin-bottom:12px;">Domain ownership is already verified for <strong>${esc(site.url)}</strong>.</div>` : ''}
          ${state.modal.error ? `<div class="error-banner" style="margin-bottom:12px;word-break:break-word;">${esc(state.modal.error)}</div>` : ''}
          <p class="muted-text" style="margin:0 0 12px;font-size:13.5px;">Complete <strong>any one</strong> of the 3 verification methods below for <strong>${esc(site.url)}</strong> using your unique token <code>${esc(vToken)}</code>:</p>
          <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:14px;">
            <div class="code-diff-box">
              <div class="diff-header"><span>1. HTML &lt;meta&gt; Tag inside homepage &lt;head&gt;</span></div>
              <div class="diff-lines"><div class="diff-line add">&lt;meta name="detectbug-verification" content="${esc(vToken)}" /&gt;</div></div>
            </div>
            <div class="code-diff-box">
              <div class="diff-header"><span>2. Verification File at ${esc(fileUrl)}</span></div>
              <div class="diff-lines"><div class="diff-line add">${esc(vToken)}</div></div>
            </div>
            <div class="code-diff-box">
              <div class="diff-header"><span>3. DNS TXT Record on ${esc(hostLabel || 'root domain')} (or _detectbug-verification.${esc(hostLabel || 'domain')})</span></div>
              <div class="diff-lines"><div class="diff-line add">${esc(vToken)}</div></div>
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
            <button type="button" class="btn btn-primary btn-sm" id="confirm-site-verify-btn" data-id="${esc(site.id)}" ${site.verified ? 'disabled' : ''}>Confirm Verification →</button>
          </div>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'scanning') {
    return `
      <div class="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="scan-prog-title">
          <h2 id="scan-prog-title" style="margin:0 0 8px;font-size:18px;font-weight:800;">Scanning ${esc(state.modal.siteName)}</h2>
          <p class="muted-text" style="margin:0 0 14px;font-size:13.5px;">${esc(state.modal.stageLabel || 'Running checks...')}</p>
          <div class="progress-track" style="margin-bottom:8px;"><div class="progress-bar" style="width:${state.modal.pct || 10}%"></div></div>
          <div style="text-align:right;font-size:12px;font-weight:700;">${state.modal.pct || 10}%</div>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'issue') {
    const iss = state.issues.find((x) => x.id === state.modal.issueId);
    if (!iss) return '';
    const fix = getSuggestedAutoFix(iss);
    const lc = getLifecycleBadge(iss.lifecycle);
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card wide" role="dialog" aria-modal="true" aria-labelledby="issue-detail-title">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px;">
            <div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
                <span class="tag-badge ${iss.severity === 'critical' ? 'tag-danger' : 'tag-warning'}">${esc(iss.severity)} · ${esc(iss.category)}</span>
                <span class="tag-badge ${lc.cls}">${esc(lc.label)}</span>
                <span class="tag-badge tag-neutral">Test: ${esc(iss.testingStatus || 'untested')}</span>
              </div>
              <h2 id="issue-detail-title" style="margin:0;font-size:19px;font-weight:800;">${esc(iss.title)}</h2>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>

          <div class="pipeline-steps">
            ${LIFECYCLE_STAGES.map((st) => `<span class="pipeline-step ${iss.lifecycle === st.id ? (st.id === 'failed' ? 'failed' : 'active') : (iss.status === 'resolved' && st.id !== 'failed' ? 'done' : '')}">${esc(st.label)}</span>`).join('')}
          </div>

          <div class="diag-meta-grid" style="margin-bottom:12px;">
            <div class="diag-box"><label>Affected Website &amp; URL</label><div class="mono-text" style="font-size:12px;"><strong>${esc(iss.siteName)}</strong> · ${esc(iss.pageUrl)}</div></div>
            <div class="diag-box"><label>Detection Time &amp; Selector</label><div class="mono-text" style="font-size:12px;">${esc(new Date(iss.detectedAt).toLocaleString())} · ${esc(iss.selector)}</div></div>
            <div class="diag-box"><label>Error Details</label><div style="font-size:13px;">${esc(iss.description)}</div></div>
            <div class="diag-box"><label>Recommended Solution</label><div style="font-size:13px;">${esc(iss.recommendedSolution || iss.recommendation)}</div></div>
            <div class="diag-box"><label>Possible Root Cause (AI)</label><div style="font-size:13px;">${esc(iss.rootCause)}</div></div>
            <div class="diag-box"><label>Business Impact</label><div style="font-size:13px;">${esc(iss.businessImpact)}</div></div>
          </div>

          <div style="margin-bottom:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px;">
              <strong style="font-size:13px;">AI-Generated Fix Proposal (${esc(iss.aiConfidence || 'Verified Analysis')})</strong>
              <span class="muted-text" style="font-size:12px;">${esc(fix.summary)}</span>
            </div>
            ${renderCodeDiffViewer(fix.diff, fix.filePath)}
          </div>

          <div class="modal-two-col" style="margin-bottom:14px;">
            <div class="form-group">
              <label class="form-label" for="modal-assignee">Assignee</label>
              <select id="modal-assignee" class="form-select">
                ${['Auto-Solver', 'Design', 'Dev', 'Content', 'Unassigned'].map((a) => `<option value="${a}" ${iss.assignee === a ? 'selected' : ''}>${a}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="modal-status">Status</label>
              <select id="modal-status" class="form-select">
                <option value="open" ${iss.status === 'open' ? 'selected' : ''}>Open</option>
                <option value="in_progress" ${iss.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
                <option value="resolved" ${iss.status === 'resolved' ? 'selected' : ''}>Resolved</option>
              </select>
            </div>
          </div>

          <div style="margin-bottom:14px;padding:12px;border-radius:10px;border:1px solid var(--border);background:var(--bg);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
              <strong style="font-size:13px;">External Issue Synchronization</strong>
              <span class="muted-text" style="font-size:11.5px;">Authorized push only · prevents duplicates</span>
            </div>
            ${Array.isArray(iss.syncedLinks) && iss.syncedLinks.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">${iss.syncedLinks.map((lk) => lk.externalUrl ? `<a class="tag-badge tag-success" href="${esc(lk.externalUrl)}" target="_blank" rel="noreferrer">${esc(lk.provider)}: ${esc(lk.externalId || 'Synced')} ↗</a>` : `<span class="tag-badge tag-success">${esc(lk.provider)}: ${esc(lk.externalId || 'Synced')}</span>`).join('')}</div>` : `<div class="muted-text" style="font-size:12px;margin-bottom:8px;">Not synced to any external issue tracker yet.</div>`}
            ${(() => {
              const verifiedIntegrations = (state.integrations || []).filter((i) => i.verified);
              if (!verifiedIntegrations.length) {
                return `<div class="muted-text" style="font-size:12px;">Verify an integration in <a href="${wmUrl('/integrations')}">Integrations Hub</a> to push issues.</div>`;
              }
              return `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                <select id="modal-sync-provider" class="form-select" style="flex:1 1 200px;min-height:36px;">
                  ${verifiedIntegrations.map((vi) => {
                    const pDef = INTEGRATION_PROVIDERS.find((x) => x.id === vi.provider);
                    const already = (iss.syncedLinks || []).some((lk) => lk.provider === vi.provider && lk.status === 'synced');
                    return `<option value="${esc(vi.provider)}">${esc(pDef?.name || vi.provider)}${already ? ' (Already synced)' : ''}</option>`;
                  }).join('')}
                </select>
                <button type="button" class="btn btn-primary btn-sm" id="modal-sync-issue-btn" data-id="${esc(iss.id)}">Push Issue →</button>
              </div>`;
            })()}
          </div>

          <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-danger btn-sm" id="modal-delete-issue" data-id="${esc(iss.id)}">Delete</button>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary btn-sm" data-goto-autofix="${esc(iss.id)}">Open Auto-Fix Center</button>
              ${iss.status !== 'resolved' ? `<button type="button" class="btn btn-primary btn-sm" data-autofix-approve="${esc(iss.id)}">Approve &amp; Verify Fix</button>` : ''}
              <button type="button" class="btn btn-secondary btn-sm" id="modal-save-issue" data-id="${esc(iss.id)}">Save Changes</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'integration') {
    const prov = INTEGRATION_PROVIDERS.find((p) => p.id === state.modal.providerId);
    if (!prov) return '';
    const existing = state.integrations.find((i) => i.provider === prov.id);
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="integ-modal-title">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="integ-brand" aria-hidden="true">${providerIcon(prov.id)}</span>
              <div>
                <h2 id="integ-modal-title" style="margin:0;font-size:18px;font-weight:800;">Configure ${esc(prov.name)}</h2>
                <div class="muted-text" style="font-size:12.5px;">${esc(prov.desc)}</div>
              </div>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>

          <div class="notice-banner info" style="font-size:12.5px;">
            <strong>Verification Policy:</strong> Saving credentials puts ${esc(prov.name)} in <em>Saved (Unverified)</em> status. Click <strong>Test Connection</strong> afterward to verify live endpoint delivery before marking Connected.
          </div>

          <form id="integ-config-form" data-provider="${esc(prov.id)}" style="display:flex;flex-direction:column;gap:13px;">
            ${prov.fields
              .map((f) => {
                const isSensitive = Boolean(f.sensitive);
                const maskedVal = String(existing?.config?.[f.key] || '');
                const hasSavedSecret = isSensitive && Boolean(existing?.configuredFields?.[f.key] || maskedVal);
                const inputType = isSensitive ? 'password' : (f.type === 'email' ? 'email' : 'text');
                const inputVal = isSensitive ? '' : maskedVal;
                const ph = hasSavedSecret ? 'Leave blank to keep existing credential' : f.placeholder;
                return `
              <div class="form-group">
                <label class="form-label" for="integ-field-${esc(f.key)}">${esc(f.label)}${f.required ? ' *' : ''}</label>
                <input id="integ-field-${esc(f.key)}" name="${esc(f.key)}" type="${inputType}" class="form-input" autocomplete="off" placeholder="${esc(ph)}" value="${esc(inputVal)}" />
                ${
                  hasSavedSecret
                    ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;font-size:11.5px;">
                        <span class="muted-text">Saved securely (${esc(maskedVal)}) — leave blank to keep existing credential.</span>
                        <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;color:var(--danger);">
                          <input type="checkbox" data-clear-field="${esc(f.key)}" />
                          <span>Remove</span>
                        </label>
                      </div>`
                    : ''
                }
              </div>
            `;
              })
              .join('')}

            <label style="display:flex;align-items:center;gap:8px;font-size:13px;padding:10px 12px;border-radius:8px;background:var(--bg);border:1px solid var(--border);">
              <input id="integ-autosync" type="checkbox" ${!existing || existing.autoSync ? 'checked' : ''} />
              <span>Dispatch automatic alert notifications after verified scans</span>
            </label>

            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px;">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
              <button type="submit" class="btn btn-primary btn-sm">Save Configuration →</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'checkout') {
    const plan = ['Pro', 'Agency'].includes(state.modal.plan) ? state.modal.plan : 'Pro';
    const cycle = state.modal.cycle === 'annual' ? 'annual' : 'monthly';
    const pricing = PLAN_PRICING[plan];
    const dueAmount = cycle === 'annual' ? pricing.annualTotal : pricing.monthly;
    const lsConfigured = isMonitoringCheckoutConfigured(plan);
    const missingLs = getMonitoringMissingLsFields(plan);
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h2 id="checkout-title" style="margin:0;font-size:18px;font-weight:800;">Lemon Squeezy Checkout &amp; License</h2>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>
          <div class="modal-two-col" style="margin-bottom:12px;">
            <button type="button" class="btn ${plan === 'Pro' ? 'btn-primary' : 'btn-secondary'} btn-sm" data-checkout-plan="Pro">Pro ($${cycle === 'annual' ? PLAN_PRICING.Pro.annual : PLAN_PRICING.Pro.monthly}/mo)</button>
            <button type="button" class="btn ${plan === 'Agency' ? 'btn-primary' : 'btn-secondary'} btn-sm" data-checkout-plan="Agency">Agency ($${cycle === 'annual' ? PLAN_PRICING.Agency.annual : PLAN_PRICING.Agency.monthly}/mo)</button>
          </div>
          <div style="display:flex;gap:8px;margin-bottom:12px;">
            <button type="button" class="btn ${cycle === 'monthly' ? 'btn-primary' : 'btn-secondary'} btn-sm" data-checkout-cycle="monthly">Monthly</button>
            <button type="button" class="btn ${cycle === 'annual' ? 'btn-primary' : 'btn-secondary'} btn-sm" data-checkout-cycle="annual">Annual (Save 20%)</button>
          </div>
          <div id="checkout-error" class="error-banner" hidden></div>
          ${
            lsConfigured
              ? `<div style="display:flex;justify-content:flex-end;gap:8px;">
                  <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
                  <button type="button" id="checkout-ls-proceed-btn" data-plan="${esc(plan)}" data-cycle="${esc(cycle)}" class="btn btn-primary btn-sm">Proceed to Checkout ($${dueAmount}) →</button>
                </div>`
              : `<div id="checkout-unconfigured-notice" class="notice-banner">
                  <strong>Checkout Not Configured Yet:</strong> Missing for ${esc(plan)}: ${esc(missingLs.join(', '))}. Configure <code>pricing-config.js</code> / <code>php-backend/config.php</code> before enabling checkout.
                </div>
                <div style="display:flex;justify-content:flex-end;gap:8px;">
                  <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Close</button>
                  <button type="button" id="checkout-ls-proceed-btn" class="btn btn-primary btn-sm" disabled aria-disabled="true">Checkout Not Configured ($${dueAmount})</button>
                </div>`
          }
          <div class="auth-divider"><span>or activate License Key</span></div>
          <form id="modal-license-form" style="display:flex;gap:8px;flex-wrap:wrap;">
            <input id="modal-ls-key" type="text" class="form-input" style="flex:1 1 200px;" placeholder="Paste Website Monitoring Lemon Squeezy key..." required />
            <button type="submit" class="btn btn-secondary btn-sm">Activate Key</button>
          </form>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'oauth') {
    const prov = state.modal.provider === 'github' ? 'github' : 'google';
    const provTitle = prov === 'github' ? 'GitHub' : 'Google';
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="oauth-modal-title">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <div style="display:flex;align-items:center;gap:10px;">
              ${prov === 'github' ? icons.github : icons.google}
              <h2 id="oauth-modal-title" style="margin:0;font-size:18px;font-weight:800;">${provTitle} OAuth Not Configured Yet</h2>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>
          <div id="oauth-unconfigured-notice" class="notice-banner">
            <strong>${provTitle} login is blocked by missing OAuth credentials.</strong> Configure Client ID &amp; Secret in <code>php-backend/config.php</code> or <code>site-config.js</code> before using social sign-in.
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Close</button>
            <button type="button" class="btn btn-primary btn-sm" id="modal-use-email-auth">Use Email &amp; Password →</button>
          </div>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'demo-locked') {
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="demo-lock-title">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h2 id="demo-lock-title" style="margin:0;font-size:18px;font-weight:800;">Demo Workspace is Read-Only</h2>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>
          <p class="muted-text" style="margin:0 0 16px;">${esc(state.modal.message)}</p>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Close</button>
            <button type="button" class="btn btn-primary btn-sm" id="modal-demo-to-signup">Create Free Account →</button>
          </div>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'confirm-exit') {
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="exit-modal-title">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h2 id="exit-modal-title" style="margin:0;font-size:18px;font-weight:800;">Exit Dashboard?</h2>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>
          <p class="muted-text" style="margin:0 0 16px;">Confirm to sign out of your current workspace session and return to Website Monitoring home.</p>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Stay</button>
            <button type="button" class="btn btn-danger btn-sm" id="confirm-exit-btn">Confirm Exit →</button>
          </div>
        </div>
      </div>
    `;
  }

  return '';
}

function render() {
  let html = '';
  if (state.route === '/') html = renderLandingPage(state, renderHeader, renderFooter);
  else if (state.route === '/login') html = renderAuthView('login');
  else if (state.route === '/signup') html = renderAuthView('signup');
  else if (state.route === '/verify-email') html = renderAuthView('verify-email');
  else if (state.route === '/forgot-password') html = renderAuthView('forgot-password');
  else if (state.route === '/reset-password') html = renderAuthView('reset-password');
  else if (state.route === '/dashboard') html = renderDashboardShell('Monitoring Overview', renderOverviewView(state));
  else if (state.route === '/sites') html = renderDashboardShell('Monitored Websites', renderSitesView(state));
  else if (state.route === '/issues') html = renderDashboardShell('AI Website Diagnostics', renderIssuesView(state));
  else if (state.route === '/autofix') html = renderDashboardShell('AI Auto-Fix Center', renderAutoFixCenterView(state));
  else if (state.route === '/scans') html = renderDashboardShell('Scan History & Reports', renderScansView(state));
  else if (state.route === '/integrations') html = renderDashboardShell('Integrations Hub', renderIntegrationsView(state));
  else if (state.route === '/settings') html = renderDashboardShell('Billing, Plan & Settings', renderSettingsView(state));

  appEl.innerHTML = html + renderModal();
  attachDynamicListeners();
}

function attachDynamicListeners() {
  document.getElementById('site-search')?.addEventListener('input', (e) => {
    state.siteSearch = e.target.value;
    render();
    const inp = document.getElementById('site-search');
    if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  });

  const bindFilter = (id, key) => {
    document.getElementById(id)?.addEventListener('change', (e) => {
      state.issueFilter[key] = e.target.value;
      render();
    });
  };
  bindFilter('filter-sev', 'severity');
  bindFilter('filter-stat', 'status');
  bindFilter('filter-site', 'siteId');

  document.getElementById('trend-site-filter')?.addEventListener('change', (e) => {
    state.trendSiteId = e.target.value;
    state.selectedTrendIdx = null;
    render();
  });

  const nav = document.getElementById('site-nav');
  const toggle = document.getElementById('nav-toggle');
  const menu = document.getElementById('site-nav-menu');
  const dropdown = document.getElementById('product-dropdown');
  const trigger = document.getElementById('product-trigger');
  const isNavMobile = () => window.matchMedia('(max-width: 960px)').matches;

  const setDropdown = (open) => {
    state.megaMenu = open ? 'product' : null;
    if (!dropdown || !trigger) return;
    dropdown.classList.toggle('is-open', open);
    trigger.setAttribute('aria-expanded', String(open));
  };

  if (dropdown && trigger) {
    let closeTimer = null;
    let pinned = false;

    dropdown.addEventListener('mouseenter', () => {
      if (isNavMobile()) return;
      if (closeTimer) clearTimeout(closeTimer);
      setDropdown(true);
    });

    dropdown.addEventListener('mouseleave', () => {
      if (isNavMobile() || pinned) return;
      closeTimer = setTimeout(() => setDropdown(false), 140);
    });

    trigger.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (isNavMobile()) {
        setDropdown(!dropdown.classList.contains('is-open'));
        return;
      }
      pinned = !dropdown.classList.contains('is-open') || !pinned;
      setDropdown(pinned);
    });
  }

  if (toggle && menu) {
    toggle.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const next = !menu.classList.contains('is-open');
      state.mobileMenuOpen = next;
      menu.classList.toggle('is-open', next);
      toggle.setAttribute('aria-expanded', String(next));
      toggle.innerHTML = next ? icons.close : icons.menu;
      if (!next) setDropdown(false);
    });

    menu.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        state.mobileMenuOpen = false;
        menu.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.innerHTML = icons.menu;
        setDropdown(false);
      });
    });
  }

  if (nav) {
    nav.classList.toggle('is-scrolled', window.scrollY > 10);
  }
}

window.addEventListener(
  'scroll',
  () => {
    const nav = document.getElementById('site-nav');
    if (nav) nav.classList.toggle('is-scrolled', window.scrollY > 10);
  },
  { passive: true }
);

async function runAuthenticatedQuickPreview(targetUrl) {
  const normalized = normalizeUrl(targetUrl || state.heroDemo.url);
  if (!normalized) {
    showToast('Enter a valid URL (e.g. https://yourwebsite.com)', 'error');
    return;
  }
  state.heroDemo.url = normalized;
  state.heroDemo.error = '';
  state.heroDemo.scanning = true;
  state.heroDemo.progress = 22;
  state.heroDemo.stageLabel = 'Running live HTTP, TLS & availability checks...';
  render();

  const timer = setInterval(() => {
    if (state.heroDemo.scanning && state.heroDemo.progress < 86) {
      state.heroDemo.progress += 12;
      state.heroDemo.stageLabel = state.heroDemo.progress >= 55
        ? 'Checking internal links, JS runtime errors & accessibility...'
        : 'Inspecting SSL/TLS certificate & response headers...';
      render();
    }
  }, 500);

  try {
    const res = await api.quickPreview.scan(normalized);
    clearInterval(timer);
    state.heroDemo.scanning = false;
    state.heroDemo.progress = 100;
    state.heroDemo.result = res;
    savePendingQpUrl('');
    render();
    showToast(`Quick Preview complete (${res.scan.healthScore}% health · ${res.issues.length} issue(s))`);
    document.getElementById('quick-preview-results')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    clearInterval(timer);
    state.heroDemo.scanning = false;
    const rawMsg = String(err?.message || 'Quick Preview scan failed.');
    state.heroDemo.error = rawMsg.replace(/^BACKEND_REQUIRED:\s*/, '');
    savePendingQpUrl('');
    render();
    showToast(state.heroDemo.error, 'error');
  }
}

async function completeAuthRedirect(user, isNew, label) {
  state.user = user;
  state.modal = null;
  const qpUrl = state.pendingQuickPreviewUrl || readPendingQpUrl();
  const wantsQp = Boolean(qpUrl || (state.redirectAfterAuth && state.redirectAfterAuth.includes('quickPreview=run')));
  const dest = wantsQp
    ? `/?quickPreview=run${qpUrl ? `&url=${encodeURIComponent(qpUrl)}` : ''}`
    : (state.redirectAfterAuth || '/dashboard');
  state.redirectAfterAuth = null;
  if (wantsQp) {
    state.autoTriggerQuickPreview = true;
    if (qpUrl) state.heroDemo.url = qpUrl;
  }
  await refreshWorkspaceData();
  showToast(isNew ? `Verified DetectBug account via ${label}` : `Signed in via ${label}`);
  navigate(dest);
}

/* ---------- Delegated Event Listeners ---------- */
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-toggle-theme]')) {
    state.theme = applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    render();
    return;
  }

  if (state.megaMenu && !e.target.closest('#product-dropdown')) {
    state.megaMenu = null;
    document.getElementById('product-dropdown')?.classList.remove('is-open');
    document.getElementById('product-trigger')?.setAttribute('aria-expanded', 'false');
  }

  const scrollLink = e.target.closest('[data-scroll]');
  if (scrollLink) {
    e.preventDefault();
    const id = scrollLink.getAttribute('data-scroll');
    state.megaMenu = null;
    state.mobileMenuOpen = false;
    if (state.route !== '/') {
      navigate('/');
      setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 60);
    } else {
      render();
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    }
    return;
  }

  // Intercept internal DetectBug SPA <a href="/website-monitoring..."> links for clean pushState routing
  const spaAnchor = e.target.closest('a[href]');
  if (
    spaAnchor &&
    !spaAnchor.hasAttribute('download') &&
    !spaAnchor.target &&
    !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
  ) {
    const rawHref = spaAnchor.getAttribute('href') || '';
    if (rawHref && !rawHref.startsWith('#') && !rawHref.startsWith('mailto:')) {
      try {
        const parsed = new URL(spaAnchor.href, window.location.href);
        const insideSpa = parsed.origin === window.location.origin && (
          APP_BASE
            ? (parsed.pathname === APP_BASE || parsed.pathname === `${APP_BASE}/` || parsed.pathname.startsWith(`${APP_BASE}/`))
            : ALL_ROUTES.includes(parsed.pathname)
        );
        const isStaticAsset = /\.(html|css|js|svg|png|jpg|webp|webm)$/i.test(parsed.pathname) && !parsed.pathname.endsWith('/index.html');
        if (insideSpa && !isStaticAsset) {
          e.preventDefault();
          const rel = APP_BASE ? (parsed.pathname.slice(APP_BASE.length) || '/') : parsed.pathname;
          navigate(`${rel}${parsed.search || ''}`);
          if (rel === '/' || rel === '') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
          return;
        }
      } catch {}
    }
  }

  if (state.mobileMenuOpen && !e.target.closest('#site-nav')) {
    state.mobileMenuOpen = false;
    document.getElementById('site-nav-menu')?.classList.remove('is-open');
    const tgl = document.getElementById('nav-toggle');
    if (tgl) {
      tgl.setAttribute('aria-expanded', 'false');
      tgl.innerHTML = icons.menu;
    }
  }
  const billingBtn = e.target.closest('[data-billing]');
  if (billingBtn) { state.annualBilling = billingBtn.getAttribute('data-billing') === 'annual'; render(); return; }

  if (e.target.closest('#demo-login-btn') || e.target.closest('#demo-login-btn-hero')) {
    try {
      state.user = await api.auth.loginDemo();
      showToast('Opened read-only demo workspace');
      navigate('/dashboard');
    } catch (err) {
      showToast(err.message, 'error');
    }
    return;
  }

  if (e.target.closest('#demo-to-signup-btn') || e.target.closest('#demo-to-signup-btn-banner') || e.target.closest('#modal-demo-to-signup')) {
    await api.auth.logout();
    clearWorkspaceState();
    state.modal = null;
    navigate('/signup');
    return;
  }

  const oauthBtn = e.target.closest('[data-oauth-provider]');
  if (oauthBtn) {
    const provider = oauthBtn.getAttribute('data-oauth-provider');
    const mode = state.route === '/signup' ? 'signup' : 'login';
    const cfg = getBackendConfig();
    const cleanReturn = `${window.location.origin}${wmUrl('/')}`;
    const googleClientId = String(window.MONITORING_CONFIG?.googleClientId || '').trim();
    const isLoopback = window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';

    if (cfg.mode === 'remote') {
      const status = await api.auth.getOAuthProvidersStatus();
      if (status?.[provider]?.configured) {
        sessionStorage.setItem('sitepulse_oauth_ctx_v1', JSON.stringify({ mode }));
        window.location.href = `${cfg.baseUrl.replace(/\/+$/, '')}/auth/oauth/${provider}?returnTo=${encodeURIComponent(cleanReturn)}`;
        return;
      }
    }

    if (isLoopback && window.location.port !== '8080' && cfg.baseUrl !== 'http://127.0.0.1:8080/api') {
      try {
        const phpBase = 'http://127.0.0.1:8080/api';
        const phpRes = await fetch(`${phpBase}/auth/oauth/providers`);
        if (phpRes.ok) {
          const phpStatus = await phpRes.json().catch(() => null);
          if (phpStatus?.[provider]?.configured) {
            saveBackendConfig({ mode: 'remote', baseUrl: phpBase, engine: 'php-sqlite', override: true });
            sessionStorage.setItem('sitepulse_oauth_ctx_v1', JSON.stringify({ mode }));
            window.location.href = `${phpBase}/auth/oauth/${provider}?returnTo=${encodeURIComponent(cleanReturn)}`;
            return;
          }
        }
      } catch {
        // Local PHP backend on :8080 is not running
      }
    }

    if (provider === 'google' && googleClientId && !googleClientId.startsWith('YOUR_')) {
      const nonce = 'g_' + Math.random().toString(36).slice(2) + Date.now();
      sessionStorage.setItem('sitepulse_oauth_ctx_v1', JSON.stringify({ mode, googleNonce: nonce }));
      const params = new URLSearchParams({
        client_id: googleClientId, redirect_uri: cleanReturn, response_type: 'token',
        scope: 'openid email profile', prompt: 'select_account', state: nonce
      });
      window.location.href = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
      return;
    }

    state.modal = { type: 'oauth', provider, mode };
    render();
    return;
  }

  if (e.target.closest('#modal-use-email-auth')) {
    state.modal = null;
    render();
    setTimeout(() => document.getElementById('auth-email')?.focus(), 20);
    return;
  }

  const navBtn = e.target.closest('[data-nav]');
  if (navBtn) { state.dashSidebarOpen = false; navigate(navBtn.getAttribute('data-nav')); return; }

  const trendDot = e.target.closest('[data-trend-idx]');
  if (trendDot) { state.selectedTrendIdx = Number(trendDot.getAttribute('data-trend-idx')); render(); return; }

  if (e.target.closest('#open-dash-sidebar')) { state.dashSidebarOpen = true; render(); return; }
  if (e.target.closest('#close-dash-sidebar') || e.target.id === 'dash-sidebar-backdrop') { state.dashSidebarOpen = false; render(); return; }

  const landingPlanBtn = e.target.closest('[data-landing-plan]');
  if (landingPlanBtn) {
    const plan = landingPlanBtn.getAttribute('data-landing-plan');
    if (!state.user) { state.pendingPlan = plan; navigate(`/signup?plan=${plan}`); return; }
    if (isDemoUser()) { state.modal = { type: 'demo-locked', message: `Create a real account first before upgrading to ${plan}.` }; render(); return; }
    state.modal = { type: 'checkout', plan, cycle: state.annualBilling ? 'annual' : 'monthly' };
    navigate('/settings');
    return;
  }

  if (e.target.closest('#open-upgrade-btn') || e.target.closest('[data-open-upgrade]')) {
    const targetPlan = state.user?.plan === 'Pro' ? 'Agency' : 'Pro';
    state.modal = { type: 'checkout', plan: targetPlan, cycle: state.annualBilling ? 'annual' : 'monthly' };
    render();
    return;
  }

  const openCheckoutBtn = e.target.closest('[data-open-checkout]');
  if (openCheckoutBtn) {
    const targetPlan = openCheckoutBtn.getAttribute('data-open-checkout');
    state.modal = { type: 'checkout', plan: ['Pro', 'Agency'].includes(targetPlan) ? targetPlan : 'Pro', cycle: state.annualBilling ? 'annual' : 'monthly' };
    render();
    return;
  }

  const checkoutPlanBtn = e.target.closest('[data-checkout-plan]');
  if (checkoutPlanBtn && state.modal?.type === 'checkout') { state.modal.plan = checkoutPlanBtn.getAttribute('data-checkout-plan'); render(); return; }

  const checkoutCycleBtn = e.target.closest('[data-checkout-cycle]');
  if (checkoutCycleBtn && state.modal?.type === 'checkout') { state.modal.cycle = checkoutCycleBtn.getAttribute('data-checkout-cycle'); render(); return; }

  const proceedLsBtn = e.target.closest('#checkout-ls-proceed-btn');
  if (proceedLsBtn && !proceedLsBtn.disabled) {
    try {
      const res = await api.billing.checkout({ plan: proceedLsBtn.getAttribute('data-plan'), cycle: proceedLsBtn.getAttribute('data-cycle') });
      if (res.redirectCheckoutUrl) window.open(res.redirectCheckoutUrl, '_blank', 'noopener');
    } catch (err) {
      const errEl = document.getElementById('checkout-error');
      if (errEl) { errEl.textContent = err.message; errEl.hidden = false; } else handleActionError(err);
    }
    return;
  }

  if (e.target.closest('[data-open-add-site]') || e.target.closest('#open-add-site-btn')) {
    state.modal = isDemoUser() ? { type: 'demo-locked', message: 'Create a free account to add websites.' } : { type: 'add-site' };
    render();
    return;
  }

  if (e.target.closest('[data-verify-site]')) {
    state.modal = { type: 'verify-site', siteId: e.target.closest('[data-verify-site]').getAttribute('data-verify-site') };
    render();
    return;
  }

  if (e.target.closest('#confirm-site-verify-btn')) {
    const id = e.target.closest('#confirm-site-verify-btn').getAttribute('data-id');
    try {
      await api.sites.verifyOwnership(id);
      await refreshWorkspaceData();
      state.modal = null;
      showToast('Website ownership verified');
      render();
    } catch (err) {
      if (state.modal && state.modal.type === 'verify-site') {
        state.modal.error = err?.message || 'Verification failed.';
        render();
      }
      handleActionError(err);
    }
    return;
  }

  if (e.target.closest('[data-close-modal]') || e.target.id === 'modal-backdrop') { state.modal = null; render(); return; }
  if (e.target.closest('#dash-home-exit') || e.target.closest('#logout-btn') || e.target.closest('#exit-dashboard-btn')) {
    e.preventDefault();
    state.modal = { type: 'confirm-exit' };
    render();
    return;
  }
  if (e.target.closest('#confirm-exit-btn') || e.target.closest('#header-logout-btn') || e.target.closest('#mobile-header-logout-btn')) {
    await api.auth.logout();
    clearWorkspaceState();
    state.modal = null;
    showToast('Signed out cleanly');
    navigate('/');
    return;
  }

  const scanSiteBtn = e.target.closest('[data-scan-site]');
  if (scanSiteBtn) {
    const id = scanSiteBtn.getAttribute('data-scan-site');
    const site = state.sites.find((s) => s.id === id);
    if (!site) return;
    if (isDemoUser()) { state.modal = { type: 'demo-locked', message: 'Demo mode cannot run live site scans.' }; render(); return; }
    state.modal = { type: 'scanning', siteName: site.name, pct: 12, stageLabel: 'Connecting...' };
    render();
    try {
      const res = await api.sites.runScan(id, (st) => {
        state.modal = { type: 'scanning', siteName: site.name, pct: st.pct, stageLabel: st.label };
        render();
      });
      await refreshWorkspaceData();
      state.modal = null;
      showToast(`Scan complete (${res.scan.healthScore}% health · ${res.issues.length} issue(s))`);
      render();
    } catch (err) { state.modal = null; handleActionError(err); }
    return;
  }

  if (e.target.closest('#run-auto-daily-btn')) {
    if (isDemoUser()) { state.modal = { type: 'demo-locked', message: 'Demo mode is read-only.' }; render(); return; }
    state.modal = { type: 'scanning', siteName: 'All Scheduled Websites', pct: 15, stageLabel: 'Running cycle...' };
    render();
    try {
      const res = await api.sites.runAutomaticCycle({ forceAll: true });
      await refreshWorkspaceData();
      state.modal = null;
      showToast(`Scheduled cycle checked ${res.scannedCount} website(s)`);
      render();
    } catch (err) { state.modal = null; handleActionError(err); }
    return;
  }

  if (e.target.closest('#autosolve-all-btn')) {
    try {
      const res = await api.issues.autoSolveAll();
      await refreshWorkspaceData();
      showToast(`Verified ${res.solvedCount} auto-fixable issue(s)`);
      render();
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.closest('[data-toggle-mode]')) {
    const id = e.target.closest('[data-toggle-mode]').getAttribute('data-toggle-mode');
    const site = state.sites.find((s) => s.id === id);
    if (!site) return;
    const nextMode = site.mode === 'automatic' ? 'manual' : 'automatic';
    try {
      await api.sites.updateSettings(id, { mode: nextMode, schedule: site.schedule || 'Daily' });
      await refreshWorkspaceData();
      showToast(`${site.name} set to ${nextMode}`);
      render();
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.closest('[data-toggle-site]')) {
    try {
      await api.sites.toggleActive(e.target.closest('[data-toggle-site]').getAttribute('data-toggle-site'));
      await refreshWorkspaceData();
      render();
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.closest('[data-delete-site]')) {
    try {
      await api.sites.remove(e.target.closest('[data-delete-site]').getAttribute('data-delete-site'));
      await refreshWorkspaceData();
      showToast('Website deleted');
      render();
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.closest('[data-open-issue]')) {
    state.modal = { type: 'issue', issueId: e.target.closest('[data-open-issue]').getAttribute('data-open-issue') };
    render();
    return;
  }

  if (e.target.closest('[data-goto-autofix]')) {
    state.selectedAutoFixId = e.target.closest('[data-goto-autofix]').getAttribute('data-goto-autofix');
    state.modal = null;
    navigate('/autofix');
    return;
  }

  if (e.target.closest('[data-autofix-tab]')) {
    state.autoFixTab = e.target.closest('[data-autofix-tab]').getAttribute('data-autofix-tab');
    render();
    return;
  }

  if (e.target.closest('[data-autofix-select]')) {
    state.selectedAutoFixId = e.target.closest('[data-autofix-select]').getAttribute('data-autofix-select');
    render();
    return;
  }

  if (e.target.closest('[data-ai-diagnose]')) {
    try {
      await api.issues.runAiDiagnosis(e.target.closest('[data-ai-diagnose]').getAttribute('data-ai-diagnose'));
      await refreshWorkspaceData();
      showToast('AI root-cause diagnosis & fix diff updated');
      render();
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.closest('[data-autofix-approve]')) {
    try {
      await api.issues.approveAndTestFix(e.target.closest('[data-autofix-approve]').getAttribute('data-autofix-approve'));
      await refreshWorkspaceData();
      if (state.modal?.type === 'issue') state.modal = null;
      showToast('Verification checks passed — fix marked Resolved');
      render();
    } catch (err) { await refreshWorkspaceData(); render(); handleActionError(err); }
    return;
  }

  if (e.target.closest('[data-autofix-reject]')) {
    try {
      await api.issues.rejectFix(e.target.closest('[data-autofix-reject]').getAttribute('data-autofix-reject'));
      await refreshWorkspaceData();
      showToast('Proposed patch rejected');
      render();
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.closest('[data-autofix-rollback]')) {
    try {
      await api.issues.rollbackFix(e.target.closest('[data-autofix-rollback]').getAttribute('data-autofix-rollback'));
      await refreshWorkspaceData();
      showToast('Authorized change rolled back');
      render();
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.closest('[data-autofix-pr]')) {
    try {
      await api.issues.createGitHubPr(e.target.closest('[data-autofix-pr]').getAttribute('data-autofix-pr'));
      showToast('GitHub pull request created');
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.closest('#modal-sync-issue-btn')) {
    const btn = e.target.closest('#modal-sync-issue-btn');
    const id = btn.getAttribute('data-id');
    const provider = document.getElementById('modal-sync-provider')?.value;
    if (!id || !provider) return;
    btn.disabled = true;
    try {
      const res = await api.integrations.syncIssue(id, provider);
      await refreshWorkspaceData();
      const extLabel = res?.link?.externalId ? ` (${res.link.externalId})` : '';
      showToast(`Issue synced to ${provider}${extLabel}`);
      render();
    } catch (err) {
      await refreshWorkspaceData().catch(() => {});
      render();
      handleActionError(err);
    } finally {
      btn.disabled = false;
    }
    return;
  }

  if (e.target.closest('#modal-save-issue')) {
    const id = e.target.closest('#modal-save-issue').getAttribute('data-id');
    try {
      const status = document.getElementById('modal-status').value;
      await api.issues.update(id, {
        assignee: document.getElementById('modal-assignee').value,
        status,
        lifecycle: status === 'resolved' ? 'resolved' : 'investigating'
      });
      await refreshWorkspaceData();
      state.modal = null;
      showToast('Issue updated');
      render();
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.closest('#modal-delete-issue')) {
    try {
      await api.issues.remove(e.target.closest('#modal-delete-issue').getAttribute('data-id'));
      await refreshWorkspaceData();
      state.modal = null;
      showToast('Issue removed');
      render();
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.closest('[data-int-filter]')) {
    state.integrationCat = e.target.closest('[data-int-filter]').getAttribute('data-int-filter');
    render();
    return;
  }

  if (e.target.closest('[data-open-integ]')) {
    state.modal = { type: 'integration', providerId: e.target.closest('[data-open-integ]').getAttribute('data-open-integ') };
    render();
    return;
  }

  if (e.target.closest('[data-test-integ]')) {
    const pid = e.target.closest('[data-test-integ]').getAttribute('data-test-integ');
    try {
      const res = await api.integrations.test(pid);
      await refreshWorkspaceData();
      showToast(`Verified ${pid}: ${res.deliveryNote}`);
      render();
    } catch (err) { await refreshWorkspaceData(); render(); handleActionError(err); }
    return;
  }

  if (e.target.closest('[data-disconnect-integ]')) {
    const pid = e.target.closest('[data-disconnect-integ]').getAttribute('data-disconnect-integ');
    try {
      await api.integrations.disconnect(pid);
      await refreshWorkspaceData();
      showToast(`Disconnected ${pid}`);
      render();
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.closest('#export-csv-btn')) {
    const header = ['Website,URL,Trigger,Status,Pages,LatencyMs,HealthScore,Timestamp'];
    const rows = state.scans.map((sc) => `"${sc.siteName}","${sc.siteUrl}",${sc.trigger},${sc.status},${sc.pagesScanned},${sc.responseMs},${sc.healthScore},${sc.createdAt}`);
    downloadFile('website-monitoring-scans.csv', header.concat(rows).join('\n'), 'text/csv');
    return;
  }

  if (e.target.closest('#resend-verify-btn')) {
    const email = (document.getElementById('verify-email-input')?.value || state.verifyEmailAddress || '').trim();
    if (!email) { showToast('Enter your email address first', 'error'); return; }
    try {
      const res = await api.auth.resendVerification(email);
      state.verifyEmailAddress = email;
      if (res.devVerificationCode) state.verifyPreviewCode = res.devVerificationCode;
      showToast(res.message || 'Verification code refreshed');
      render();
    } catch (err) { showToast(err.message, 'error'); }
    return;
  }

  if (e.target.closest('#export-json-btn')) {
    downloadFile('detectbug-monitoring-report.json', JSON.stringify({ exportedAt: new Date().toISOString(), sites: state.sites, scans: state.scans, issues: state.issues }, null, 2), 'application/json');
  }
});

document.addEventListener('submit', async (e) => {
  if (e.target.id === 'hero-scan-form') {
    e.preventDefault();
    const raw = document.getElementById('hero-url-input')?.value || '';
    const normalized = normalizeUrl(raw);
    if (!normalized) { showToast('Enter a valid URL (e.g. https://yourwebsite.com)', 'error'); return; }
    state.heroDemo.url = normalized;
    state.heroDemo.error = '';

    // Quick Preview requires a real authenticated, email-verified DetectBug account
    if (!state.user || state.user.isDemo) {
      savePendingQpUrl(normalized);
      state.redirectAfterAuth = '/?quickPreview=run';
      showToast('Create or sign in to a free DetectBug account to run Quick Preview', 'info');
      navigate(`/signup?next=quick-preview&url=${encodeURIComponent(normalized)}`);
      return;
    }
    await runAuthenticatedQuickPreview(normalized);
    return;
  }

  if (e.target.id === 'auth-form') {
    e.preventDefault();
    const mode = e.target.getAttribute('data-mode');
    const banner = document.getElementById('auth-error-banner');
    banner.hidden = true;
    ['err-name', 'err-email', 'err-password', 'err-confirm'].forEach((id) => { const el = document.getElementById(id); if (el) el.textContent = ''; });

    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    let hasErr = false;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { document.getElementById('err-email').textContent = 'Enter a valid email address.'; hasErr = true; }

    if (mode === 'signup') {
      const name = document.getElementById('auth-name').value.trim();
      const confirm = document.getElementById('auth-confirm').value;
      if (!name) { document.getElementById('err-name').textContent = 'Full name is required.'; hasErr = true; }
      if (password.length < 8) { document.getElementById('err-password').textContent = 'Password must be at least 8 characters.'; hasErr = true; }
      if (password !== confirm) { document.getElementById('err-confirm').textContent = 'Passwords do not match.'; hasErr = true; }
      if (hasErr) return;
      try {
        const res = await api.auth.signup({ name, email, password, confirmPassword: confirm });
        if (res && res.requiresVerification) {
          state.verifyEmailAddress = res.email || email;
          state.verifyPreviewCode = res.devVerificationCode || '';
          showToast(res.message || 'Check your email for the 6-digit verification code', 'info');
          navigate('/verify-email');
        } else {
          await completeAuthRedirect(res.user || res, true, 'Email');
        }
      } catch (err) { banner.textContent = err.message; banner.hidden = false; }
    } else {
      if (!password) { document.getElementById('err-password').textContent = 'Password is required.'; hasErr = true; }
      if (hasErr) return;
      try {
        const user = await api.auth.login({ email, password });
        await completeAuthRedirect(user, false, 'Email');
      } catch (err) {
        if (err && err.code === 'EMAIL_UNVERIFIED') {
          state.verifyEmailAddress = err.email || email;
          const r = await api.auth.resendVerification(state.verifyEmailAddress).catch(() => null);
          state.verifyPreviewCode = r?.devVerificationCode || '';
          showToast('Complete email verification before logging in', 'info');
          navigate('/verify-email');
          return;
        }
        banner.textContent = err.message;
        banner.hidden = false;
      }
    }
    return;
  }

  if (e.target.id === 'verify-email-form') {
    e.preventDefault();
    const banner = document.getElementById('auth-error-banner');
    banner.hidden = true;
    const email = (document.getElementById('verify-email-input')?.value || state.verifyEmailAddress || '').trim();
    const code = (document.getElementById('verify-code-input')?.value || '').trim();
    if (!email || !code) {
      banner.textContent = 'Enter both your email and verification code.';
      banner.hidden = false;
      return;
    }
    try {
      const user = await api.auth.verifyEmail({ email, code });
      state.verifyPreviewCode = '';
      await completeAuthRedirect(user, true, 'Email Verification');
    } catch (err) {
      banner.textContent = err.message;
      banner.hidden = false;
    }
    return;
  }

  if (e.target.id === 'forgot-password-form') {
    e.preventDefault();
    const banner = document.getElementById('auth-error-banner');
    banner.hidden = true;
    const email = (document.getElementById('forgot-email-input')?.value || '').trim();
    try {
      const res = await api.auth.forgotPassword(email);
      state.resetEmail = email;
      state.resetPreviewCode = res.devResetToken || '';
      showToast(res.message || 'Password reset code issued', 'info');
      navigate('/reset-password');
    } catch (err) {
      banner.textContent = err.message;
      banner.hidden = false;
    }
    return;
  }

  if (e.target.id === 'reset-password-form') {
    e.preventDefault();
    const banner = document.getElementById('auth-error-banner');
    banner.hidden = true;
    const email = (document.getElementById('reset-email-input')?.value || '').trim();
    const token = (document.getElementById('reset-token-input')?.value || '').trim();
    const newPassword = document.getElementById('reset-password-input')?.value || '';
    const confirmPassword = document.getElementById('reset-confirm-input')?.value || '';
    try {
      const res = await api.auth.resetPassword({ email, token, newPassword, confirmPassword });
      state.resetPreviewCode = '';
      showToast(res.message || 'Password updated! Please log in.');
      navigate('/login');
    } catch (err) {
      banner.textContent = err.message;
      banner.hidden = false;
    }
    return;
  }

  if (e.target.id === 'add-site-form') {
    e.preventDefault();
    try {
      const site = await api.sites.create({
        url: document.getElementById('new-site-url').value,
        name: document.getElementById('new-site-name').value,
        mode: document.getElementById('new-site-mode').value,
        schedule: document.getElementById('new-site-schedule').value,
        autoSolve: document.getElementById('new-site-autosolve').checked
      });
      await refreshWorkspaceData();
      state.modal = null;
      showToast(`Added ${site.name}`);
      navigate('/sites');
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.id === 'integ-config-form') {
    e.preventDefault();
    const pid = e.target.getAttribute('data-provider');
    const cfg = {};
    const clearFields = [];
    e.target.querySelectorAll('input[name]').forEach((inp) => { cfg[inp.name] = inp.value; });
    e.target.querySelectorAll('input[data-clear-field]:checked').forEach((chk) => {
      clearFields.push(chk.getAttribute('data-clear-field'));
    });
    try {
      await api.integrations.save(pid, { config: cfg, clearFields, autoSync: document.getElementById('integ-autosync').checked });
      await refreshWorkspaceData();
      state.modal = null;
      showToast(`Configuration saved for ${pid}. Click "Test Connection" to verify.`);
      render();
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.id === 'profile-form') {
    e.preventDefault();
    try {
      state.user = await api.auth.updateProfile({ name: document.getElementById('prof-name').value });
      showToast('Profile saved');
      render();
    } catch (err) { handleActionError(err); }
    return;
  }

  if (e.target.id === 'backend-cfg-form') {
    e.preventDefault();
    saveBackendConfig({ mode: document.getElementById('cfg-mode').value, baseUrl: document.getElementById('cfg-url').value, override: true });
    await refreshWorkspaceData().catch(() => {});
    showToast('API adapter updated');
    render();
    return;
  }

  if (e.target.id === 'settings-license-form' || e.target.id === 'modal-license-form') {
    e.preventDefault();
    const inp = e.target.id === 'modal-license-form' ? document.getElementById('modal-ls-key') : document.getElementById('settings-ls-key');
    try {
      const res = await api.billing.activateLicense(inp?.value || '');
      state.user = res.user;
      await refreshWorkspaceData();
      state.modal = null;
      showToast(`License activated — ${res.user.plan}`);
      render();
    } catch (err) {
      const errEl = document.getElementById('checkout-error');
      if (e.target.id === 'modal-license-form' && errEl) { errEl.textContent = err.message; errEl.hidden = false; } else handleActionError(err);
    }
  }
});

async function consumeOAuthReturn() {
  const hash = window.location.hash || '';
  if (!hash.includes('auth_token=') && !hash.includes('access_token=') && !hash.includes('oauth_error=')) return false;
  const params = new URLSearchParams(hash.replace(/^#\/?/, ''));
  const oauthErr = params.get('oauth_error');
  const authToken = params.get('auth_token');
  const accessToken = params.get('access_token');
  let ctx = {};
  try { ctx = JSON.parse(sessionStorage.getItem('sitepulse_oauth_ctx_v1') || '{}'); sessionStorage.removeItem('sitepulse_oauth_ctx_v1'); } catch {}
  try {
    if (oauthErr) {
      history.replaceState(null, '', wmUrl('/login'));
      showToast(oauthErr, 'error');
      return false;
    }
    if (authToken) {
      const user = await api.auth.completeRemoteToken(authToken);
      const prov = params.get('oauth_provider') === 'github' ? 'GitHub' : 'Google';
      history.replaceState(null, '', wmUrl('/dashboard'));
      await completeAuthRedirect(user, params.get('oauth_new') === '1', prov);
      return true;
    }
    if (accessToken) {
      if (!ctx.googleNonce || ctx.googleNonce !== (params.get('state') || '')) throw new Error('Google sign-in state mismatch.');
      const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${accessToken}` } });
      const profile = await res.json();
      if (!res.ok || !profile.email) throw new Error('Could not read Google account email.');
      const authRes = await api.auth.oauthContinue({
        provider: 'google', mode: ctx.mode || 'login', verifiedOAuth: true,
        name: profile.name || profile.given_name || profile.email.split('@')[0], email: profile.email
      });
      history.replaceState(null, '', wmUrl('/dashboard'));
      await completeAuthRedirect(authRes.user, authRes.isNew, 'Google');
      return true;
    }
  } catch (err) {
    history.replaceState(null, '', wmUrl('/login'));
    showToast(err.message || 'OAuth login failed.', 'error');
  }
  return false;
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && (state.megaMenu || state.mobileMenuOpen || state.dashSidebarOpen || state.modal)) {
    state.megaMenu = null;
    state.mobileMenuOpen = false;
    state.dashSidebarOpen = false;
    state.modal = null;
    render();
  }
});

window.addEventListener('popstate', handleRoute);
window.addEventListener('hashchange', () => {
  const hash = window.location.hash || '';
  if (hash.startsWith('#/')) handleRoute();
});
(async () => {
  await autoDetectRemoteBackend();
  const handled = await consumeOAuthReturn();
  if (!handled) await handleRoute();
})();
