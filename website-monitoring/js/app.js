import { api, autoDetectRemoteBackend, getBackendConfig, saveBackendConfig, INTEGRATION_PROVIDERS, PLAN_RULES, PLAN_PRICING, canAccessTier } from './api.js';
import { icons } from './icons.js';
import { normalizeUrl, runLocalScanSimulation, getSuggestedAutoFix } from './scanner.js';

const appEl = document.getElementById('app');
const toastRoot = document.getElementById('toast-root');

const state = {
  route: '#/',
  redirectAfterAuth: null,
  pendingPlan: null,
  pendingScanUrl: null,
  user: api.auth.getSessionUser(),
  megaMenu: null, // 'product' | 'monitoring' | 'resources' | null
  mobileMenuOpen: false,
  mobileAccordion: 'product',
  dashSidebarOpen: false,
  annualBilling: false,
  heroDemo: {
    url: 'https://yourstore.com',
    scanning: false,
    progress: 0,
    stageLabel: '',
    result: null
  },
  sites: [],
  scans: [],
  issues: [],
  integrations: [],
  integrationLogs: [],
  invoices: [],
  integrationCat: 'all',
  siteSearch: '',
  issueFilter: { severity: 'all', status: 'all', siteId: 'all' },
  trendSiteId: 'all',
  selectedTrendIdx: null,
  modal: null // { type, ... }
};

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  toastRoot.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function formatTime(iso) {
  if (!iso) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

function formatNextRun(site) {
  if (!site.active) return 'Paused';
  if (site.mode !== 'automatic') return 'Manual only';
  if (!site.nextScanAt) return 'Due now';
  const diffMs = new Date(site.nextScanAt).getTime() - Date.now();
  if (diffMs <= 0) return 'Due now';
  const mins = Math.ceil(diffMs / 60000);
  if (mins < 60) return `In ${mins}m`;
  const hrs = Math.ceil(mins / 60);
  if (hrs <= 24) return `In ${hrs}h`;
  return `In ${Math.ceil(hrs / 24)}d`;
}

let autoCycleBusy = false;

function isDemoUser() {
  return Boolean(state.user && (state.user.isDemo || state.user.plan === 'Demo' || state.user.email === 'demo@sitepulse.io'));
}

function handleActionError(err) {
  const msg = String(err?.message || err || 'Action failed');
  if (msg.startsWith('DEMO_READ_ONLY:')) {
    state.modal = { type: 'demo-locked', message: msg.replace('DEMO_READ_ONLY:', '').trim() };
    render();
    return;
  }
  if (msg.startsWith('UPGRADE_REQUIRED:') || msg.startsWith('PLAN_LIMIT:')) {
    const clean = msg.replace(/^(UPGRADE_REQUIRED:|PLAN_LIMIT:)/, '').trim();
    state.modal = { type: 'upgrade', reason: clean };
    render();
    return;
  }
  showToast(msg, 'error');
}

async function runDueAutoCycleSilently() {
  if (!state.user || isDemoUser() || autoCycleBusy) return;
  autoCycleBusy = true;
  try {
    const res = await api.sites.runAutomaticCycle({ forceAll: false });
    if (res.scannedCount > 0) {
      await refreshWorkspaceData();
      showToast(`Auto-Daily Cycle: scanned ${res.scannedCount} site(s), auto-solved ${res.autoSolvedCount} issue(s)`);
      render();
    }
  } finally {
    autoCycleBusy = false;
  }
}

function navigate(hash) {
  state.megaMenu = null;
  state.mobileMenuOpen = false;
  state.dashSidebarOpen = false;
  state.dashSidebarOpen = false;
  if (window.location.hash !== hash) {
    window.location.hash = hash;
  } else {
    handleRoute();
  }
}

async function refreshWorkspaceData() {
  if (!state.user) return;
  const [sites, scans, issues, integRes, invoices] = await Promise.all([
    api.sites.list(),
    api.scans.list(),
    api.issues.list(),
    api.integrations.list(),
    api.billing.listInvoices()
  ]);
  state.sites = sites;
  state.scans = scans;
  state.issues = issues;
  state.integrations = integRes.connected || [];
  state.integrationLogs = integRes.logs || [];
  state.invoices = invoices || [];
  state.selectedTrendIdx = null;
}

function clearWorkspaceState() {
  state.user = null;
  state.sites = [];
  state.scans = [];
  state.issues = [];
  state.integrations = [];
  state.integrationLogs = [];
  state.invoices = [];
}

async function handleRoute() {
  const raw = window.location.hash || '#/';
  const [routePath, queryStr] = raw.split('?');
  const params = new URLSearchParams(queryStr || '');
  state.megaMenu = null;
  state.mobileMenuOpen = false;
  state.dashSidebarOpen = false;
  state.user = api.auth.getSessionUser();
  const requestedPlan = params.get('plan');
  if (routePath === '#/signup' && ['Pro', 'Agency'].includes(requestedPlan)) {
    state.pendingPlan = requestedPlan;
  }
  const protectedRoutes = ['#/dashboard', '#/sites', '#/issues', '#/scans', '#/integrations', '#/settings'];

  if (protectedRoutes.includes(routePath) && !state.user) {
    state.redirectAfterAuth = raw;
    state.route = '#/login';
    window.location.hash = '#/login';
    showToast('Log in or click Demo Account to configure Integrations & Monitoring', 'info');
    render();
    return;
  }

  if ((routePath === '#/login' || routePath === '#/signup') && state.user) {
    const dest = state.redirectAfterAuth || '#/dashboard';
    state.redirectAfterAuth = null;
    if (['Pro', 'Agency'].includes(requestedPlan) && !isDemoUser()) {
      const curLevel = (PLAN_RULES[state.user.plan] || PLAN_RULES.Starter).level;
      if ((PLAN_RULES[requestedPlan]?.level ?? 0) > curLevel) {
        state.modal = { type: 'checkout', plan: requestedPlan, cycle: state.annualBilling ? 'annual' : 'monthly' };
      }
    }
    window.location.hash = dest;
    return;
  }

  state.route = routePath;
  if (protectedRoutes.includes(routePath) && state.user) {
    await refreshWorkspaceData();
    runDueAutoCycleSilently();
    const prov = params.get('provider');
    if (routePath === '#/integrations' && prov && INTEGRATION_PROVIDERS.some((p) => p.id === prov)) {
      const targetProv = INTEGRATION_PROVIDERS.find((p) => p.id === prov);
      if (isDemoUser()) {
        state.modal = { type: 'demo-locked', message: 'Demo dashboard is preview-only. Create a free account to connect integrations.' };
      } else if (!canAccessTier(state.user.plan, targetProv.tier)) {
        state.modal = { type: 'upgrade', reason: `${targetProv.name} requires the ${targetProv.tierLabel} Plan. Free accounts include Slack & Custom Webhook.` };
      } else {
        state.modal = { type: 'integration', providerId: prov };
      }
    }
  }
  render();
}

/* ---------- Shared Marketing Header (Matches Main Website & Works Standalone on Custom Domain) ---------- */
const IS_LOCAL_4173 = ['127.0.0.1', 'localhost'].includes(window.location.hostname) && window.location.port === '4173';
const CONFIGURED_SITE_BASE = String(window.MONITORING_CONFIG?.mainSiteBase || '').trim().replace(/\/+$/, '');
const MAIN_SITE_BASE = CONFIGURED_SITE_BASE || (IS_LOCAL_4173 ? 'http://127.0.0.1:4174/docs' : (window.location.pathname.includes('/website-monitoring/') ? '..' : ''));
const HOME_PAGE = MAIN_SITE_BASE ? `${MAIN_SITE_BASE}/products.html` : '#/';
const TOUR_PAGE = MAIN_SITE_BASE ? `${MAIN_SITE_BASE}/products.html#tour` : '#autofix-showcase';
const BLOG_PAGE = MAIN_SITE_BASE ? `${MAIN_SITE_BASE}/blog.html` : '#/login';
const PINSNAP_PAGE = IS_LOCAL_4173 ? `${MAIN_SITE_BASE}/pinsnap.html` : (MAIN_SITE_BASE ? `${MAIN_SITE_BASE}/index.html` : 'https://hpdeveloper786.github.io/PinSnap/');
const AUDITSNAP_PAGE = IS_LOCAL_4173 ? `${MAIN_SITE_BASE}/index.html` : (MAIN_SITE_BASE ? `${MAIN_SITE_BASE}/auditsnap.html` : 'https://hpdeveloper786.github.io/PinSnap/auditsnap.html');

function renderMegaPanelMarkup() {
  const monHref = '#/dashboard';
  return `
    <div class="mega-col-products">
      <div class="mega-label">Products</div>
      <div class="mega-product-list">
        <a class="mega-product-card" href="${PINSNAP_PAGE}">
          <span class="mega-icon pinsnap" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></svg></span>
          <div>
            <span class="mega-product-title">PinSnap</span>
            <span class="mega-product-desc">Visual bug &amp; client feedback right where you see it, with console &amp; XHR logs.</span>
          </div>
        </a>
        <a class="mega-product-card" href="${AUDITSNAP_PAGE}">
          <span class="mega-icon auditsnap" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg></span>
          <div>
            <span class="mega-product-title">AuditSnap</span>
            <span class="mega-product-desc">1-click 18-point SEO, speed &amp; accessibility audits plus white-label cold pitches.</span>
          </div>
        </a>
        <a class="mega-product-card is-current" href="${monHref}" aria-current="page">
          <span class="mega-icon monitoring" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M3 3v18h18" /><path d="m19 9-5 5-4-4-3 3" /></svg></span>
          <div>
            <span class="mega-product-title">Website Monitoring <span class="mega-badge-new">New</span></span>
            <span class="mega-product-desc">Automated checks that keep running after launch — accessibility, links &amp; content.</span>
          </div>
        </a>
      </div>
    </div>
    <div class="mega-col-integrations">
      <div class="mega-label">Integrations (Free &amp; Premium)</div>
      <div class="mega-int-list">
        <a class="mega-int-item" href="#/integrations?provider=slack"><span class="mega-int-badge" aria-hidden="true">S</span><span>Slack <span class="mega-int-sub">Free · Instant channel alerts</span></span></a>
        <a class="mega-int-item" href="#/integrations?provider=linear"><span class="mega-int-badge" aria-hidden="true">L</span><span>Linear <span class="mega-int-sub">Pro · Markdown bug issues</span></span></a>
        <a class="mega-int-item" href="#/integrations?provider=jira"><span class="mega-int-badge" aria-hidden="true">J</span><span>Jira <span class="mega-int-sub">Agency · 2-way ticket sync</span></span></a>
      </div>
      <div class="mega-int-icons">
        <a class="mega-mini-chip" href="#/integrations?provider=webhook">Webhook (Free)</a>
        <a class="mega-mini-chip" href="#/integrations?provider=github">GitHub (Pro)</a>
        <a class="mega-mini-chip" href="#/integrations?provider=notion">Notion (Pro)</a>
        <a class="mega-mini-chip" href="#/integrations?provider=clickup">ClickUp (Agency)</a>
        <a class="mega-mini-chip" href="#/integrations?provider=asana">Asana (Agency)</a>
      </div>
      <a class="mega-view-all" href="#/integrations">Manage Free &amp; Premium integrations &rarr;</a>
    </div>
  `;
}

function renderHeader() {
  const isProd = state.megaMenu === 'product';

  return `
    <header class="site-header">
      <div class="container nav-bar">
        <div class="nav-left">
          <a href="${HOME_PAGE}" class="brand-logo" aria-label="PinSnap & AuditSnap Home">
            <span class="brand-mark" aria-hidden="true">HP</span>
            <span>PinSnap &amp; AuditSnap</span>
          </a>

          <nav class="nav-links" aria-label="Primary navigation">
            <a href="${HOME_PAGE}" class="nav-link">Home</a>
            <div class="nav-dropdown ${isProd ? 'is-open' : ''}">
              <button type="button" class="nav-trigger is-current" data-mega="product" aria-expanded="${isProd}" aria-controls="sitepulse-mega-panel">
                <span>Product</span>
                ${icons.chevron}
              </button>
              <div class="mega-panel" id="sitepulse-mega-panel" role="region" aria-label="Products and integrations">
                ${renderMegaPanelMarkup()}
              </div>
            </div>
            <a href="${BLOG_PAGE}" class="nav-link">Blog</a>
            <a href="${TOUR_PAGE}" class="nav-link">Tour</a>
            <a href="#pricing-section" class="nav-link" data-scroll="pricing-section">Pricing</a>
          </nav>
        </div>

        <div class="nav-right">
          ${
            state.user
              ? `
                <button type="button" id="header-logout-btn" class="btn btn-secondary btn-sm nav-login-desktop">Log out</button>
                <a href="#/dashboard" class="site-nav-cta nav-cta-desktop">Open Dashboard</a>
              `
              : `
                <a href="#/login" class="nav-link nav-login-desktop">Log in</a>
                <a href="#/signup" class="site-nav-cta nav-cta-desktop">Start Free</a>
              `
          }
          <button type="button" class="mobile-menu-btn" id="mobile-menu-toggle" aria-label="${state.mobileMenuOpen ? 'Close menu' : 'Open menu'}" aria-expanded="${state.mobileMenuOpen}">
            ${state.mobileMenuOpen ? icons.close : icons.menu}
          </button>
        </div>
      </div>

      <div class="mobile-drawer ${state.mobileMenuOpen ? 'open' : ''}">
        <div class="mobile-drawer-item">
          <a href="${HOME_PAGE}" class="mobile-nav-link">Home</a>
        </div>
        <div class="mobile-drawer-item">
          <button type="button" class="mobile-acc-btn" data-macc="product" aria-expanded="${state.mobileAccordion === 'product'}">
            <span>Product</span>
            ${icons.chevron}
          </button>
          ${
            state.mobileAccordion === 'product'
              ? `<div class="mobile-sub-panel">${renderMegaPanelMarkup()}</div>`
              : ''
          }
        </div>
        <div class="mobile-drawer-item">
          <a href="${BLOG_PAGE}" class="mobile-nav-link">Blog</a>
        </div>
        <div class="mobile-drawer-item">
          <a href="${TOUR_PAGE}" class="mobile-nav-link">Tour</a>
        </div>
        <div class="mobile-drawer-item">
          <a href="#pricing-section" class="mobile-nav-link" data-scroll="pricing-section">Pricing</a>
        </div>
        <div class="mobile-drawer-item" style="display:flex;flex-direction:column;gap:8px;padding-top:12px;border-top:1px solid var(--border);margin-top:8px;">
          ${
            state.user
              ? `
                <a href="#/dashboard" class="site-nav-cta" style="width:100%;">Open Dashboard</a>
                <button type="button" id="mobile-header-logout-btn" class="btn btn-secondary" style="width:100%;">Log out</button>
              `
              : `
                <a href="#/login" class="btn btn-secondary" style="width:100%;">Log in</a>
                <a href="#/signup" class="site-nav-cta" style="width:100%;">Start Free</a>
              `
          }
        </div>
      </div>
    </header>
  `;
}

/* ---------- Landing Page ---------- */
function renderLanding() {
  const demo = state.heroDemo;
  const previewIssues = demo.result
    ? demo.result.issues.slice(0, 3)
    : [
        { severity: 'critical', title: 'Low contrast text', assignee: 'Design', selector: 'header .cta-link' },
        { severity: 'critical', title: 'Broken link (404)', assignee: 'Dev', selector: 'footer a.legacy' },
        { severity: 'warning', title: 'Missing alt text', assignee: 'Content', selector: '.hero img.card' }
      ];

  const monthly = !state.annualBilling;

  return `
    ${renderHeader()}

    <main>
      <section class="hero-section" id="hero-scanner">
        <div class="container hero-grid">
          <div>
            <div class="pill-eyebrow">
              <span class="pulse-dot"></span>
              <span>Website Monitoring · 24/7 Autopilot</span>
            </div>
            <h1 class="hero-title">Website issues, <span class="hero-highlight">found &amp; solved</span> automatically</h1>
            <p class="hero-sub">
              SitePulse crawls your live websites on a schedule, detects broken links, WCAG contrast failures, SSL expiry, and SEO bugs, and prepares instant code patches before visitors notice.
            </p>

            <form id="hero-scan-form" class="hero-scan-form" novalidate>
              <div class="hero-url-wrap">
                ${icons.globe}
                <label for="hero-url-input" class="sr-only">Website URL to scan</label>
                <input id="hero-url-input" class="hero-scan-input" type="url" placeholder="https://yourwebsite.com" value="${esc(demo.url)}" required />
              </div>
              <button type="submit" class="btn btn-primary" ${demo.scanning ? 'disabled' : ''}>
                ${demo.scanning ? 'Scanning...' : 'Scan Website →'}
              </button>
            </form>

            ${
              demo.scanning
                ? `
                <div style="margin-bottom:14px;">
                  <div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--muted);margin-bottom:6px;">
                    <span>${esc(demo.stageLabel)}</span>
                    <strong>${demo.progress}%</strong>
                  </div>
                  <div class="progress-track"><div class="progress-bar" style="width:${demo.progress}%"></div></div>
                </div>
              `
                : ''
            }

            <div class="hero-note">
              ${
                !state.user
                  ? `<span>🔒 Log in or start free first to scan</span>
                     <span>✓ Free Starter Plan included</span>
                     <a href="#/signup" style="font-weight:700;color:var(--ink);text-decoration:underline;">Start Free Account →</a>`
                  : isDemoUser()
                    ? `<span>Preview Mode active</span>
                       <a href="#/signup" id="hero-demo-signup-link" style="font-weight:700;color:var(--ink);text-decoration:underline;">Create Free Starter Account to scan →</a>`
                    : `<span>✓ Signed in (${esc(state.user.plan)} Plan)</span>
                       <a href="#/dashboard" style="font-weight:700;color:var(--ink);text-decoration:underline;">Open Dashboard →</a>`
              }
            </div>

            <div class="hero-metrics-strip">
              <div class="hero-metric-item"><strong>&lt; 250ms</strong><span>Avg check latency</span></div>
              <div class="hero-metric-item"><strong>WCAG 2.2</strong><span>Accessibility rules</span></div>
              <div class="hero-metric-item"><strong>Auto-Solve</strong><span>Ready code diffs</span></div>
              <div class="hero-metric-item"><strong>9 Apps</strong><span>Native integrations</span></div>
            </div>
          </div>

          <div class="browser-mockup" aria-label="Interactive monitor preview">
            <div class="browser-chrome">
              <div class="traffic-dots">
                <span style="background:#ef4444"></span>
                <span style="background:#f59e0b"></span>
                <span style="background:#22c55e"></span>
              </div>
              <div class="browser-url-bar">${esc(demo.result ? demo.result.scan.siteUrl : demo.url || 'yourstore.com')}</div>
              <span style="font-size:11px;font-weight:700;color:#4ceb67;">HTTPS 200</span>
            </div>

            <div class="mockup-body">
              <div class="mockup-status-row">
                <div>
                  <div style="font-size:11.5px;color:var(--muted);font-weight:700;letter-spacing:0.04em;">AUTOMATED HEALTH REPORT</div>
                  <div style="font-size:15px;font-weight:700;margin-top:2px;">
                    ${demo.result ? `${demo.result.scan.pagesScanned} pages · ${demo.result.scan.responseMs} ms` : '18 pages scanned · 214 ms'}
                  </div>
                </div>
                <span class="score-pill">Health ${demo.result ? demo.result.scan.healthScore : 85}%</span>
              </div>
              <div class="mockup-health-bar" aria-hidden="true">
                <div class="mockup-health-fill" style="width:${demo.result ? demo.result.scan.healthScore : 85}%;"></div>
              </div>

              ${previewIssues
                .map(
                  (iss) => `
                <div class="issue-preview-card">
                  <div class="issue-preview-left">
                    <span class="severity-dot sev-${esc(iss.severity)}"></span>
                    <div style="min-width:0;">
                      <div style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(iss.title)}</div>
                      <div style="font-family:var(--font-mono);font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(iss.selector)}</div>
                    </div>
                  </div>
                  <span class="tag-badge tag-neutral">${esc(iss.assignee)}</span>
                </div>
              `
                )
                .join('')}

              <div style="display:flex;justify-content:space-between;align-items:center;padding-top:6px;gap:10px;flex-wrap:wrap;">
                <span style="font-size:12px;color:var(--muted);">${state.user && !isDemoUser() ? 'Live workspace synced &amp; auto-solving' : 'Save scans &amp; enable daily autopilot'}</span>
                <a href="${state.user && !isDemoUser() ? '#/dashboard' : '#/signup'}" class="btn btn-secondary btn-sm">${state.user && !isDemoUser() ? 'Open Dashboard →' : 'Save to Dashboard'}</a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="trust-strip" aria-label="Supported integrations">
        <div class="container trust-strip-inner">
          <span class="trust-strip-label">Sync Alerts &amp; Issues With</span>
          <div class="trust-chips">
            <a href="#/integrations?provider=slack" class="trust-chip"><span class="trust-chip-dot free"></span>Slack · Free</a>
            <a href="#/integrations?provider=webhook" class="trust-chip"><span class="trust-chip-dot free"></span>Webhook · Free</a>
            <a href="#/integrations?provider=github" class="trust-chip"><span class="trust-chip-dot pro"></span>GitHub · Pro</a>
            <a href="#/integrations?provider=linear" class="trust-chip"><span class="trust-chip-dot pro"></span>Linear · Pro</a>
            <a href="#/integrations?provider=notion" class="trust-chip"><span class="trust-chip-dot pro"></span>Notion · Pro</a>
            <a href="#/integrations?provider=jira" class="trust-chip"><span class="trust-chip-dot agency"></span>Jira · Agency</a>
            <a href="#/integrations?provider=clickup" class="trust-chip"><span class="trust-chip-dot agency"></span>ClickUp · Agency</a>
            <a href="#/integrations?provider=asana" class="trust-chip"><span class="trust-chip-dot agency"></span>Asana · Agency</a>
          </div>
        </div>
      </section>

      <section class="section" id="features-section">
        <div class="container">
          <div class="section-head">
            <span class="section-eyebrow">Continuous Protection</span>
            <h2 class="section-title">Your site launched clean. Keep it that way.</h2>
            <p class="section-desc">Content updates, new plugins, and code deploys silently break links and accessibility. SitePulse catches and patches them automatically.</p>
          </div>

          <div class="cards-grid">
            <article class="feature-card">
              <div class="feature-card-top">
                <span class="feat-icon emerald">${icons.link}</span>
                <span class="tag-badge tag-success">Auto-Fix</span>
              </div>
              <h3>Broken Link &amp; 404 Detection</h3>
              <p>Crawls internal navigation, buttons, and outbound references to catch 404s and redirect chains before users do.</p>
            </article>
            <article class="feature-card">
              <div class="feature-card-top">
                <span class="feat-icon indigo">${icons.eye}</span>
                <span class="tag-badge tag-info">WCAG 2.2</span>
              </div>
              <h3>WCAG Accessibility Checks</h3>
              <p>Flags low text contrast, missing image alt attributes, skipped headings, and unlabeled interactive controls.</p>
            </article>
            <article class="feature-card">
              <div class="feature-card-top">
                <span class="feat-icon amber">${icons.chart}</span>
                <span class="tag-badge tag-warning">SEO &amp; Meta</span>
              </div>
              <h3>Content &amp; SEO Quality</h3>
              <p>Verifies title tags, duplicate meta descriptions, canonical links, and missing OpenGraph metadata across routes.</p>
            </article>
            <article class="feature-card">
              <div class="feature-card-top">
                <span class="feat-icon sky">${icons.shield}</span>
                <span class="tag-badge tag-info">TLS &amp; Speed</span>
              </div>
              <h3>Uptime, SSL &amp; Speed</h3>
              <p>Tracks HTTP status codes, TLS validity, and response latency with real trend telemetry and CSV/JSON exports.</p>
            </article>
            <article class="feature-card">
              <div class="feature-card-top">
                <span class="feat-icon rose">${icons.alert}</span>
                <span class="tag-badge tag-neutral">Workflow</span>
              </div>
              <h3>Team Issue Triage</h3>
              <p>Assign issues directly to Design, Dev, or Content, track status from Open to Resolved, and sync with Jira or Linear.</p>
            </article>
            <article class="feature-card">
              <div class="feature-card-top">
                <span class="feat-icon slate">${icons.server}</span>
                <span class="tag-badge tag-neutral">REST API</span>
              </div>
              <h3>Backend-Ready API Layer</h3>
              <p>Works standalone today and switches cleanly to your own Node, Python, or Go backend via one settings toggle.</p>
            </article>
          </div>
        </div>
      </section>

      <section class="section section-dark" id="how-it-works">
        <div class="container">
          <div class="section-head">
            <span class="section-eyebrow">3-Step Autopilot</span>
            <h2 class="section-title">How automated monitoring works</h2>
            <p class="section-desc">Set up continuous monitoring in under a minute with zero code changes on your target site.</p>
          </div>
          <div class="steps-grid">
            <div class="step-card">
              <div class="step-num">01</div>
              <h3 style="margin:0 0 8px;">Add URLs &amp; Schedule</h3>
              <p style="margin:0;font-size:14px;">Sign up free, add your domains, and run Manual checks or Daily, Hourly, and 15-min autopilot schedules.</p>
            </div>
            <div class="step-card">
              <div class="step-num">02</div>
              <h3 style="margin:0 0 8px;">Automated Checks Analyze</h3>
              <p style="margin:0;font-size:14px;">Every scan validates HTTP health, broken links, WCAG contrast rules, and latency into live health trends.</p>
            </div>
            <div class="step-card">
              <div class="step-num">03</div>
              <h3 style="margin:0 0 8px;">Auto-Solve &amp; Sync</h3>
              <p style="margin:0;font-size:14px;">Generate clean selector-level code diffs automatically and route tickets straight to Slack, GitHub, or Jira.</p>
            </div>
          </div>

          <div class="autofix-showcase">
            <div>
              <span class="tag-badge" style="background:rgba(76,235,103,0.16);color:#4ceb67;border-color:rgba(76,235,103,0.4);margin-bottom:10px;">Live Auto-Solve Output</span>
              <h3 style="margin:0 0 8px;font-size:20px;color:#ffffff;">Exact CSS selectors &amp; ready-to-apply diffs</h3>
              <p style="margin:0;font-size:14px;color:#cbd5e1;">No vague scores — SitePulse pinpoints the exact DOM selector and outputs the patch to resolve accessibility and link bugs fast.</p>
            </div>
            <div class="code-block" style="border:1px solid rgba(255,255,255,0.14);">- color: #64748b; /* Fail: 2.9:1 contrast */
+ color: #0f172a; /* Auto-Solved: WCAG AA 11.4:1 */

- &lt;a href="/pricing-legacy"&gt;Pricing&lt;/a&gt;
+ &lt;a href="/pricing"&gt;Pricing&lt;/a&gt;</div>
          </div>
        </div>
      </section>

      <section class="section" id="pricing-section">
        <div class="container">
          <div class="section-head">
            <h2 class="section-title">Simple, transparent monitoring plans</h2>
            <p class="section-desc">Start free in your workspace today, upgrade only when your team scales.</p>
            <div class="billing-toggle" role="group" aria-label="Billing interval">
              <button type="button" class="billing-btn ${monthly ? 'active' : ''}" data-billing="monthly">Monthly</button>
              <button type="button" class="billing-btn ${!monthly ? 'active' : ''}" data-billing="annual">Annual (Save 20%)</button>
            </div>
          </div>

          <div class="cards-grid">
            <div class="price-card">
              <div>
                <div style="font-weight:700;font-size:16px;">Starter (Free)</div>
                <p style="margin:4px 0 0;font-size:13.5px;color:var(--muted);">For personal sites &amp; normal alerts</p>
              </div>
              <div class="price-amount">$0<span style="font-size:14px;font-weight:500;color:var(--muted);"> / month</span></div>
              <ul class="price-list">
                <li>${icons.check} Up to 3 monitored websites</li>
                <li>${icons.check} Manual &amp; Daily scheduled checks</li>
                <li>${icons.check} Normal Integrations: Slack &amp; Webhook</li>
                <li>${icons.check} JSON &amp; CSV report export</li>
              </ul>
              <a href="#/signup" class="btn btn-secondary" style="margin-top:auto;">Create Free Account</a>
            </div>

            <div class="price-card featured">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <div style="font-weight:700;font-size:16px;">Pro Plan</div>
                <span class="tag-badge tag-success">Most Popular</span>
              </div>
              <p style="margin:-10px 0 0;font-size:13.5px;color:var(--muted);">For growing SaaS &amp; product teams</p>
              <div class="price-amount">$${monthly ? '29' : '23'}<span style="font-size:14px;font-weight:500;color:var(--muted);"> / month</span></div>
              <ul class="price-list">
                <li>${icons.check} Up to 25 monitored websites</li>
                <li>${icons.check} Hourly &amp; 15-min Auto-Scan + Auto-Solve</li>
                <li>${icons.check} Pro Integrations: GitHub, Linear, Notion, Trello</li>
                <li>${icons.check} Team issue assignment &amp; triage</li>
              </ul>
              <button type="button" class="btn btn-primary" data-landing-plan="Pro" style="margin-top:auto;">Pay &amp; Start Pro →</button>
            </div>

            <div class="price-card">
              <div>
                <div style="font-weight:700;font-size:16px;">Agency Plan</div>
                <p style="margin:4px 0 0;font-size:13.5px;color:var(--muted);">For agencies managing client fleets</p>
              </div>
              <div class="price-amount">$${monthly ? '79' : '63'}<span style="font-size:14px;font-weight:500;color:var(--muted);"> / month</span></div>
              <ul class="price-list">
                <li>${icons.check} Unlimited client websites</li>
                <li>${icons.check} Agency Integrations: Jira, ClickUp, Asana + All Pro</li>
                <li>${icons.check} Custom backend REST API &amp; webhooks</li>
                <li>${icons.check} White-label scheduled reports</li>
              </ul>
              <button type="button" class="btn btn-secondary" data-landing-plan="Agency" style="margin-top:auto;">Pay &amp; Start Agency →</button>
            </div>
          </div>
        </div>
      </section>
    </main>

    <footer class="site-footer">
      <div class="container footer-grid">
        <div class="brand-logo" style="font-size:16px;">
          <span class="brand-mark" style="width:28px;height:28px;font-size:11px;" aria-hidden="true">HP</span>
          <span>PinSnap &amp; AuditSnap</span>
        </div>
        <div class="footer-links">
          <a href="${HOME_PAGE}">Home</a>
          <a href="${PINSNAP_PAGE}">PinSnap</a>
          <a href="${AUDITSNAP_PAGE}">AuditSnap</a>
          <a href="#/">Monitoring</a>
          <a href="${BLOG_PAGE}">Blog</a>
          <a href="#pricing-section" data-scroll="pricing-section">Pricing</a>
          <a href="#/login">Log in</a>
          <a href="#/signup">Sign up</a>
        </div>
        <div>${getBackendConfig().mode === 'remote' ? 'Connected to PHP Live Backend' : 'Standalone Mode'}</div>
      </div>
    </footer>
  `;
}

/* ---------- Auth Views (Log In & Sign Up) ---------- */
function renderAuth(isSignup) {
  return `
    ${renderHeader()}
    <main class="auth-shell">
      <section class="auth-panel">
        <div class="auth-card">
          <div class="auth-tabs" role="tablist" aria-label="Authentication mode">
            <a href="#/login" class="auth-tab ${!isSignup ? 'active' : ''}" role="tab" aria-selected="${!isSignup}">Log In</a>
            <a href="#/signup" class="auth-tab ${isSignup ? 'active' : ''}" role="tab" aria-selected="${isSignup}">Sign Up Free</a>
          </div>

          <div>
            <h1 style="margin:0 0 6px;font-size:25px;font-weight:800;letter-spacing:-0.025em;">
              ${isSignup ? 'Create your SitePulse workspace' : 'Welcome back'}
            </h1>
            <p style="margin:0;color:var(--muted);font-size:14px;">
              ${isSignup ? 'Start on the Starter (Free) plan in seconds. Upgrade only when ready.' : 'Log in to view live monitored websites, health trends, and open issues.'}
            </p>
          </div>

          <div id="auth-error-banner" class="form-banner-error" hidden></div>
          ${
            state.pendingScanUrl
              ? `<div id="auth-scan-banner" style="padding:10px 12px;border-radius:10px;background:var(--accent-soft);border:1px solid #bbf7d0;font-size:13px;color:var(--ink);">
                  <strong>Log in or start with Starter (Free) first</strong> to scan <span style="font-family:var(--font-mono);font-size:12px;">${esc(state.pendingScanUrl)}</span>.
                </div>`
              : ''
          }
          ${
            isSignup && state.pendingPlan
              ? `<div style="padding:10px 12px;border-radius:10px;background:var(--accent-soft);border:1px solid #bbf7d0;font-size:13px;color:var(--ink);">
                  <strong>Selected: ${esc(state.pendingPlan)} Plan</strong> — Create your Starter (Free) account below, then complete payment checkout to unlock ${esc(state.pendingPlan)}.
                </div>`
              : ''
          }

          <div class="oauth-row" role="group" aria-label="Single sign-on options">
            <button type="button" class="oauth-btn" id="oauth-google-btn" data-oauth-provider="google">
              ${icons.google}
              <span>${isSignup ? 'Sign up with Google' : 'Continue with Google'}</span>
            </button>
            <button type="button" class="oauth-btn github" id="oauth-github-btn" data-oauth-provider="github">
              ${icons.github}
              <span>${isSignup ? 'Sign up with GitHub' : 'Continue with GitHub'}</span>
            </button>
          </div>

          <div class="auth-divider"><span>${isSignup ? 'or sign up with email' : 'or log in with email'}</span></div>

          <form id="auth-form" data-mode="${isSignup ? 'signup' : 'login'}" novalidate style="display:flex;flex-direction:column;gap:15px;">
            ${
              isSignup
                ? `
              <div class="form-group">
                <label class="form-label" for="auth-name">Full Name</label>
                <input id="auth-name" name="name" type="text" class="form-input" placeholder="e.g. Alex Morgan" autocomplete="name" required />
                <span class="field-error" id="err-name"></span>
              </div>
            `
                : ''
            }

            <div class="form-group">
              <label class="form-label" for="auth-email">Work Email</label>
              <input id="auth-email" name="email" type="email" class="form-input" placeholder="you@company.com" autocomplete="email" required />
              <span class="field-error" id="err-email"></span>
            </div>

            <div class="form-group">
              <label class="form-label" for="auth-password">Password</label>
              <div class="input-wrap">
                <input id="auth-password" name="password" type="password" class="form-input" placeholder="${isSignup ? 'At least 8 characters' : 'Enter your password'}" autocomplete="${isSignup ? 'new-password' : 'current-password'}" style="padding-right:64px;" required />
                <button type="button" class="input-action-btn" data-toggle-pw="auth-password">Show</button>
              </div>
              ${
                isSignup
                  ? `<div class="strength-bar"><div id="pw-strength-fill" class="strength-fill" style="width:0%;"></div></div>
                     <span id="pw-strength-label" style="font-size:12px;color:var(--muted);">Use 8+ chars with letters &amp; numbers</span>`
                  : ''
              }
              <span class="field-error" id="err-password"></span>
            </div>

            ${
              isSignup
                ? `
              <div class="form-group">
                <label class="form-label" for="auth-confirm">Confirm Password</label>
                <input id="auth-confirm" name="confirm" type="password" class="form-input" placeholder="Re-enter your password" autocomplete="new-password" required />
                <span class="field-error" id="err-confirm"></span>
              </div>
            `
                : ''
            }

            <button type="submit" class="btn btn-primary" style="width:100%;margin-top:4px;">
              ${isSignup ? 'Create Free Account →' : 'Log In to Dashboard →'}
            </button>
          </form>

          <div style="display:flex;align-items:center;gap:10px;color:var(--muted);font-size:12.5px;">
            <span style="flex:1;height:1px;background:var(--border);"></span>
            <span>or explore immediately</span>
            <span style="flex:1;height:1px;background:var(--border);"></span>
          </div>

          <button type="button" id="demo-login-btn" class="btn btn-secondary" style="width:100%;">
            Try Instant Demo Account (demo@sitepulse.io)
          </button>

          <p style="margin:0;text-align:center;font-size:14px;color:var(--muted);">
            ${
              isSignup
                ? `Already have an account? <a href="#/login" style="font-weight:700;color:var(--ink);text-decoration:underline;">Log in</a>`
                : `Don't have an account? <a href="#/signup" style="font-weight:700;color:var(--ink);text-decoration:underline;">Sign up free</a>`
            }
          </p>
        </div>
      </section>

      <aside class="auth-aside">
        <div>
          <span class="tag-badge" style="background:rgba(76,235,103,0.16);color:#4ceb67;border-color:rgba(76,235,103,0.4);">Automated Monitoring · 24/7</span>
          <h2 style="margin:14px 0 10px;font-size:30px;line-height:1.18;font-weight:800;letter-spacing:-0.025em;">Catch website regressions before your customers do.</h2>
          <p style="margin:0;color:#cbd5e1;font-size:15px;max-width:44ch;">Track uptime, broken links, WCAG contrast issues, and SEO tags in one workspace — built cleanly to connect with your backend API anytime.</p>
        </div>

        <div class="auth-aside-card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <span style="font-size:12px;color:#94a3b8;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;">Live Monitor Sample</span>
            <span style="font-size:12px;font-weight:700;color:#4ceb67;">● 99.98% Uptime</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:10px;font-size:13.5px;">
            <div style="display:flex;justify-content:space-between;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.08);"><span>yourstore.com</span><span style="color:#4ceb67;font-weight:600;">200 OK · 198 ms</span></div>
            <div style="display:flex;justify-content:space-between;padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.08);"><span>blog.yourstore.com</span><span style="color:#fbbf24;font-weight:600;">1 warning · Auto-Solve</span></div>
            <div style="display:flex;justify-content:space-between;"><span>pay.yourstore.com</span><span style="color:#4ceb67;font-weight:600;">TLS 1.3 Valid</span></div>
          </div>
        </div>
      </aside>
    </main>
  `;
}

/* ---------- Authenticated Dashboard Shell ---------- */
function renderDashboardShell(pageTitle, bodyHtml) {
  const openIssues = state.issues.filter((i) => i.status !== 'resolved').length;
  const navItems = [
    { hash: '#/dashboard', label: 'Overview', icon: icons.chart },
    { hash: '#/sites', label: 'Websites', icon: icons.globe, count: state.sites.length },
    { hash: '#/issues', label: 'Issues', icon: icons.alert, count: openIssues },
    { hash: '#/scans', label: 'Scan History', icon: icons.clock, count: state.scans.length },
    { hash: '#/integrations', label: 'Integrations', icon: icons.link, count: state.integrations.length },
    { hash: '#/settings', label: 'Backend & Settings', icon: icons.settings }
  ];
  const cfg = getBackendConfig();

  return `
    <div class="dash-shell">
      ${state.dashSidebarOpen ? `<div class="dash-sidebar-backdrop" id="dash-sidebar-backdrop"></div>` : ''}
      <aside class="dash-sidebar ${state.dashSidebarOpen ? 'mobile-open' : ''}">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;padding:4px 6px;">
            <a href="#/" id="dash-home-exit" class="brand-logo" style="font-size:16.5px;">
              <span class="brand-mark" style="width:30px;height:30px;font-size:12px;" aria-hidden="true">HP</span>
              <span>PinSnap &amp; AuditSnap</span>
            </a>
            <button type="button" class="btn btn-ghost btn-sm dash-mobile-bar" id="close-dash-sidebar" aria-label="Close sidebar">${icons.close}</button>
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

        <div style="border-top:1px solid var(--border);padding-top:14px;display:flex;flex-direction:column;gap:10px;">
          <div style="padding:8px 10px;border-radius:10px;background:var(--bg);border:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <div>
              <div style="font-size:11px;font-weight:700;color:var(--muted);text-transform:uppercase;">Current Plan</div>
              <div style="font-size:13px;font-weight:800;margin-top:1px;">${esc((PLAN_RULES[state.user.plan] || PLAN_RULES.Starter).label)}</div>
            </div>
            ${!isDemoUser() && state.user.plan !== 'Agency' ? `<button type="button" id="open-upgrade-btn" class="btn btn-primary btn-sm" style="min-height:30px;padding:4px 9px;font-size:12px;">Upgrade</button>` : ''}
          </div>

          <div style="padding:8px 10px;border-radius:10px;background:var(--bg);border:1px solid var(--border);">
            <div style="font-size:11.5px;font-weight:700;color:var(--muted);text-transform:uppercase;">API Mode</div>
            <div style="font-size:13px;font-weight:700;margin-top:2px;display:flex;align-items:center;gap:6px;">
              <span class="pulse-dot"></span>
              <span>${cfg.mode === 'remote' ? 'Connected Backend' : 'Local Mode (Ready)'}</span>
            </div>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px;border-radius:12px;background:var(--bg);border:1px solid var(--border);">
            <div style="display:flex;align-items:center;gap:9px;min-width:0;">
              <span class="user-avatar" aria-hidden="true">${esc((state.user.name || 'U').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</span>
              <div style="min-width:0;">
                <div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(state.user.name)}</div>
                <div style="font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(state.user.email)}</div>
              </div>
            </div>
            <button type="button" id="logout-btn" class="btn btn-secondary btn-sm" style="min-height:32px;padding:4px 8px;font-size:12px;" title="Exit Dashboard & Log out" aria-label="Exit Dashboard">${icons.logout}<span>Exit</span></button>
          </div>
        </div>
      </aside>

      <div class="dash-main">
        <header class="dash-topbar">
          <div class="dash-topbar-left">
            <button type="button" id="open-dash-sidebar" class="btn btn-secondary btn-sm dash-mobile-bar" aria-label="Open navigation">${icons.menu}</button>
            <h1 style="margin:0;font-size:18px;font-weight:800;">${pageTitle}</h1>
            ${isDemoUser() ? `<span class="tag-badge tag-warning">Preview Only (Read-Only)</span>` : `<span class="tag-badge tag-success">${esc(state.user.plan)} Plan</span>`}
          </div>
          <div class="dash-topbar-actions">
            ${
              isDemoUser()
                ? `<button type="button" id="demo-to-signup-btn" class="btn btn-primary btn-sm">Create Account to Use →</button>`
                : `<button type="button" id="open-add-site-btn" class="btn btn-primary btn-sm">${icons.plus} Add Website</button>`
            }
            <button type="button" id="exit-dashboard-btn" class="btn btn-secondary btn-sm">${icons.logout}<span>Exit Dashboard</span></button>
          </div>
        </header>

        <main class="dash-content">
          ${
            isDemoUser()
              ? `<section class="panel-card" role="status" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;background:var(--warning-soft);border-color:#fde68a;">
                  <div style="min-width:220px;flex:1;">
                    <div style="font-weight:800;font-size:14.5px;color:#92400e;">Demo Dashboard is Preview-Only (Read-Only)</div>
                    <div style="font-size:13px;color:#78350f;margin-top:2px;">Everything here is just for showcase. Create a free account first to add your own websites, run scans, auto-solve issues, and connect integrations.</div>
                  </div>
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

function renderHealthTrendPanel(sites, scans, openIssues) {
  if (state.trendSiteId !== 'all' && !sites.some((s) => s.id === state.trendSiteId)) {
    state.trendSiteId = 'all';
  }
  const scopedScans = state.trendSiteId === 'all' ? scans : scans.filter((s) => s.siteId === state.trendSiteId);
  const checks = [...scopedScans]
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .slice(-7);

  const siteFilterHtml = `
    <select id="trend-site-filter" class="form-select" style="width:auto;min-height:34px;padding:4px 10px;font-size:12.5px;" aria-label="Filter trend by website">
      <option value="all" ${state.trendSiteId === 'all' ? 'selected' : ''}>All Websites (${scans.length})</option>
      ${sites.map((s) => `<option value="${s.id}" ${state.trendSiteId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
    </select>
  `;

  if (!checks.length) {
    return `
      <section class="panel-card">
        <div class="panel-header">
          <div>
            <h2 class="panel-title">Health Score Trend (Last 7 Checks)</h2>
            <div style="font-size:12.5px;color:var(--muted);margin-top:2px;">Real telemetry from recorded scans</div>
          </div>
          ${siteFilterHtml}
        </div>
        <div style="text-align:center;padding:28px 14px;border-radius:12px;border:1.5px dashed var(--border);background:var(--bg);color:var(--muted);">
          <div style="font-weight:700;color:var(--ink);margin-bottom:4px;">No scan checks recorded yet</div>
          <div style="font-size:13px;margin-bottom:12px;">Run a scan on any website to plot real health scores, latency, and automated issue diagnosis.</div>
          <a href="#/sites" class="btn btn-primary btn-sm">Go to Websites →</a>
        </div>
      </section>
    `;
  }

  const latest = checks[checks.length - 1];
  const prev = checks.length >= 2 ? checks[checks.length - 2] : null;
  const delta = prev ? (latest.healthScore || 0) - (prev.healthScore || 0) : null;
  const avgScore = Math.round(checks.reduce((sum, c) => sum + (c.healthScore || 0), 0) / checks.length);
  const minScore = Math.min(...checks.map((c) => c.healthScore || 0));
  const maxScore = Math.max(...checks.map((c) => c.healthScore || 0));
  const avgLatency = Math.round(checks.reduce((sum, c) => sum + (c.responseMs || 0), 0) / checks.length);
  const totalIssues = checks.reduce((sum, c) => sum + (c.issuesFound || 0), 0);
  const totalAutoSolved = checks.reduce((sum, c) => sum + (c.autoSolvedCount || 0) + (c.backlogSolvedCount || 0), 0);

  const activeIdx =
    typeof state.selectedTrendIdx === 'number' && state.selectedTrendIdx >= 0 && state.selectedTrendIdx < checks.length
      ? state.selectedTrendIdx
      : checks.length - 1;
  const selected = checks[activeIdx];

  // Dynamic Y axis anchored to real min/max scores
  const yMin = Math.max(0, Math.floor((Math.min(minScore, 75) - 10) / 10) * 10);
  const yMax = 100;
  const yRange = Math.max(10, yMax - yMin);
  const yMid = Math.round((yMin + yMax) / 2);

  const chartTop = 22;
  const chartBottom = 140;
  const chartHeight = chartBottom - chartTop;
  const toY = (val) => {
    const clamped = Math.max(yMin, Math.min(yMax, Number(val) || 0));
    return chartBottom - ((clamped - yMin) / yRange) * chartHeight;
  };

  const coords = checks.map((c, i) => {
    const x = checks.length === 1 ? 290 : 54 + i * (472 / (checks.length - 1));
    const y = toY(c.healthScore);
    return { x, y, check: c, idx: i };
  });

  const polylinePts = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPts =
    coords.length >= 2
      ? `${coords[0].x.toFixed(1)},${chartBottom} ${polylinePts} ${coords[coords.length - 1].x.toFixed(1)},${chartBottom}`
      : '';

  const deltaBadgeClass = delta === null ? 'tag-neutral' : delta > 0 ? 'tag-success' : delta < 0 ? 'tag-warning' : 'tag-info';
  const deltaText =
    delta === null
      ? 'Baseline Check'
      : delta > 0
        ? `+${delta}% vs prev`
        : delta < 0
          ? `${delta}% vs prev`
          : '0% (Steady)';

  // Rule-based workspace diagnosis from real data
  const scopedSites = state.trendSiteId === 'all' ? sites : sites.filter((s) => s.id === state.trendSiteId);
  const scoredScoped = scopedSites.filter((s) => typeof s.healthScore === 'number');
  const lowestSite = scoredScoped.length ? [...scoredScoped].sort((a, b) => a.healthScore - b.healthScore)[0] : null;
  const scopedOpenIssues = state.trendSiteId === 'all' ? openIssues : openIssues.filter((i) => i.siteId === state.trendSiteId);
  const scopedCrit = scopedOpenIssues.filter((i) => i.severity === 'critical').length;
  const topCategories = [...new Set(scopedOpenIssues.map((i) => i.category))].slice(0, 2);

  const diagParts = [];
  if (delta !== null) {
    if (delta > 0) diagParts.push(`Health improved by +${delta}% on the latest check (${latest.siteName}).`);
    else if (delta < 0) diagParts.push(`Health dropped ${Math.abs(delta)}% on the latest check (${latest.siteName}).`);
    else diagParts.push(`Health held steady at ${latest.healthScore}% on ${latest.siteName}.`);
  } else {
    diagParts.push(`First check recorded at ${latest.healthScore}% for ${latest.siteName}.`);
  }
  if (scopedOpenIssues.length > 0 && lowestSite) {
    diagParts.push(
      `${lowestSite.name} (${lowestSite.healthScore}%) needs attention: ${scopedOpenIssues.length} open issue(s) (${scopedCrit} critical${topCategories.length ? ` in ${topCategories.join(', ')}` : ''}).`
    );
  } else {
    diagParts.push('Zero open issues in this scope — all monitored checks are healthy.');
  }
  if (avgLatency > 300) {
    diagParts.push(`Latency averaged ${avgLatency} ms (>300 ms threshold); consider checking page asset size.`);
  }

  return `
    <section class="panel-card" id="health-trend-panel">
      <div class="panel-header">
        <div>
          <h2 class="panel-title">Health Score Trend (Last ${checks.length} Check${checks.length === 1 ? '' : 's'})</h2>
          <div style="font-size:12.5px;color:var(--muted);margin-top:2px;">Real recorded scan scores · Click any point to inspect</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          ${siteFilterHtml}
          <span class="tag-badge ${deltaBadgeClass}">${esc(deltaText)}</span>
        </div>
      </div>

      <svg viewBox="0 0 560 175" style="width:100%;height:auto;display:block;" role="img" aria-label="Real health score trend chart across last ${checks.length} checks">
        <defs>
          <linearGradient id="healthAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#4ceb67" stop-opacity="0.30"/>
            <stop offset="100%" stop-color="#4ceb67" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        <text x="10" y="${chartTop + 4}" font-size="11" fill="#64748b" font-weight="600">${yMax}%</text>
        <line x1="44" y1="${chartTop}" x2="540" y2="${chartTop}" stroke="#e2e8f0" stroke-dasharray="4 4"/>
        <text x="10" y="${toY(yMid) + 4}" font-size="11" fill="#64748b" font-weight="600">${yMid}%</text>
        <line x1="44" y1="${toY(yMid).toFixed(1)}" x2="540" y2="${toY(yMid).toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="4 4"/>
        <text x="10" y="${chartBottom + 4}" font-size="11" fill="#64748b" font-weight="600">${yMin}%</text>
        <line x1="44" y1="${chartBottom}" x2="540" y2="${chartBottom}" stroke="#cbd5e1"/>

        ${areaPts ? `<polygon fill="url(#healthAreaGrad)" points="${areaPts}"/>` : ''}
        ${coords.length >= 2 ? `<polyline fill="none" stroke="#0f172a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="${polylinePts}"/>` : ''}

        ${coords
          .map(({ x, y, check, idx }) => {
            const isSelected = idx === activeIdx;
            const dotColor = check.healthScore >= 90 ? '#4ceb67' : check.healthScore >= 75 ? '#f59e0b' : '#ef4444';
            const shortName = check.siteName.length > 9 ? check.siteName.slice(0, 9) + '…' : check.siteName;
            return `
              <g data-trend-idx="${idx}" style="cursor:pointer;" role="button" tabindex="0" aria-label="Check ${idx + 1}: ${esc(check.siteName)} ${check.healthScore}%">
                ${isSelected ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="10" fill="rgba(15,23,42,0.12)"/>` : ''}
                <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${isSelected ? 6.5 : 5}" fill="${dotColor}" stroke="#0f172a" stroke-width="2"/>
                <text x="${x.toFixed(1)}" y="${Math.max(13, y - 10).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">${check.healthScore}%</text>
                <text x="${x.toFixed(1)}" y="159" text-anchor="middle" font-size="10.5" fill="${isSelected ? '#0f172a' : '#64748b'}" font-weight="${isSelected ? '700' : '500'}">#${idx + 1} ${esc(shortName)}</text>
              </g>
            `;
          })
          .join('')}
      </svg>

      <div class="trend-check-pills" role="group" aria-label="Inspect check">
        ${checks
          .map(
            (c, idx) => `
          <button type="button" class="trend-pill ${idx === activeIdx ? 'active' : ''}" data-trend-idx="${idx}">
            #${idx + 1} · ${esc(c.siteName)} (${c.healthScore}%)
          </button>
        `
          )
          .join('')}
      </div>

      <div class="trend-stats-grid">
        <div class="trend-stat-box">
          <div class="trend-stat-label">Avg (${checks.length} checks)</div>
          <div class="trend-stat-value">${avgScore}%</div>
          <div class="trend-stat-sub">Range ${minScore}%–${maxScore}%</div>
        </div>
        <div class="trend-stat-box">
          <div class="trend-stat-label">Latest Check</div>
          <div class="trend-stat-value">${latest.healthScore}%</div>
          <div class="trend-stat-sub">${esc(deltaText)}</div>
        </div>
        <div class="trend-stat-box">
          <div class="trend-stat-label">Avg Latency</div>
          <div class="trend-stat-value">${avgLatency} ms</div>
          <div class="trend-stat-sub">Latest: ${latest.responseMs} ms</div>
        </div>
        <div class="trend-stat-box">
          <div class="trend-stat-label">Issues Found</div>
          <div class="trend-stat-value">${totalIssues}</div>
          <div class="trend-stat-sub">${totalAutoSolved} auto-solved</div>
        </div>
      </div>

      <div class="trend-inspector" id="trend-inspector">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
          <strong>Check #${activeIdx + 1}: ${esc(selected.siteName)}</strong>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <span class="tag-badge ${selected.trigger === 'automatic' ? 'tag-info' : 'tag-neutral'}">${selected.trigger === 'automatic' ? 'Auto Daily' : 'Manual'}</span>
            <span class="tag-badge ${selected.healthScore >= 90 ? 'tag-success' : 'tag-warning'}">${selected.healthScore}% Health</span>
          </div>
        </div>
        <div style="color:var(--ink-secondary);font-size:12.5px;">
          ${selected.pagesScanned} pages · ${selected.responseMs} ms response · ${selected.issuesFound} issue(s) (${selected.criticalCount || 0} critical, ${selected.autoSolvedCount || 0} auto-solved) · ${esc(formatTime(selected.createdAt))}
        </div>
      </div>

      <div class="trend-diagnosis" id="trend-diagnosis">
        <strong>Analysis:</strong> ${esc(diagParts.join(' '))}
      </div>
    </section>
  `;
}

function renderInlineHealth(score) {
  if (typeof score !== 'number') return '<span style="color:var(--muted);">—</span>';
  const color = score >= 90 ? '#16a34a' : score >= 75 ? '#d97706' : '#dc2626';
  return `
    <span class="inline-health">
      <span class="inline-health-track" aria-hidden="true">
        <span class="inline-health-fill" style="width:${Math.max(4, Math.min(100, score))}%;background:${color};"></span>
      </span>
      <strong style="color:${color};">${score}%</strong>
    </span>
  `;
}

function getInitialsTag(name) {
  const clean = String(name || 'W').trim();
  return clean.slice(0, 2).toUpperCase();
}

function renderDashboardOverview() {
  const sites = state.sites;
  const openIssues = state.issues.filter((i) => i.status !== 'resolved');
  const autoSolvedIssues = state.issues.filter((i) => i.autoSolved);
  const autoSitesCount = sites.filter((s) => s.active && s.mode === 'automatic').length;
  const manualSitesCount = sites.filter((s) => s.mode === 'manual').length;
  const criticalCount = openIssues.filter((i) => i.severity === 'critical').length;
  const scoredSites = sites.filter((s) => typeof s.healthScore === 'number');
  const avgHealth = scoredSites.length
    ? Math.round(scoredSites.reduce((a, b) => a + b.healthScore, 0) / scoredSites.length)
    : 100;

  const body = `
    <section class="panel-card" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;background:linear-gradient(90deg, var(--accent-soft), var(--surface) 55%);">
      <div style="min-width:220px;flex:1;">
        <div style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--success);letter-spacing:0.04em;">
          <span class="pulse-dot"></span>
          <span>Manual &amp; Automatic Daily System</span>
        </div>
        <div style="font-size:16px;font-weight:800;margin-top:4px;">
          ${autoSitesCount} Automatic (Daily Scan + Auto-Solve) · ${manualSitesCount} Manual
        </div>
        <div style="font-size:13px;color:var(--muted);margin-top:2px;">
          Automatic sites scan daily on schedule and auto-solve detected issues; Manual sites run only when you trigger them.
        </div>
      </div>
      <div class="toolbar">
        <button type="button" id="run-auto-daily-btn" class="btn btn-primary btn-sm" ${autoSitesCount === 0 ? 'disabled' : ''}>
          ${icons.play} Run Daily Auto-Scan &amp; Solve
        </button>
        ${
          openIssues.length > 0
            ? `<button type="button" id="autosolve-all-btn" class="btn btn-secondary btn-sm">${icons.shield} Auto-Solve All (${openIssues.length})</button>`
            : ''
        }
      </div>
    </section>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Monitored Websites</span>
          <span class="kpi-icon feat-icon emerald">${icons.globe}</span>
        </div>
        <div class="kpi-value">${sites.length}</div>
        <div class="kpi-sub">${autoSitesCount} auto daily · ${manualSitesCount} manual</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Average Health Score</span>
          <span class="kpi-icon feat-icon indigo">${icons.shield}</span>
        </div>
        <div class="kpi-value" style="color:${avgHealth >= 85 ? 'var(--success)' : 'var(--warning)'};">${avgHealth}%</div>
        <div class="kpi-sub">Across ${scoredSites.length} scanned sites</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Open Issues</span>
          <span class="kpi-icon feat-icon ${openIssues.length ? 'amber' : 'emerald'}">${icons.alert}</span>
        </div>
        <div class="kpi-value">${openIssues.length}</div>
        <div class="kpi-sub">${criticalCount} critical · ${autoSolvedIssues.length} auto-solved</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head">
          <span class="kpi-label">Total Scans Run</span>
          <span class="kpi-icon feat-icon sky">${icons.clock}</span>
        </div>
        <div class="kpi-value">${state.scans.length}</div>
        <div class="kpi-sub">Last scan: ${state.scans[0] ? formatTime(state.scans[0].createdAt) : 'None yet'}</div>
      </div>
    </div>

    <div class="dash-two-col">
      ${renderHealthTrendPanel(sites, state.scans, openIssues)}

      <section class="panel-card" style="display:flex;flex-direction:column;gap:14px;">
        <div class="panel-header" style="margin-bottom:0;">
          <h2 class="panel-title">Quick Scan &amp; Monitored Sites</h2>
          <a href="#/sites" style="font-size:13px;font-weight:600;color:var(--info);">Manage all →</a>
        </div>
        ${
          sites.length
            ? `<div style="display:flex;flex-direction:column;gap:10px;">
                ${sites
                  .slice(0, 4)
                  .map(
                    (s) => `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:12px;border:1px solid var(--border);background:var(--bg);">
                    <div style="display:flex;align-items:center;gap:10px;min-width:0;">
                      <span class="site-monogram" aria-hidden="true">${esc(getInitialsTag(s.name))}</span>
                      <div style="min-width:0;">
                        <div style="font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(s.name)}</div>
                        <div style="font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(s.url)}</div>
                      </div>
                    </div>
                    <button type="button" class="btn btn-secondary btn-sm" data-scan-site="${s.id}">${icons.play} Scan</button>
                  </div>
                `
                  )
                  .join('')}
              </div>`
            : `<div style="text-align:center;padding:24px 12px;color:var(--muted);font-size:14px;">
                No websites added yet. Click <strong>+ Add Website</strong> to start monitoring.
              </div>`
        }

        <div style="margin-top:auto;padding:12px 14px;border-radius:12px;background:var(--bg);border:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div>
            <div style="font-size:12px;font-weight:700;color:var(--ink);">Connected Alerts (${state.integrations.length})</div>
            <div style="font-size:12px;color:var(--muted);">${state.integrations.length ? state.integrations.map((i) => i.provider).join(', ') + ' active' : 'Connect Slack or webhooks for scan alerts'}</div>
          </div>
          <a href="#/integrations" class="btn btn-secondary btn-sm">Integrations →</a>
        </div>
      </section>
    </div>

    <section class="panel-card">
      <div class="panel-header">
        <h2 class="panel-title">Recent Open Issues</h2>
        <a href="#/issues" style="font-size:13px;font-weight:600;color:var(--info);">View all issues →</a>
      </div>
      ${renderIssuesTable(openIssues.slice(0, 5))}
    </section>
  `;

  return renderDashboardShell('Overview', body);
}

function renderSitesView() {
  const query = state.siteSearch.trim().toLowerCase();
  const filtered = state.sites.filter(
    (s) => !query || s.name.toLowerCase().includes(query) || s.url.toLowerCase().includes(query)
  );
  const autoCount = state.sites.filter((s) => s.active && s.mode === 'automatic').length;
  const pausedCount = state.sites.filter((s) => !s.active).length;
  const scored = state.sites.filter((s) => typeof s.healthScore === 'number');
  const avgSiteHealth = scored.length ? Math.round(scored.reduce((a, b) => a + b.healthScore, 0) / scored.length) : 100;

  const body = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Total Websites</span><span class="kpi-icon feat-icon emerald">${icons.globe}</span></div>
        <div class="kpi-value">${state.sites.length}</div>
        <div class="kpi-sub">${esc((PLAN_RULES[state.user.plan] || PLAN_RULES.Starter).label)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Auto Daily Active</span><span class="kpi-icon feat-icon sky">${icons.clock}</span></div>
        <div class="kpi-value">${autoCount}</div>
        <div class="kpi-sub">Scheduled + Auto-Solve</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Avg Site Health</span><span class="kpi-icon feat-icon indigo">${icons.shield}</span></div>
        <div class="kpi-value">${avgSiteHealth}%</div>
        <div class="kpi-sub">${scored.length} scanned site(s)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Paused Monitors</span><span class="kpi-icon feat-icon ${pausedCount ? 'amber' : 'slate'}">${icons.alert}</span></div>
        <div class="kpi-value">${pausedCount}</div>
        <div class="kpi-sub">${state.sites.length - pausedCount} active monitor(s)</div>
      </div>
    </div>

    <section class="panel-card">
      <div class="panel-header">
        <div class="toolbar" style="flex:1;">
          <label for="site-search" class="sr-only">Search monitored websites</label>
          <input id="site-search" type="search" class="form-input" style="max-width:300px;" placeholder="Search by site name or URL..." value="${esc(state.siteSearch)}" />
        </div>
        <span class="tag-badge tag-neutral">${filtered.length} website(s)</span>
      </div>

      ${
        filtered.length
          ? `<div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Website</th>
                    <th>Mode &amp; Auto-Solve</th>
                    <th>Next Run</th>
                    <th>Status</th>
                    <th>Health</th>
                    <th>Last Scan</th>
                    <th style="text-align:right;">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered
                    .map(
                      (s) => `
                    <tr>
                      <td data-label="Website">
                        <div style="display:flex;align-items:center;gap:10px;">
                          <span class="site-monogram" aria-hidden="true">${esc(getInitialsTag(s.name))}</span>
                          <div style="min-width:0;">
                            <div style="font-weight:700;">${esc(s.name)}</div>
                            <div class="mono-wrap" style="font-size:12px;color:var(--muted);">${esc(s.url)}</div>
                          </div>
                        </div>
                      </td>
                      <td data-label="Mode & Auto-Solve">
                        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                          <span class="tag-badge ${s.mode === 'automatic' ? 'tag-success' : 'tag-neutral'}">
                            ${s.mode === 'automatic' ? `Auto · ${esc(s.schedule)}` : 'Manual'}
                          </span>
                          ${s.mode === 'automatic' && s.autoSolve ? `<span class="tag-badge tag-info">Auto-Solve ON</span>` : ''}
                        </div>
                      </td>
                      <td data-label="Next Run" style="font-size:13px;color:var(--muted);">${formatNextRun(s)}</td>
                      <td data-label="Status">
                        <span class="tag-badge ${s.active ? 'tag-success' : 'tag-warning'}">${s.active ? 'Active' : 'Paused'}</span>
                      </td>
                      <td data-label="Health">${renderInlineHealth(s.healthScore)}</td>
                      <td data-label="Last Scan" style="color:var(--muted);">${formatTime(s.lastScanAt)}</td>
                      <td data-label="Actions" style="text-align:right;">
                        <div style="display:inline-flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                          <button type="button" class="btn btn-primary btn-sm" data-scan-site="${s.id}">${icons.play} Scan Now</button>
                          <button type="button" class="btn btn-secondary btn-sm" data-toggle-mode="${s.id}">
                            ${s.mode === 'automatic' ? 'Set Manual' : 'Set Auto Daily'}
                          </button>
                          <button type="button" class="btn btn-secondary btn-sm" data-toggle-site="${s.id}">${s.active ? 'Pause' : 'Resume'}</button>
                          <button type="button" class="btn btn-danger btn-sm" data-delete-site="${s.id}">Delete</button>
                        </div>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
          : `<div style="text-align:center;padding:36px 16px;color:var(--muted);">
              No websites match your filter. Click <strong>+ Add Website</strong> above to add one.
            </div>`
      }
    </section>
  `;

  return renderDashboardShell('Monitored Websites', body);
}

function renderIssuesTable(list) {
  if (!list.length) {
    return `<div style="text-align:center;padding:28px 12px;color:var(--muted);font-size:14px;">No matching issues found. Run a scan or adjust your filters.</div>`;
  }
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Issue</th>
            <th>Website</th>
            <th>Category</th>
            <th>Severity</th>
            <th>Assignee</th>
            <th>Status</th>
            <th style="text-align:right;">Action</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map(
              (iss) => `
            <tr>
              <td data-label="Issue">
                <div style="font-weight:700;">${esc(iss.title)}</div>
                <div class="selector-chip">${esc(iss.selector)}</div>
              </td>
              <td data-label="Website">${esc(iss.siteName)}</td>
              <td data-label="Category"><span class="tag-badge tag-neutral">${esc(iss.category)}</span></td>
              <td data-label="Severity"><span class="tag-badge tag-${esc(iss.severity)}">${esc(iss.severity)}</span></td>
              <td data-label="Assignee">${esc(iss.assignee)}</td>
              <td data-label="Status">
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <span class="tag-badge ${iss.status === 'resolved' ? 'tag-success' : iss.status === 'in_progress' ? 'tag-info' : 'tag-warning'}">
                    ${esc(iss.status.replace('_', ' '))}
                  </span>
                  ${iss.autoSolved ? `<span class="tag-badge tag-info">Auto-Solved</span>` : ''}
                </div>
              </td>
              <td data-label="Action" style="text-align:right;">
                <div style="display:inline-flex;gap:6px;flex-wrap:wrap;">
                  ${iss.status !== 'resolved' ? `<button type="button" class="btn btn-primary btn-sm" data-autosolve-issue="${iss.id}">Auto-Solve</button>` : ''}
                  <button type="button" class="btn btn-secondary btn-sm" data-inspect-issue="${iss.id}">Inspect</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-resolve-issue="${iss.id}">
                    ${iss.status === 'resolved' ? 'Reopen' : 'Resolve'}
                  </button>
                </div>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderIssuesView() {
  const f = state.issueFilter;
  const filtered = state.issues.filter((i) => {
    if (f.severity !== 'all' && i.severity !== f.severity) return false;
    if (f.status !== 'all' && i.status !== f.status) return false;
    if (f.siteId !== 'all' && i.siteId !== f.siteId) return false;
    return true;
  });
  const openAll = state.issues.filter((i) => i.status !== 'resolved');
  const critAll = openAll.filter((i) => i.severity === 'critical').length;
  const solvedAll = state.issues.filter((i) => i.status === 'resolved').length;
  const autoSolvedCount = state.issues.filter((i) => i.autoSolved).length;

  const body = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Open Issues</span><span class="kpi-icon feat-icon ${openAll.length ? 'amber' : 'emerald'}">${icons.alert}</span></div>
        <div class="kpi-value">${openAll.length}</div>
        <div class="kpi-sub">Active across monitored sites</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Critical Priority</span><span class="kpi-icon feat-icon ${critAll ? 'rose' : 'emerald'}">${icons.shield}</span></div>
        <div class="kpi-value">${critAll}</div>
        <div class="kpi-sub">Needs immediate attention</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Auto-Solved</span><span class="kpi-icon feat-icon emerald">${icons.check}</span></div>
        <div class="kpi-value">${autoSolvedCount}</div>
        <div class="kpi-sub">Patched automatically</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Total Resolved</span><span class="kpi-icon feat-icon indigo">${icons.chart}</span></div>
        <div class="kpi-value">${solvedAll}</div>
        <div class="kpi-sub">${state.issues.length} total logged</div>
      </div>
    </div>

    <section class="panel-card">
      <div class="panel-header">
        <div class="toolbar">
          <select id="filter-site" class="form-select" style="width:auto;min-width:160px;" aria-label="Filter by website">
            <option value="all">All Websites</option>
            ${state.sites.map((s) => `<option value="${s.id}" ${f.siteId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
          <select id="filter-severity" class="form-select" style="width:auto;min-width:140px;" aria-label="Filter by severity">
            <option value="all">All Severities</option>
            <option value="critical" ${f.severity === 'critical' ? 'selected' : ''}>Critical</option>
            <option value="warning" ${f.severity === 'warning' ? 'selected' : ''}>Warning</option>
            <option value="info" ${f.severity === 'info' ? 'selected' : ''}>Info</option>
          </select>
          <select id="filter-status" class="form-select" style="width:auto;min-width:140px;" aria-label="Filter by status">
            <option value="all">All Statuses</option>
            <option value="open" ${f.status === 'open' ? 'selected' : ''}>Open</option>
            <option value="in_progress" ${f.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
            <option value="resolved" ${f.status === 'resolved' ? 'selected' : ''}>Resolved</option>
          </select>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          ${openAll.length > 0 ? `<button type="button" id="autosolve-all-btn" class="btn btn-primary btn-sm">${icons.shield} Auto-Solve All (${openAll.length})</button>` : ''}
          <span class="tag-badge tag-neutral">${filtered.length} issue(s)</span>
        </div>
      </div>
      ${renderIssuesTable(filtered)}
    </section>
  `;

  return renderDashboardShell('Issues Triage', body);
}

function renderScansView() {
  const totalScans = state.scans.length;
  const passedScans = state.scans.filter((s) => s.status === 'passed').length;
  const passRate = totalScans ? Math.round((passedScans / totalScans) * 100) : 100;
  const avgMs = totalScans ? Math.round(state.scans.reduce((sum, s) => sum + (s.responseMs || 0), 0) / totalScans) : 0;
  const totalAuto = state.scans.reduce((sum, s) => sum + (s.autoSolvedCount || 0) + (s.backlogSolvedCount || 0), 0);

  const body = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Total Checks</span><span class="kpi-icon feat-icon sky">${icons.clock}</span></div>
        <div class="kpi-value">${totalScans}</div>
        <div class="kpi-sub">Recorded scan runs</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Clean Pass Rate</span><span class="kpi-icon feat-icon emerald">${icons.check}</span></div>
        <div class="kpi-value">${passRate}%</div>
        <div class="kpi-sub">${passedScans} clean pass(es)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Avg Latency</span><span class="kpi-icon feat-icon indigo">${icons.chart}</span></div>
        <div class="kpi-value">${avgMs ? avgMs + ' ms' : '—'}</div>
        <div class="kpi-sub">Across all scan runs</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Fixes Applied</span><span class="kpi-icon feat-icon amber">${icons.shield}</span></div>
        <div class="kpi-value">${totalAuto}</div>
        <div class="kpi-sub">Auto-solved during checks</div>
      </div>
    </div>

    <section class="panel-card">
      <div class="panel-header">
        <h2 class="panel-title">Scan History &amp; Exportable Reports</h2>
        <div class="toolbar">
          <button type="button" id="export-csv-btn" class="btn btn-secondary btn-sm">${icons.download} Export CSV</button>
          <button type="button" id="export-json-btn" class="btn btn-secondary btn-sm">${icons.download} Export JSON</button>
        </div>
      </div>

      ${
        state.scans.length
          ? `<div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Website</th>
                    <th>Trigger</th>
                    <th>Result</th>
                    <th>Pages</th>
                    <th>Health</th>
                    <th>Auto-Solved</th>
                    <th>Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  ${state.scans
                    .map(
                      (sc) => `
                    <tr>
                      <td data-label="Website">
                        <div style="font-weight:700;">${esc(sc.siteName)}</div>
                        <div class="mono-wrap" style="font-size:12px;color:var(--muted);">${esc(sc.siteUrl)}</div>
                      </td>
                      <td data-label="Trigger"><span class="tag-badge ${sc.trigger === 'automatic' ? 'tag-info' : 'tag-neutral'}">${sc.trigger === 'automatic' ? 'Auto Daily' : 'Manual'}</span></td>
                      <td data-label="Result"><span class="tag-badge ${sc.status === 'passed' ? 'tag-success' : 'tag-warning'}">${sc.status === 'passed' ? 'Passed' : 'Issues Found'}</span></td>
                      <td data-label="Pages">${sc.pagesScanned} (${sc.responseMs} ms)</td>
                      <td data-label="Health">${renderInlineHealth(sc.healthScore)}</td>
                      <td data-label="Auto-Solved">${sc.autoSolvedCount || 0} / ${sc.issuesFound}${sc.backlogSolvedCount ? ` (+${sc.backlogSolvedCount} backlog)` : ''}</td>
                      <td data-label="Timestamp" style="color:var(--muted);">${new Date(sc.createdAt).toLocaleString()}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
          : `<div style="text-align:center;padding:32px;color:var(--muted);">No scans run yet.</div>`
      }
    </section>
  `;

  return renderDashboardShell('Scan History & Reports', body);
}

function renderIntegrationsView() {
  const cat = state.integrationCat || 'all';
  const filtered = INTEGRATION_PROVIDERS.filter((p) => cat === 'all' || p.category === cat);
  const connectedMap = new Map(state.integrations.map((i) => [i.provider, i]));

  const body = `
    <section class="panel-card">
      <div class="panel-header">
        <div>
          <h2 class="panel-title">Connected Integrations (${state.integrations.length} active)</h2>
          <p style="margin:4px 0 0;font-size:13px;color:var(--muted);">Connect Jira, Linear, ClickUp, GitHub, Slack, or custom webhooks to receive scan alerts &amp; push issues.</p>
        </div>
        <div class="toolbar" role="group" aria-label="Filter integrations">
          ${[
            ['all', `All (${INTEGRATION_PROVIDERS.length})`],
            ['dev', 'Dev Trackers'],
            ['pm', 'Agency PM'],
            ['alerts', 'Docs & Alerts']
          ]
            .map(
              ([id, label]) => `
            <button type="button" class="btn btn-sm ${cat === id ? 'btn-primary' : 'btn-secondary'}" data-int-filter="${id}">${label}</button>
          `
            )
            .join('')}
        </div>
      </div>

      <div class="cards-grid">
        ${filtered
          .map((p) => {
            const conn = connectedMap.get(p.id);
            const demo = isDemoUser();
            const allowed = !demo && canAccessTier(state.user.plan, p.tier);
            const tierBadgeClass = p.tier === 'free' ? 'tag-success' : p.tier === 'pro' ? 'tag-info' : 'tag-warning';
            return `
            <article class="feature-card" style="padding:20px;gap:12px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
                <div style="display:flex;align-items:center;gap:10px;">
                  <span class="integ-brand ${esc(p.id)}">${esc(p.short)}</span>
                  <div>
                    <div style="font-weight:800;font-size:15px;">${esc(p.name)}</div>
                    <div style="font-size:12px;color:${conn ? 'var(--success)' : 'var(--muted)'};display:flex;align-items:center;gap:5px;">
                      ${conn ? '<span class="pulse-dot" style="width:6px;height:6px;box-shadow:none;"></span>' : ''}
                      <span>${conn ? (conn.autoSync ? 'Auto-Sync ON' : 'Manual Push') : 'Not configured'}</span>
                    </div>
                  </div>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                  <span class="tag-badge ${tierBadgeClass}">${esc(p.tierLabel)}</span>
                  ${conn ? `<span class="tag-badge tag-success">Connected</span>` : ''}
                </div>
              </div>
              <p style="margin:0;font-size:13.5px;color:var(--muted);">${esc(p.desc)}</p>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:auto;padding-top:4px;">
                ${
                  demo
                    ? `<button type="button" class="btn btn-secondary btn-sm" data-demo-locked="Create a free account to configure ${esc(p.name)}">Preview Only</button>`
                    : !allowed
                      ? `<button type="button" class="btn btn-primary btn-sm" data-open-upgrade="${esc(p.name)} requires the ${esc(p.tierLabel)} Plan. Free accounts include Slack & Custom Webhook.">Upgrade to ${esc(p.tierLabel)}</button>`
                      : `
                        <button type="button" class="btn ${conn ? 'btn-secondary' : 'btn-primary'} btn-sm" data-open-integ="${p.id}">
                          ${conn ? 'Configure' : 'Connect'}
                        </button>
                        ${
                          conn
                            ? `<button type="button" class="btn btn-secondary btn-sm" data-test-integ="${p.id}">Send Test</button>
                               <button type="button" class="btn btn-danger btn-sm" data-disconnect-integ="${p.id}">Disconnect</button>`
                            : ''
                        }
                      `
                }
              </div>
            </article>
          `;
          })
          .join('')}
      </div>
    </section>

    <section class="panel-card">
      <div class="panel-header">
        <h2 class="panel-title">Integration Delivery Logs</h2>
        <span style="font-size:13px;color:var(--muted);">${state.integrationLogs.length} event(s)</span>
      </div>
      ${
        state.integrationLogs.length
          ? `<div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Provider</th>
                    <th>Event</th>
                    <th>Summary</th>
                    <th>Status</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  ${state.integrationLogs
                    .slice(0, 15)
                    .map(
                      (log) => `
                    <tr>
                      <td data-label="Provider"><strong style="text-transform:capitalize;">${esc(log.provider)}</strong></td>
                      <td data-label="Event"><span class="tag-badge tag-neutral">${esc(log.event)}</span></td>
                      <td data-label="Summary" class="mono-wrap" style="font-family:var(--font-sans);">${esc(log.summary)}</td>
                      <td data-label="Status"><span class="tag-badge tag-success">${esc(log.status)}</span></td>
                      <td data-label="Time" style="color:var(--muted);">${formatTime(log.createdAt)}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
          : `<div style="text-align:center;padding:24px;color:var(--muted);font-size:14px;">No deliveries yet. Connect an integration above and click <strong>Send Test</strong> or run a scan.</div>`
      }
    </section>
  `;

  return renderDashboardShell('Integrations', body);
}

function renderSettingsView() {
  const cfg = getBackendConfig();
  const curPlan = state.user.plan || 'Starter';
  const curLevel = (PLAN_RULES[curPlan] || PLAN_RULES.Starter).level;
  const body = `
    <section class="panel-card">
      <div class="panel-header">
        <div>
          <h2 class="panel-title">Subscription Plan &amp; Integration Tiers</h2>
          <p style="margin:4px 0 0;font-size:13px;color:var(--muted);">Normal integrations (Slack &amp; Custom Webhook) are Free. Paid plans require payment checkout before unlocking Pro or Agency features.</p>
        </div>
        <span class="tag-badge ${isDemoUser() ? 'tag-warning' : 'tag-success'}">${esc((PLAN_RULES[curPlan] || PLAN_RULES.Starter).label)}</span>
      </div>
      <div class="cards-grid">
        ${[
          ['Starter', '$0/mo', 'Up to 3 sites · Slack & Custom Webhook (Free)'],
          ['Pro', '$29/mo', 'Up to 25 sites · GitHub, Linear, Notion, Trello + Free'],
          ['Agency', '$79/mo', 'Unlimited sites · Jira, ClickUp, Asana + All Pro & Free']
        ]
          .map(([planName, price, desc]) => {
            const targetLevel = (PLAN_RULES[planName] || PLAN_RULES.Starter).level;
            const isCurrent = curPlan === planName;
            const isIncluded = !isDemoUser() && curLevel > targetLevel;
            const btnLabel = isDemoUser()
              ? 'Create Account First'
              : isCurrent
                ? 'Current Plan'
                : isIncluded
                  ? `Included in ${curPlan}`
                  : `Pay & Upgrade (${price})`;
            const disabled = !isDemoUser() && (isCurrent || isIncluded);
            return `
          <div class="plan-tier-card ${isCurrent ? 'active-tier' : ''}">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong style="font-size:16px;">${planName} Plan</strong>
              <span style="font-weight:800;font-size:18px;">${price}</span>
            </div>
            <div style="font-size:13px;color:var(--ink-secondary);line-height:1.5;">${desc}</div>
            <button type="button" class="btn ${disabled ? 'btn-secondary' : 'btn-primary'} btn-sm" style="margin-top:auto;" ${isDemoUser() ? `data-demo-locked="Demo dashboard is preview-only. Create a free account first."` : `data-open-checkout="${planName}"`} ${disabled ? 'disabled' : ''}>
              ${esc(btnLabel)}
            </button>
          </div>
        `;
          })
          .join('')}
      </div>
      <form id="settings-license-form" style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border);display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;">
        <div class="form-group" style="flex:1 1 240px;">
          <label class="form-label" for="settings-ls-key">Website Monitoring License Key (Pro or Agency — separate from PinSnap &amp; AuditSnap)</label>
          <input id="settings-ls-key" type="text" class="form-input" placeholder="e.g. XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX" ${isDemoUser() ? 'disabled' : ''} />
        </div>
        <button type="submit" class="btn btn-secondary btn-sm" ${isDemoUser() ? 'disabled' : ''}>Activate License Key →</button>
      </form>
    </section>

    <section class="panel-card">
      <div class="panel-header">
        <h2 class="panel-title">Billing &amp; Payment Receipts</h2>
        <span class="tag-badge tag-info">${state.invoices.length} paid receipt(s)</span>
      </div>
      ${
        state.invoices.length === 0
          ? `<div class="empty-state" style="padding:20px;"><p style="margin:0;">No payments recorded yet. Upgrading from Starter (Free) requires completing checkout first.</p></div>`
          : `
            <div class="table-wrap">
              <table>
                <thead>
                  <tr><th>Receipt ID</th><th>Plan</th><th>Payment Method</th><th>Amount Paid</th><th>Status</th><th>Paid At</th></tr>
                </thead>
                <tbody>
                  ${state.invoices
                    .map(
                      (inv) => `
                    <tr>
                      <td data-label="Receipt ID" class="mono-wrap" style="font-size:12.5px;">${esc(inv.id)}</td>
                      <td data-label="Plan"><strong>${esc(inv.plan)}</strong> <span style="font-size:12px;color:var(--muted);">(${esc(inv.cycle)})</span></td>
                      <td data-label="Payment Method">${esc(inv.cardBrand || 'Card')} •••• ${esc(inv.last4 || '4242')}</td>
                      <td data-label="Amount Paid"><strong>$${esc(inv.amount)} ${esc(inv.currency || 'USD')}</strong></td>
                      <td data-label="Status"><span class="tag-badge tag-success">Paid</span></td>
                      <td data-label="Paid At" style="color:var(--muted);">${esc(formatTime(inv.paidAt))}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
      }
    </section>

    <div class="dash-two-col">
      <section class="panel-card">
        <div class="panel-header">
          <h2 class="panel-title">Account Profile</h2>
          <span class="tag-badge tag-info">${state.user.authProvider === 'github' ? 'GitHub' : state.user.authProvider === 'google' ? 'Google' : 'Email'} Auth</span>
        </div>
        <form id="profile-form" style="display:flex;flex-direction:column;gap:14px;">
          <div class="form-group">
            <label class="form-label" for="prof-name">Full Name</label>
            <input id="prof-name" type="text" class="form-input" value="${esc(state.user.name)}" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="prof-email">Email</label>
            <input id="prof-email" type="email" class="form-input" value="${esc(state.user.email)}" disabled />
          </div>
          <div>
            <button type="submit" class="btn btn-primary btn-sm">Save Profile</button>
          </div>
        </form>
      </section>

      <section class="panel-card">
        <div class="panel-header">
          <h2 class="panel-title">Backend Connection Adapter</h2>
          <span class="tag-badge ${cfg.mode === 'remote' ? 'tag-info' : 'tag-success'}">${cfg.mode === 'remote' ? 'Remote API' : 'Local Mode'}</span>
        </div>
        <p style="margin:0 0 14px;font-size:13.5px;color:var(--muted);">
          Currently running standalone in browser storage. When your backend server is ready, switch to <strong>Remote REST API</strong> below without changing any UI code.
        </p>
        <form id="backend-cfg-form" style="display:flex;flex-direction:column;gap:14px;">
          <div class="form-group">
            <label class="form-label" for="cfg-mode">Data Source Mode</label>
            <select id="cfg-mode" class="form-select">
              <option value="local" ${cfg.mode === 'local' ? 'selected' : ''}>Local Standalone Mode (Browser Storage)</option>
              <option value="remote" ${cfg.mode === 'remote' ? 'selected' : ''}>Remote Backend REST API</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="cfg-url">Backend API Base URL</label>
            <input id="cfg-url" type="url" class="form-input" value="${esc(cfg.baseUrl)}" placeholder="https://api.yourdomain.com/api" />
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="submit" class="btn btn-primary btn-sm">Save Connection Settings</button>
          </div>
        </form>
      </section>
    </div>

    <section class="panel-card">
      <div class="panel-header">
        <h2 class="panel-title">Expected Backend REST Endpoints (See BACKEND_API.md)</h2>
      </div>
      <div class="code-block">POST   /api/auth/signup        { name, email, password } -> { user, token }
POST   /api/auth/login         { email, password }       -> { user, token }
POST   /api/billing/checkout   { plan, cycle, payment }  -> { user, invoice }
GET    /api/billing/invoices   (Bearer token)            -> Invoice[]
GET    /api/sites              (Bearer token)            -> Site[]
POST   /api/sites              { name, url, schedule, checks } -> Site
POST   /api/sites/:id/scan     (Bearer token)            -> { site, scan, issues }
GET    /api/scans              (Bearer token)            -> Scan[]
GET    /api/issues             (Bearer token)            -> Issue[]
PATCH  /api/issues/:id         { status, assignee }      -> Issue</div>
    </section>
  `;

  return renderDashboardShell('Backend & Settings', body);
}

/* ---------- Modals ---------- */
function renderModal() {
  if (!state.modal) return '';
  if (state.modal.type === 'add-site') {
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="add-site-title">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
            <h2 id="add-site-title" style="margin:0;font-size:18px;font-weight:800;">Add Website to Monitor</h2>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>
          <form id="add-site-form" style="display:flex;flex-direction:column;gap:14px;">
            <div class="form-group">
              <label class="form-label" for="new-site-url">Website URL</label>
              <input id="new-site-url" type="url" class="form-input" placeholder="https://example.com" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="new-site-name">Display Name (optional)</label>
              <input id="new-site-name" type="text" class="form-input" placeholder="e.g. Main Marketing Site" />
            </div>
            <div class="form-group">
              <label class="form-label" for="new-site-mode">Monitoring Mode</label>
              <select id="new-site-mode" class="form-select">
                <option value="automatic" selected>Automatic — Daily Scheduled Scan &amp; Auto-Solve</option>
                <option value="manual">Manual — Scan &amp; Solve Manually</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="new-site-schedule">Scan Schedule</label>
              <select id="new-site-schedule" class="form-select">
                <option value="Daily" selected>Daily (Automatic)</option>
                <option value="Hourly">${canAccessTier(state.user?.plan, 'pro') ? 'Hourly' : 'Hourly (Requires Paid Pro Plan)'}</option>
                <option value="Every 15m">${canAccessTier(state.user?.plan, 'pro') ? 'Every 15 minutes' : 'Every 15 minutes (Requires Paid Pro Plan)'}</option>
                <option value="Weekly">Weekly</option>
              </select>
            </div>
            <label style="display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:600;padding:10px 12px;border-radius:10px;background:var(--accent-soft);border:1px solid #bbf7d0;">
              <input id="new-site-autosolve" type="checkbox" checked />
              <span>Enable Auto-Solve (automatically fix &amp; patch detected issues)</span>
            </label>
            <div class="form-group">
              <span class="form-label">Checks Enabled</span>
              <div class="modal-two-col" style="gap:8px;font-size:13.5px;">
                <label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" name="checks" value="accessibility" checked /> Accessibility</label>
                <label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" name="checks" value="links" checked /> Broken Links</label>
                <label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" name="checks" value="content" checked /> Content &amp; SEO</label>
                <label style="display:flex;align-items:center;gap:6px;"><input type="checkbox" name="checks" value="performance" checked /> SSL &amp; Speed</label>
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:6px;">
              <button type="button" class="btn btn-secondary" data-close-modal>Cancel</button>
              <button type="submit" class="btn btn-primary">Add &amp; Save Website</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'scanning') {
    return `
      <div class="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="scan-prog-title">
          <h2 id="scan-prog-title" style="margin:0 0 8px;font-size:18px;font-weight:800;">Scanning ${esc(state.modal.siteName)}</h2>
          <p style="margin:0 0 16px;font-size:13.5px;color:var(--muted);">${esc(state.modal.stageLabel || 'Initializing scan...')}</p>
          <div class="progress-track" style="margin-bottom:10px;">
            <div class="progress-bar" style="width:${state.modal.pct || 10}%"></div>
          </div>
          <div style="text-align:right;font-size:12.5px;font-weight:700;">${state.modal.pct || 10}%</div>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'issue') {
    const iss = state.issues.find((x) => x.id === state.modal.issueId);
    if (!iss) return '';
    const fix = getSuggestedAutoFix(iss);
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="issue-detail-title">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px;">
            <div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
                <span class="tag-badge tag-${esc(iss.severity)}">${esc(iss.severity)} · ${esc(iss.category)}</span>
                ${iss.autoSolved ? `<span class="tag-badge tag-info">Auto-Solved</span>` : ''}
              </div>
              <h2 id="issue-detail-title" style="margin:0;font-size:18px;font-weight:800;">${esc(iss.title)}</h2>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:12px;font-size:14px;">
            <div><strong>Page URL:</strong> <span style="font-family:var(--font-mono);font-size:12.5px;">${esc(iss.pageUrl)}</span></div>
            <div><strong>Description:</strong><br/><span style="color:var(--ink-secondary);">${esc(iss.description)}</span></div>
            <div><strong>Affected Element Selector:</strong><div class="code-block" style="margin-top:6px;">${esc(iss.selector)}</div></div>
            <div>
              <strong>${iss.autoSolved ? 'Applied Auto-Solve Patch:' : 'Auto-Solve Patch Preview:'}</strong>
              <div style="font-size:13px;color:var(--success);margin:4px 0;">${esc(fix.summary)}</div>
              <div class="code-block">${esc(fix.diff)}</div>
            </div>
            <div class="modal-two-col" style="margin-top:4px;">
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
            <div style="display:flex;justify-content:space-between;gap:10px;margin-top:8px;flex-wrap:wrap;">
              <button type="button" class="btn btn-danger btn-sm" id="modal-delete-issue" data-id="${iss.id}">Delete Issue</button>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                ${state.integrations.length ? `<button type="button" class="btn btn-secondary btn-sm" id="modal-push-issue" data-id="${iss.id}">Push to ${esc(state.integrations[0].provider)}</button>` : ''}
                ${iss.status !== 'resolved' ? `<button type="button" class="btn btn-primary btn-sm" id="modal-autosolve-issue" data-id="${iss.id}">Auto-Solve Now</button>` : ''}
                <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Close</button>
                <button type="button" class="btn btn-secondary btn-sm" id="modal-save-issue" data-id="${iss.id}">Save Changes</button>
              </div>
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
              <span class="integ-brand ${esc(prov.id)}">${esc(prov.short)}</span>
              <div>
                <h2 id="integ-modal-title" style="margin:0;font-size:18px;font-weight:800;">Connect ${esc(prov.name)}</h2>
                <div style="font-size:12.5px;color:var(--muted);">${esc(prov.desc)}</div>
              </div>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>

          <form id="integ-config-form" data-provider="${esc(prov.id)}" style="display:flex;flex-direction:column;gap:14px;">
            ${prov.fields
              .map(
                (f) => `
              <div class="form-group">
                <label class="form-label" for="integ-field-${esc(f.key)}">${esc(f.label)}</label>
                <input id="integ-field-${esc(f.key)}" name="${esc(f.key)}" type="text" class="form-input" placeholder="${esc(f.placeholder)}" value="${esc((existing && existing.config && existing.config[f.key]) || '')}" />
              </div>
            `
              )
              .join('')}

            <label style="display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:600;padding:10px 12px;border-radius:10px;background:var(--accent-soft);border:1px solid #bbf7d0;">
              <input id="integ-autosync" type="checkbox" ${!existing || existing.autoSync ? 'checked' : ''} />
              <span>Auto-sync scan &amp; auto-solve summaries automatically</span>
            </label>

            <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:4px;">
              <button type="button" class="btn btn-secondary btn-sm" id="fill-local-sink-btn">Use Local Test Sink (4174)</button>
              <div style="display:flex;gap:8px;">
                <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
                <button type="submit" class="btn btn-primary btn-sm">Save &amp; Connect</button>
              </div>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'demo-locked') {
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="demo-lock-title">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <h2 id="demo-lock-title" style="margin:0;font-size:18px;font-weight:800;">Demo Dashboard is Preview-Only</h2>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>
          <p style="margin:0 0 16px;font-size:14px;color:var(--ink-secondary);">
            ${esc(state.modal.message || 'Demo data is just for show. Create a free account first to run live website scans, auto-solve issues, and connect integrations.')}
          </p>
          <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Continue Preview</button>
            <button type="button" class="btn btn-primary btn-sm" id="modal-demo-to-signup">Create Free Account →</button>
          </div>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'upgrade') {
    const curPlan = state.user?.plan || 'Starter';
    const curLevel = (PLAN_RULES[curPlan] || PLAN_RULES.Starter).level;
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="upgrade-title">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h2 id="upgrade-title" style="margin:0;font-size:18px;font-weight:800;">Upgrade Your Plan</h2>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>
          <p style="margin:0 0 14px;font-size:14px;color:var(--ink-secondary);">
            ${esc(state.modal.reason || 'Unlock premium integrations and higher site limits.')} Payment is required before your plan activates.
          </p>
          <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:16px;">
            <div style="padding:12px 14px;border-radius:12px;border:1.5px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:10px;">
              <div>
                <div style="font-weight:800;">Pro Plan ($29/mo)</div>
                <div style="font-size:12.5px;color:var(--muted);">25 sites · GitHub Issues, Linear, Notion, Trello + Free</div>
              </div>
              <button type="button" class="btn ${curLevel >= 1 ? 'btn-secondary' : 'btn-primary'} btn-sm" data-open-checkout="Pro" ${curLevel >= 1 ? 'disabled' : ''}>${curPlan === 'Pro' ? 'Active' : curLevel > 1 ? 'Included' : 'Continue to Pay →'}</button>
            </div>
            <div style="padding:12px 14px;border-radius:12px;border:1.5px solid var(--border-strong);background:var(--accent-soft);display:flex;justify-content:space-between;align-items:center;gap:10px;">
              <div>
                <div style="font-weight:800;">Agency Plan ($79/mo)</div>
                <div style="font-size:12.5px;color:var(--ink-secondary);">Unlimited sites · Jira, ClickUp, Asana + All Pro &amp; Free</div>
              </div>
              <button type="button" class="btn ${curLevel >= 2 ? 'btn-secondary' : 'btn-primary'} btn-sm" data-open-checkout="Agency" ${curLevel >= 2 ? 'disabled' : ''}>${curPlan === 'Agency' ? 'Active' : 'Continue to Pay →'}</button>
            </div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:var(--muted);">
            <span>Secured checkout via POST /api/billing/checkout</span>
            <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Close</button>
          </div>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'checkout') {
    const plan = ['Pro', 'Agency'].includes(state.modal.plan) ? state.modal.plan : 'Pro';
    const cycle = state.modal.cycle === 'annual' ? 'annual' : 'monthly';
    const pricing = PLAN_PRICING[plan];
    const dueAmount = cycle === 'annual' ? pricing.annualTotal : pricing.monthly;
    const curPlan = state.user?.plan || 'Starter';
    const curLevel = (PLAN_RULES[curPlan] || PLAN_RULES.Starter).level;
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="checkout-title">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <div>
              <h2 id="checkout-title" style="margin:0;font-size:18px;font-weight:800;">Complete Payment to Upgrade</h2>
              <div style="font-size:12.5px;color:var(--muted);">Upgrading from <strong>${esc(curPlan)}</strong> · Plan activates only after payment succeeds</div>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>

          <div class="modal-two-col" style="gap:8px;margin-bottom:12px;">
            <button type="button" class="btn ${plan === 'Pro' ? 'btn-primary' : 'btn-secondary'} btn-sm" data-checkout-plan="Pro" ${curLevel >= 1 ? 'disabled' : ''}>Pro ($${cycle === 'annual' ? PLAN_PRICING.Pro.annual : PLAN_PRICING.Pro.monthly}/mo)</button>
            <button type="button" class="btn ${plan === 'Agency' ? 'btn-primary' : 'btn-secondary'} btn-sm" data-checkout-plan="Agency" ${curLevel >= 2 ? 'disabled' : ''}>Agency ($${cycle === 'annual' ? PLAN_PRICING.Agency.annual : PLAN_PRICING.Agency.monthly}/mo)</button>
          </div>

          <div style="display:flex;gap:8px;margin-bottom:14px;">
            <button type="button" class="btn ${cycle === 'monthly' ? 'btn-primary' : 'btn-secondary'} btn-sm" data-checkout-cycle="monthly">Monthly Billing</button>
            <button type="button" class="btn ${cycle === 'annual' ? 'btn-primary' : 'btn-secondary'} btn-sm" data-checkout-cycle="annual">Annual (Save 20%)</button>
          </div>

          <div id="checkout-error" class="error-banner" hidden style="margin-bottom:12px;"></div>

          <form id="checkout-payment-form" data-plan="${esc(plan)}" data-cycle="${esc(cycle)}" style="display:flex;flex-direction:column;gap:12px;" novalidate>
            <div class="form-group">
              <label class="form-label" for="pay-holder">Cardholder Name</label>
              <input id="pay-holder" type="text" class="form-input" placeholder="e.g. Alex Rivera" value="${esc(state.user?.name || '')}" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="pay-card">Card Number</label>
              <input id="pay-card" type="text" inputmode="numeric" maxlength="23" class="form-input" placeholder="4242 4242 4242 4242" required />
            </div>
            <div class="modal-two-col">
              <div class="form-group">
                <label class="form-label" for="pay-expiry">Expiry (MM/YY)</label>
                <input id="pay-expiry" type="text" inputmode="numeric" maxlength="7" class="form-input" placeholder="12/28" required />
              </div>
              <div class="form-group">
                <label class="form-label" for="pay-cvc">CVC</label>
                <input id="pay-cvc" type="password" inputmode="numeric" maxlength="4" class="form-input" placeholder="424" required />
              </div>
            </div>

            <div style="padding:12px 14px;border-radius:10px;background:var(--accent-soft);border:1px solid #bbf7d0;display:flex;justify-content:space-between;align-items:center;">
              <div>
                <div style="font-size:12.5px;color:var(--ink-secondary);">${esc(plan)} Plan (${cycle === 'annual' ? 'Billed Yearly' : 'Billed Monthly'})</div>
                <div style="font-size:12px;color:var(--muted);">Instant receipt &amp; tier unlock after charge</div>
              </div>
              <div style="font-size:18px;font-weight:800;">$${dueAmount}.00 <span style="font-size:12px;font-weight:600;">USD</span></div>
            </div>

            <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:4px;">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
              <button type="submit" id="checkout-submit-btn" class="btn btn-primary btn-sm">Pay $${dueAmount} &amp; Activate ${esc(plan)}</button>
            </div>
          </form>

          <div class="auth-divider" style="margin:14px 0 10px;"><span>or unlock with a Lemon Squeezy License Key</span></div>
          <form id="modal-license-form" style="display:flex;gap:8px;flex-wrap:wrap;">
            <input id="modal-ls-key" type="text" class="form-input" style="flex:1 1 200px;" placeholder="Paste Lemon Squeezy license key..." required />
            <button type="submit" class="btn btn-secondary btn-sm">Activate Key</button>
          </form>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'confirm-exit') {
    const demo = isDemoUser();
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="exit-modal-title">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h2 id="exit-modal-title" style="margin:0;font-size:18px;font-weight:800;">Exit Dashboard?</h2>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>
          <p style="margin:0 0 16px;font-size:14px;color:var(--ink-secondary);">
            ${demo
              ? 'First confirm to close the Demo Preview session and exit the dashboard.'
              : 'First confirm to log out of your workspace session and exit the dashboard safely.'}
          </p>
          <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Stay in Dashboard</button>
            <button type="button" class="btn btn-danger btn-sm" id="confirm-exit-btn">Confirm &amp; Exit Dashboard →</button>
          </div>
        </div>
      </div>
    `;
  }

  if (state.modal.type === 'oauth') {
    const prov = state.modal.provider === 'github' ? 'github' : 'google';
    const isGitHub = prov === 'github';
    const isSignup = state.modal.mode === 'signup';
    const provTitle = isGitHub ? 'GitHub' : 'Google';
    const accounts = isSignup ? [] : api.auth.getOAuthAccounts(prov);
    const defaultName = isGitHub ? 'GitHub Developer' : 'Google Workspace User';
    const defaultEmail = isGitHub ? 'dev@users.noreply.github.com' : 'you@gmail.com';
    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="oauth-modal-title">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <div style="display:flex;align-items:center;gap:10px;">
              ${isGitHub ? icons.github : icons.google}
              <h2 id="oauth-modal-title" style="margin:0;font-size:18px;font-weight:800;">
                ${isSignup ? `Sign up with ${provTitle}` : `Continue with ${provTitle}`}
              </h2>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-close-modal aria-label="Close modal">${icons.close}</button>
          </div>
          <p style="margin:0 0 14px;font-size:13.5px;color:var(--muted);">
            ${accounts.length ? `Choose your saved ${provTitle} account or enter a new account below.` : `Enter your ${provTitle} account details below to ${isSignup ? 'create a Starter (Free) workspace' : 'sign in'}.`}
          </p>
          ${
            accounts.length
              ? `<div class="oauth-account-list">
                  ${accounts
                    .map(
                      (acc) => `
                    <div style="display:flex;align-items:center;gap:8px;">
                      <button type="button" class="oauth-account-btn" style="flex:1;" data-oauth-pick-email="${esc(acc.email)}" data-oauth-pick-name="${esc(acc.name)}" data-oauth-pick-handle="${esc(acc.oauthHandle || '')}" data-oauth-prov="${prov}">
                        <div>
                          <strong style="display:block;font-size:14px;">${esc(acc.name)}</strong>
                          <span style="font-size:12.5px;color:var(--muted);">${esc(acc.email)}${acc.oauthHandle ? ` · @${esc(acc.oauthHandle)}` : ''}</span>
                        </div>
                        <span class="tag-badge tag-info">${esc(acc.plan)}</span>
                      </button>
                      <button type="button" class="btn btn-ghost btn-sm" data-oauth-remove-email="${esc(acc.email)}" aria-label="Remove saved account ${esc(acc.email)}" title="Remove saved account">✕</button>
                    </div>
                  `
                    )
                    .join('')}
                </div>`
              : ''
          }
          <div id="oauth-modal-error" class="form-banner-error" style="margin-bottom:12px;" hidden></div>
          <form id="oauth-continue-form" data-provider="${prov}" data-mode="${state.modal.mode}" style="display:flex;flex-direction:column;gap:12px;">
            <div class="form-group">
              <label class="form-label" for="oauth-name">Full Name</label>
              <input id="oauth-name" type="text" class="form-input" value="" placeholder="${defaultName}" required />
            </div>
            ${
              isGitHub
                ? `<div class="form-group">
                    <label class="form-label" for="oauth-handle">GitHub Username</label>
                    <input id="oauth-handle" type="text" class="form-input" placeholder="@octocat" />
                  </div>`
                : ''
            }
            <div class="form-group">
              <label class="form-label" for="oauth-email">${provTitle} Email</label>
              <input id="oauth-email" type="email" class="form-input" placeholder="${defaultEmail}" ${isGitHub ? '' : 'required'} />
            </div>
            <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;margin-top:4px;">
              <button type="button" class="btn btn-secondary btn-sm" data-close-modal>Cancel</button>
              <button type="submit" class="btn btn-primary btn-sm">
                ${isGitHub ? 'Authorize GitHub Account →' : 'Continue with Google →'}
              </button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  return '';
}

async function completeAuthRedirect(user, isNew, providerLabel = 'Email') {
  state.user = user;
  state.modal = null;
  const pendingPlan = state.pendingPlan;
  const pendingScanUrl = state.pendingScanUrl;
  state.pendingPlan = null;
  state.pendingScanUrl = null;

  if (isNew && ['Pro', 'Agency'].includes(pendingPlan)) {
    state.modal = {
      type: 'checkout',
      plan: pendingPlan,
      cycle: state.annualBilling ? 'annual' : 'monthly',
      reason: `Account created via ${providerLabel} on Starter (Free). Complete payment below to unlock ${pendingPlan} Plan.`
    };
    showToast(`Starter account created via ${providerLabel} — complete payment to unlock ${pendingPlan}`, 'info');
  } else if (pendingScanUrl && !isDemoUser()) {
    try {
      const { site, result } = await runWebsiteScanInWorkspace(pendingScanUrl);
      state.heroDemo.result = result;
      showToast(`${isNew ? 'Starter account created' : 'Signed in'} via ${providerLabel} & scanned ${site.name} (${result.issues.length} issue(s))`);
    } catch (scanErr) {
      showToast(`${isNew ? 'Account created' : 'Signed in'} via ${providerLabel}`);
      handleActionError(scanErr);
    }
  } else {
    showToast(isNew ? `Account created via ${providerLabel}! Welcome, ${user.name}` : `Welcome back, ${user.name}`);
  }

  const dest = state.redirectAfterAuth || '#/dashboard';
  state.redirectAfterAuth = null;
  navigate(dest);
}

/* ---------- Main Render & Event Delegation ---------- */
function render() {
  let viewHtml = '';
  if (state.route === '#/login') viewHtml = renderAuth(false);
  else if (state.route === '#/signup') viewHtml = renderAuth(true);
  else if (state.route === '#/dashboard') viewHtml = renderDashboardOverview();
  else if (state.route === '#/sites') viewHtml = renderSitesView();
  else if (state.route === '#/issues') viewHtml = renderIssuesView();
  else if (state.route === '#/scans') viewHtml = renderScansView();
  else if (state.route === '#/integrations') viewHtml = renderIntegrationsView();
  else if (state.route === '#/settings') viewHtml = renderSettingsView();
  else viewHtml = renderLanding();

  appEl.innerHTML = viewHtml + renderModal();
  attachDynamicHandlers();
}

function attachDynamicHandlers() {
  // Password strength meter
  const pwInput = document.getElementById('auth-password');
  const strengthFill = document.getElementById('pw-strength-fill');
  const strengthLabel = document.getElementById('pw-strength-label');
  if (pwInput && strengthFill) {
    pwInput.addEventListener('input', () => {
      const v = pwInput.value;
      let score = 0;
      if (v.length >= 8) score++;
      if (/[A-Z]/.test(v) && /[a-z]/.test(v)) score++;
      if (/\d/.test(v)) score++;
      if (/[^A-Za-z0-9]/.test(v)) score++;
      const widths = ['0%', '25%', '50%', '75%', '100%'];
      const colors = ['#e2e8f0', '#ef4444', '#f59e0b', '#3b82f6', '#22c55e'];
      const labels = ['Enter at least 8 characters', 'Weak password', 'Fair password', 'Good password', 'Strong password'];
      strengthFill.style.width = widths[score];
      strengthFill.style.backgroundColor = colors[score];
      strengthLabel.textContent = labels[score];
    });
  }

  // Site search input (preserve focus)
  const siteSearch = document.getElementById('site-search');
  if (siteSearch) {
    siteSearch.addEventListener('input', (e) => {
      state.siteSearch = e.target.value;
      render();
      const el = document.getElementById('site-search');
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  }

  // Issue filter selects
  const fSite = document.getElementById('filter-site');
  const fSev = document.getElementById('filter-severity');
  const fStat = document.getElementById('filter-status');
  if (fSite) fSite.addEventListener('change', (e) => { state.issueFilter.siteId = e.target.value; render(); });
  if (fSev) fSev.addEventListener('change', (e) => { state.issueFilter.severity = e.target.value; render(); });
  if (fStat) fStat.addEventListener('change', (e) => { state.issueFilter.status = e.target.value; render(); });

  const trendSiteSel = document.getElementById('trend-site-filter');
  if (trendSiteSel) {
    trendSiteSel.addEventListener('change', (e) => {
      state.trendSiteId = e.target.value;
      state.selectedTrendIdx = null;
      render();
    });
  }

  const newModeSel = document.getElementById('new-site-mode');
  const newAutoCheck = document.getElementById('new-site-autosolve');
  if (newModeSel && newAutoCheck) {
    newModeSel.addEventListener('change', () => {
      newAutoCheck.checked = newModeSel.value === 'automatic';
    });
  }
}

document.addEventListener('click', async (e) => {
  const megaBtn = e.target.closest('[data-mega]');
  if (megaBtn) {
    const key = megaBtn.getAttribute('data-mega');
    state.megaMenu = state.megaMenu === key ? null : key;
    render();
    return;
  }

  if (state.megaMenu && !e.target.closest('.nav-dropdown')) {
    state.megaMenu = null;
    render();
  }

  const scrollLink = e.target.closest('[data-scroll]');
  if (scrollLink) {
    e.preventDefault();
    const id = scrollLink.getAttribute('data-scroll');
    state.megaMenu = null;
    state.mobileMenuOpen = false;
    if (state.route !== '#/') {
      navigate('#/');
      setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 60);
    } else {
      render();
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    }
    return;
  }

  if (e.target.closest('#mobile-menu-toggle')) {
    state.mobileMenuOpen = !state.mobileMenuOpen;
    render();
    return;
  }

  const maccBtn = e.target.closest('[data-macc]');
  if (maccBtn) {
    const key = maccBtn.getAttribute('data-macc');
    state.mobileAccordion = state.mobileAccordion === key ? null : key;
    render();
    return;
  }

  const billingBtn = e.target.closest('[data-billing]');
  if (billingBtn) {
    state.annualBilling = billingBtn.getAttribute('data-billing') === 'annual';
    render();
    return;
  }

  const pwToggle = e.target.closest('[data-toggle-pw]');
  if (pwToggle) {
    const target = document.getElementById(pwToggle.getAttribute('data-toggle-pw'));
    if (target) {
      const next = target.type === 'password' ? 'text' : 'password';
      target.type = next;
      pwToggle.textContent = next === 'password' ? 'Show' : 'Hide';
    }
    return;
  }

  if (e.target.closest('#demo-login-btn')) {
    try {
      state.user = await api.auth.loginDemo();
      state.pendingScanUrl = null;
      showToast('Signed in to demo workspace');
      const dest = state.redirectAfterAuth || '#/dashboard';
      state.redirectAfterAuth = null;
      navigate(dest);
    } catch (err) {
      showToast(err.message, 'error');
    }
    return;
  }

  const oauthBtn = e.target.closest('[data-oauth-provider]');
  if (oauthBtn) {
    const provider = oauthBtn.getAttribute('data-oauth-provider');
    const mode = state.route === '#/signup' ? 'signup' : 'login';
    const cfg = getBackendConfig();
    const cleanReturn = `${window.location.origin}${window.location.pathname}`;
    const googleClientId = String(window.MONITORING_CONFIG?.googleClientId || '').trim();

    if (cfg.mode === 'remote') {
      const status = await api.auth.getOAuthProvidersStatus();
      if (status?.[provider]?.configured) {
        saveOAuthContext({ mode });
        const base = cfg.baseUrl.replace(/\/+$/, '');
        window.location.href = `${base}/auth/oauth/${provider}?returnTo=${encodeURIComponent(cleanReturn)}`;
        return;
      }
    }

    if (provider === 'google' && googleClientId && !googleClientId.startsWith('YOUR_')) {
      const nonce = 'g_' + Math.random().toString(36).slice(2) + Date.now();
      saveOAuthContext({ mode, googleNonce: nonce });
      const params = new URLSearchParams({
        client_id: googleClientId,
        redirect_uri: cleanReturn,
        response_type: 'token',
        scope: 'openid email profile',
        prompt: 'select_account',
        state: nonce
      });
      window.location.href = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
      return;
    }

    state.modal = { type: 'oauth', provider, mode };
    render();
    setTimeout(() => document.getElementById('oauth-name')?.focus(), 20);
    return;
  }

  const oauthPick = e.target.closest('[data-oauth-pick-email]');
  if (oauthPick) {
    const prov = oauthPick.getAttribute('data-oauth-prov');
    const email = oauthPick.getAttribute('data-oauth-pick-email');
    const name = oauthPick.getAttribute('data-oauth-pick-name');
    const handle = oauthPick.getAttribute('data-oauth-pick-handle');
    try {
      const res = await api.auth.oauthContinue({ provider: prov, mode: state.modal?.mode || 'login', name, email, handle });
      await completeAuthRedirect(res.user, res.isNew, prov === 'github' ? 'GitHub' : 'Google');
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  const oauthRemove = e.target.closest('[data-oauth-remove-email]');
  if (oauthRemove) {
    api.auth.removeOAuthAccount(oauthRemove.getAttribute('data-oauth-remove-email'));
    render();
    return;
  }

  const navBtn = e.target.closest('[data-nav]');
  if (navBtn) {
    navigate(navBtn.getAttribute('data-nav'));
    return;
  }

  const trendDot = e.target.closest('[data-trend-idx]');
  if (trendDot) {
    state.selectedTrendIdx = Number(trendDot.getAttribute('data-trend-idx'));
    render();
    return;
  }

  if (e.target.closest('#open-dash-sidebar')) { state.dashSidebarOpen = true; render(); return; }
  if (e.target.closest('#close-dash-sidebar') || e.target.id === 'dash-sidebar-backdrop') { state.dashSidebarOpen = false; render(); return; }

  const landingPlanBtn = e.target.closest('[data-landing-plan]');
  if (landingPlanBtn) {
    const plan = landingPlanBtn.getAttribute('data-landing-plan');
    if (!['Pro', 'Agency'].includes(plan)) return;
    if (!state.user) {
      state.pendingPlan = plan;
      navigate(`#/signup?plan=${plan}`);
      return;
    }
    if (isDemoUser()) {
      state.pendingPlan = plan;
      state.modal = { type: 'demo-locked', message: `Create a free account first, then complete payment to unlock the ${plan} Plan.` };
      render();
      return;
    }
    const curLevel = (PLAN_RULES[state.user.plan] || PLAN_RULES.Starter).level;
    if (curLevel >= (PLAN_RULES[plan]?.level ?? 0)) {
      showToast(`You are already on the ${state.user.plan} Plan`);
      navigate('#/dashboard');
      return;
    }
    state.modal = { type: 'checkout', plan, cycle: state.annualBilling ? 'annual' : 'monthly', reason: `Complete payment to unlock ${plan} Plan.` };
    navigate('#/dashboard');
    return;
  }

  if (e.target.closest('#dash-home-exit')) {
    e.preventDefault();
    state.dashSidebarOpen = false;
    state.modal = { type: 'confirm-exit' };
    render();
    return;
  }

  if (e.target.closest('#logout-btn') || e.target.closest('#exit-dashboard-btn')) {
    state.dashSidebarOpen = false;
    state.modal = { type: 'confirm-exit' };
    render();
    return;
  }

  if (e.target.closest('#confirm-exit-btn')) {
    await api.auth.logout();
    clearWorkspaceState();
    state.pendingPlan = null;
    state.modal = null;
    showToast('Logged out & exited dashboard');
    navigate('#/');
    return;
  }

  if (e.target.closest('#header-logout-btn') || e.target.closest('#mobile-header-logout-btn')) {
    await api.auth.logout();
    clearWorkspaceState();
    state.pendingPlan = null;
    state.mobileMenuOpen = false;
    showToast('Logged out successfully');
    render();
    return;
  }

  if (e.target.closest('#demo-to-signup-btn') || e.target.closest('#demo-to-signup-btn-banner') || e.target.closest('#modal-demo-to-signup') || e.target.closest('#hero-demo-signup-link')) {
    if (e.target.closest('#hero-demo-signup-link')) e.preventDefault();
    await api.auth.logout();
    clearWorkspaceState();
    state.modal = null;
    const planSuffix = state.pendingPlan ? `?plan=${state.pendingPlan}` : '';
    navigate(`#/signup${planSuffix}`);
    return;
  }

  const demoLockBtn = e.target.closest('[data-demo-locked]');
  if (demoLockBtn) {
    state.modal = { type: 'demo-locked', message: demoLockBtn.getAttribute('data-demo-locked') };
    render();
    return;
  }

  if (e.target.closest('#open-upgrade-btn') || e.target.closest('[data-open-upgrade]')) {
    state.dashSidebarOpen = false;
    if (isDemoUser()) {
      state.modal = { type: 'demo-locked', message: 'Create a free account first before upgrading plans.' };
    } else {
      const reason = e.target.closest('[data-open-upgrade]')?.getAttribute('data-open-upgrade') || 'Choose Pro or Agency to unlock premium integrations.';
      state.modal = { type: 'upgrade', reason };
    }
    render();
    return;
  }

  const openCheckoutBtn = e.target.closest('[data-open-checkout]');
  if (openCheckoutBtn) {
    if (isDemoUser()) {
      state.modal = { type: 'demo-locked', message: 'Demo dashboard is preview-only. Create a free account first before upgrading plans.' };
      render();
      return;
    }
    const targetPlan = openCheckoutBtn.getAttribute('data-open-checkout');
    const curPlan = state.user?.plan || 'Starter';
    const curLevel = (PLAN_RULES[curPlan] || PLAN_RULES.Starter).level;
    const fallbackPlan = curLevel >= 1 ? 'Agency' : 'Pro';
    const plan = ['Pro', 'Agency'].includes(targetPlan) && (PLAN_RULES[targetPlan]?.level ?? 0) > curLevel ? targetPlan : fallbackPlan;
    state.modal = {
      type: 'checkout',
      plan,
      cycle: state.annualBilling ? 'annual' : 'monthly',
      reason: state.modal?.reason || ''
    };
    render();
    return;
  }

  const checkoutPlanBtn = e.target.closest('[data-checkout-plan]');
  if (checkoutPlanBtn && state.modal?.type === 'checkout') {
    state.modal.plan = checkoutPlanBtn.getAttribute('data-checkout-plan');
    render();
    return;
  }

  const checkoutCycleBtn = e.target.closest('[data-checkout-cycle]');
  if (checkoutCycleBtn && state.modal?.type === 'checkout') {
    state.modal.cycle = checkoutCycleBtn.getAttribute('data-checkout-cycle');
    render();
    return;
  }

  if (e.target.closest('#open-add-site-btn')) {
    if (isDemoUser()) {
      state.modal = { type: 'demo-locked', message: 'Demo dashboard is preview-only. Create a free account to add and monitor your websites.' };
    } else {
      state.modal = { type: 'add-site' };
    }
    render();
    return;
  }

  if (e.target.closest('[data-close-modal]') || e.target.id === 'modal-backdrop') {
    state.modal = null;
    render();
    return;
  }

  if (e.target.closest('#run-auto-daily-btn')) {
    if (isDemoUser()) {
      state.modal = { type: 'demo-locked', message: 'Demo dashboard is preview-only. Create a free account to run automated daily scans & auto-solve.' };
      render();
      return;
    }
    state.modal = { type: 'scanning', siteName: 'All Automatic Daily Sites', pct: 10, stageLabel: 'Starting daily automatic scan cycle...' };
    render();
    try {
      const res = await api.sites.runAutomaticCycle({
        forceAll: true,
        onProgress: (st) => {
          state.modal = {
            type: 'scanning',
            siteName: `${st.siteName} (${st.index}/${st.total})`,
            pct: st.pct,
            stageLabel: st.label
          };
          render();
        }
      });
      await refreshWorkspaceData();
      state.modal = null;
      showToast(`Daily Auto-Cycle complete: scanned ${res.scannedCount} site(s), auto-solved ${res.autoSolvedCount} issue(s)`);
      render();
    } catch (err) {
      state.modal = null;
      handleActionError(err);
    }
    return;
  }

  if (e.target.closest('#autosolve-all-btn')) {
    try {
      const res = await api.issues.autoSolveAll();
      await refreshWorkspaceData();
      showToast(`Auto-Solved ${res.solvedCount} open issue(s)`);
      render();
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  const toggleModeBtn = e.target.closest('[data-toggle-mode]');
  if (toggleModeBtn) {
    const id = toggleModeBtn.getAttribute('data-toggle-mode');
    const site = state.sites.find((s) => s.id === id);
    if (!site) return;
    const nextMode = site.mode === 'automatic' ? 'manual' : 'automatic';
    try {
      await api.sites.updateSettings(id, {
        mode: nextMode,
        schedule: nextMode === 'automatic' ? (site.schedule || 'Daily') : site.schedule,
        autoSolve: nextMode === 'automatic'
      });
      await refreshWorkspaceData();
      showToast(`${site.name} switched to ${nextMode === 'automatic' ? 'Automatic Daily + Auto-Solve' : 'Manual'} mode`);
      render();
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  const autoSolveBtn = e.target.closest('[data-autosolve-issue]');
  if (autoSolveBtn) {
    const id = autoSolveBtn.getAttribute('data-autosolve-issue');
    try {
      await api.issues.autoSolve(id);
      await refreshWorkspaceData();
      showToast('Issue auto-solved & patch applied');
      render();
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  if (e.target.closest('#modal-autosolve-issue')) {
    const id = e.target.closest('#modal-autosolve-issue').getAttribute('data-id');
    try {
      await api.issues.autoSolve(id);
      await refreshWorkspaceData();
      state.modal = null;
      showToast('Issue auto-solved & patch applied');
      render();
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  const scanBtn = e.target.closest('[data-scan-site]');
  if (scanBtn) {
    if (isDemoUser()) {
      state.modal = { type: 'demo-locked', message: 'Demo dashboard is preview-only. Create a free account to scan websites.' };
      render();
      return;
    }
    const siteId = scanBtn.getAttribute('data-scan-site');
    const site = state.sites.find((s) => s.id === siteId);
    if (!site) return;
    state.modal = { type: 'scanning', siteName: site.name, pct: 10, stageLabel: 'Starting monitor...' };
    render();
    try {
      const res = await api.sites.runScan(siteId, (st) => {
        state.modal = { type: 'scanning', siteName: site.name, pct: st.pct, stageLabel: st.label };
        render();
      }, { trigger: 'manual' });
      await refreshWorkspaceData();
      state.modal = null;
      const solvedPart = res.scan.autoSolvedCount ? `, ${res.scan.autoSolvedCount} auto-solved` : '';
      showToast(`Scan complete for ${site.name}: ${res.issues.length} issue(s) found${solvedPart}`);
      render();
    } catch (err) {
      state.modal = null;
      handleActionError(err);
    }
    return;
  }

  const toggleSiteBtn = e.target.closest('[data-toggle-site]');
  if (toggleSiteBtn) {
    const id = toggleSiteBtn.getAttribute('data-toggle-site');
    try {
      const updated = await api.sites.toggleActive(id);
      await refreshWorkspaceData();
      showToast(`${updated.name} ${updated.active ? 'resumed' : 'paused'}`);
      render();
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  const delSiteBtn = e.target.closest('[data-delete-site]');
  if (delSiteBtn) {
    const id = delSiteBtn.getAttribute('data-delete-site');
    try {
      await api.sites.remove(id);
      await refreshWorkspaceData();
      showToast('Website removed from monitoring');
      render();
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  const inspectBtn = e.target.closest('[data-inspect-issue]');
  if (inspectBtn) {
    state.modal = { type: 'issue', issueId: inspectBtn.getAttribute('data-inspect-issue') };
    render();
    return;
  }

  const resolveBtn = e.target.closest('[data-resolve-issue]');
  if (resolveBtn) {
    const id = resolveBtn.getAttribute('data-resolve-issue');
    const iss = state.issues.find((x) => x.id === id);
    if (!iss) return;
    const nextStatus = iss.status === 'resolved' ? 'open' : 'resolved';
    try {
      await api.issues.update(id, { status: nextStatus });
      await refreshWorkspaceData();
      showToast(`Issue marked ${nextStatus}`);
      render();
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  if (e.target.closest('#modal-save-issue')) {
    const id = e.target.closest('#modal-save-issue').getAttribute('data-id');
    const assignee = document.getElementById('modal-assignee').value;
    const status = document.getElementById('modal-status').value;
    try {
      await api.issues.update(id, { assignee, status });
      await refreshWorkspaceData();
      state.modal = null;
      showToast('Issue updated');
      render();
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  if (e.target.closest('#modal-delete-issue')) {
    const id = e.target.closest('#modal-delete-issue').getAttribute('data-id');
    try {
      await api.issues.remove(id);
      await refreshWorkspaceData();
      state.modal = null;
      showToast('Issue deleted');
      render();
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  if (e.target.closest('#modal-push-issue')) {
    const id = e.target.closest('#modal-push-issue').getAttribute('data-id');
    const iss = state.issues.find((x) => x.id === id);
    const firstInteg = state.integrations[0];
    if (iss && firstInteg) {
      try {
        const res = await api.integrations.dispatchIssue(firstInteg.provider, iss);
        await refreshWorkspaceData();
        showToast(`Pushed to ${firstInteg.provider}: ${res.deliveryNote}`);
        render();
      } catch (err) {
        handleActionError(err);
      }
    }
    return;
  }

  const intFilterBtn = e.target.closest('[data-int-filter]');
  if (intFilterBtn) {
    state.integrationCat = intFilterBtn.getAttribute('data-int-filter');
    render();
    return;
  }

  const openIntegBtn = e.target.closest('[data-open-integ]');
  if (openIntegBtn) {
    state.modal = { type: 'integration', providerId: openIntegBtn.getAttribute('data-open-integ') };
    render();
    return;
  }

  const testIntegBtn = e.target.closest('[data-test-integ]');
  if (testIntegBtn) {
    const providerId = testIntegBtn.getAttribute('data-test-integ');
    try {
      const res = await api.integrations.test(providerId);
      await refreshWorkspaceData();
      showToast(`Test sent (${providerId}): ${res.deliveryNote}`);
      render();
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  const discIntegBtn = e.target.closest('[data-disconnect-integ]');
  if (discIntegBtn) {
    const providerId = discIntegBtn.getAttribute('data-disconnect-integ');
    try {
      await api.integrations.disconnect(providerId);
      await refreshWorkspaceData();
      showToast(`Disconnected ${providerId}`);
      render();
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  if (e.target.closest('#fill-local-sink-btn')) {
    const wh = document.getElementById('integ-field-webhookUrl');
    if (wh) wh.value = 'http://127.0.0.1:4174/api/webhooks/sink';
    const inputs = document.querySelectorAll('#integ-config-form input[type="text"]');
    inputs.forEach((inp) => {
      if (!inp.value && inp.id !== 'integ-field-webhookUrl') {
        inp.value = inp.placeholder || 'demo';
      }
    });
    return;
  }

  if (e.target.closest('#export-json-btn')) {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), sites: state.sites, scans: state.scans, issues: state.issues }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sitepulse-report-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported JSON report');
    return;
  }

  if (e.target.closest('#export-csv-btn')) {
    const headers = ['Site', 'URL', 'Status', 'Pages', 'ResponseMs', 'HealthScore', 'IssuesFound', 'Timestamp'];
    const rows = state.scans.map((s) => [s.siteName, s.siteUrl, s.status, s.pagesScanned, s.responseMs, s.healthScore, s.issuesFound, s.createdAt]);
    const csv = [headers, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sitepulse-scans-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported CSV report');
    return;
  }
});

async function runWebsiteScanInWorkspace(normalizedUrl, onProgress) {
  const existing = (await api.sites.list()).find((s) => s.url === normalizedUrl);
  const site =
    existing ||
    (await api.sites.create({
      url: normalizedUrl,
      mode: 'automatic',
      schedule: 'Daily',
      autoSolve: true,
      checks: ['accessibility', 'links', 'content', 'performance']
    }));
  const result = await api.sites.runScan(site.id, onProgress, {
    trigger: 'manual',
    autoSolve: site.autoSolve
  });
  await refreshWorkspaceData();
  return { site, result };
}

document.addEventListener('submit', async (e) => {
  if (e.target.id === 'hero-scan-form') {
    e.preventDefault();
    const raw = document.getElementById('hero-url-input').value;
    const normalized = normalizeUrl(raw);
    if (!normalized) {
      showToast('Please enter a valid URL (e.g. https://example.com)', 'error');
      return;
    }
    state.heroDemo.url = normalized;

    if (!state.user) {
      state.pendingScanUrl = normalized;
      state.redirectAfterAuth = '#/sites';
      showToast('Log in or create a free Starter account first to scan websites', 'info');
      navigate('#/login');
      return;
    }

    if (isDemoUser()) {
      state.pendingScanUrl = normalized;
      state.modal = {
        type: 'demo-locked',
        message: 'Demo dashboard is preview-only. Create a free Starter account first to scan websites.'
      };
      render();
      return;
    }

    state.heroDemo.scanning = true;
    state.heroDemo.progress = 10;
    state.heroDemo.stageLabel = 'Starting workspace scan...';
    render();

    try {
      const { result } = await runWebsiteScanInWorkspace(normalized, (st) => {
        state.heroDemo.progress = st.pct;
        state.heroDemo.stageLabel = st.label;
        render();
      });
      state.heroDemo.scanning = false;
      state.heroDemo.result = result;
      showToast(`Scan complete (${state.user.plan} Plan): ${result.issues.length} issue(s) found`);
      render();
    } catch (err) {
      state.heroDemo.scanning = false;
      render();
      handleActionError(err);
    }
    return;
  }

  if (e.target.id === 'auth-form') {
    e.preventDefault();
    const mode = e.target.getAttribute('data-mode');
    const banner = document.getElementById('auth-error-banner');
    banner.hidden = true;
    ['err-name', 'err-email', 'err-password', 'err-confirm'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = '';
    });

    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;

    let hasErr = false;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      document.getElementById('err-email').textContent = 'Enter a valid email address.';
      hasErr = true;
    }

    if (mode === 'signup') {
      const name = document.getElementById('auth-name').value.trim();
      const confirm = document.getElementById('auth-confirm').value;
      if (!name) {
        document.getElementById('err-name').textContent = 'Full name is required.';
        hasErr = true;
      }
      if (password.length < 8) {
        document.getElementById('err-password').textContent = 'Password must be at least 8 characters.';
        hasErr = true;
      }
      if (password !== confirm) {
        document.getElementById('err-confirm').textContent = 'Passwords do not match.';
        hasErr = true;
      }
      if (hasErr) return;

      try {
        const user = await api.auth.signup({ name, email, password });
        await completeAuthRedirect(user, true, 'Email');
      } catch (err) {
        banner.textContent = err.message;
        banner.hidden = false;
      }
    } else {
      if (!password) {
        document.getElementById('err-password').textContent = 'Password is required.';
        hasErr = true;
      }
      if (hasErr) return;

      try {
        const user = await api.auth.login({ email, password });
        await completeAuthRedirect(user, false, 'Email');
      } catch (err) {
        banner.textContent = err.message;
        banner.hidden = false;
      }
    }
    return;
  }

  if (e.target.id === 'oauth-continue-form') {
    e.preventDefault();
    const errEl = document.getElementById('oauth-modal-error');
    if (errEl) {
      errEl.hidden = true;
      errEl.textContent = '';
    }
    const provider = e.target.getAttribute('data-provider');
    const mode = e.target.getAttribute('data-mode') || 'login';
    const name = (document.getElementById('oauth-name')?.value || '').trim();
    const email = (document.getElementById('oauth-email')?.value || '').trim();
    const handle = (document.getElementById('oauth-handle')?.value || '').trim();
    try {
      const res = await api.auth.oauthContinue({ provider, mode, name, email, handle });
      await completeAuthRedirect(res.user, res.isNew, provider === 'github' ? 'GitHub' : 'Google');
    } catch (err) {
      if (errEl) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      } else {
        handleActionError(err);
      }
    }
    return;
  }

  if (e.target.id === 'add-site-form') {
    e.preventDefault();
    const url = document.getElementById('new-site-url').value;
    const name = document.getElementById('new-site-name').value;
    const mode = document.getElementById('new-site-mode').value;
    const schedule = document.getElementById('new-site-schedule').value;
    const autoSolve = document.getElementById('new-site-autosolve').checked;
    const checks = Array.from(e.target.querySelectorAll('input[name="checks"]:checked')).map((c) => c.value);

    try {
      const site = await api.sites.create({ name, url, mode, schedule, autoSolve, checks });
      await refreshWorkspaceData();
      state.modal = null;
      showToast(`Added ${site.name} (${site.mode === 'automatic' ? 'Automatic Daily' : 'Manual'})`);
      navigate('#/sites');
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  if (e.target.id === 'profile-form') {
    e.preventDefault();
    try {
      state.user = await api.auth.updateProfile({ name: document.getElementById('prof-name').value });
      showToast('Profile saved');
      render();
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  if (e.target.id === 'backend-cfg-form') {
    e.preventDefault();
    if (isDemoUser()) {
      state.modal = { type: 'demo-locked', message: 'Demo dashboard is preview-only. Create a free account to change backend settings.' };
      render();
      return;
    }
    const mode = document.getElementById('cfg-mode').value;
    const baseUrl = document.getElementById('cfg-url').value;
    saveBackendConfig({ mode, baseUrl });
    showToast(`Switched API adapter to ${mode} mode`);
    render();
    return;
  }

  if (e.target.id === 'checkout-payment-form') {
    e.preventDefault();
    const errEl = document.getElementById('checkout-error');
    if (errEl) {
      errEl.hidden = true;
      errEl.textContent = '';
    }
    const plan = e.target.getAttribute('data-plan');
    const cycle = e.target.getAttribute('data-cycle') || 'monthly';
    const holderName = document.getElementById('pay-holder').value;
    const cardNumber = document.getElementById('pay-card').value;
    const expiry = document.getElementById('pay-expiry').value;
    const cvc = document.getElementById('pay-cvc').value;

    try {
      const result = await api.billing.checkout({
        plan,
        cycle,
        payment: { holderName, cardNumber, expiry, cvc }
      });
      if (result.redirectCheckoutUrl) {
        showToast(`Opening Lemon Squeezy checkout for ${plan} Plan...`, 'info');
        window.open(result.redirectCheckoutUrl, '_blank', 'noopener');
        return;
      }
      state.user = result.user;
      await refreshWorkspaceData();
      state.modal = null;
      showToast(`Payment confirmed (${result.invoice.id}) — ${plan} Plan unlocked!`);
      render();
    } catch (err) {
      if (errEl) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      } else {
        handleActionError(err);
      }
    }
    return;
  }

  if (e.target.id === 'integ-config-form') {
    e.preventDefault();
    const providerId = e.target.getAttribute('data-provider');
    const autoSync = document.getElementById('integ-autosync').checked;
    const config = {};
    e.target.querySelectorAll('input[name]').forEach((inp) => {
      config[inp.name] = inp.value;
    });
    try {
      await api.integrations.save(providerId, { config, autoSync });
      await refreshWorkspaceData();
      state.modal = null;
      showToast(`Connected ${providerId} integration`);
      render();
    } catch (err) {
      handleActionError(err);
    }
    return;
  }

  if (e.target.id === 'settings-license-form' || e.target.id === 'modal-license-form') {
    e.preventDefault();
    const input = e.target.id === 'modal-license-form'
      ? document.getElementById('modal-ls-key')
      : document.getElementById('settings-ls-key');
    const key = (input?.value || '').trim();
    try {
      const res = await api.billing.activateLicense(key);
      state.user = res.user;
      await refreshWorkspaceData();
      state.modal = null;
      showToast(`Lemon Squeezy key activated — ${res.user.plan} Plan unlocked!`);
      render();
    } catch (err) {
      const errEl = document.getElementById('checkout-error');
      if (e.target.id === 'modal-license-form' && errEl) {
        errEl.textContent = err.message;
        errEl.hidden = false;
      } else {
        handleActionError(err);
      }
    }
  }
});

const OAUTH_CTX_KEY = 'sitepulse_oauth_ctx_v1';

function saveOAuthContext(extra = {}) {
  try {
    sessionStorage.setItem(OAUTH_CTX_KEY, JSON.stringify({
      pendingScanUrl: state.pendingScanUrl,
      pendingPlan: state.pendingPlan,
      redirectAfterAuth: state.redirectAfterAuth,
      ...extra
    }));
  } catch {
    // Ignore storage restriction
  }
}

function popOAuthContext() {
  try {
    const raw = sessionStorage.getItem(OAUTH_CTX_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(OAUTH_CTX_KEY);
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function consumeOAuthReturn() {
  const hash = window.location.hash || '';
  if (!hash || hash.startsWith('#/')) return false;
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const oauthErr = params.get('oauth_error');
  const authToken = params.get('auth_token');
  const accessToken = params.get('access_token');

  if (!oauthErr && !authToken && !accessToken) return false;

  const ctx = popOAuthContext();
  if (ctx) {
    if (ctx.pendingScanUrl) state.pendingScanUrl = ctx.pendingScanUrl;
    if (ctx.pendingPlan) state.pendingPlan = ctx.pendingPlan;
    if (ctx.redirectAfterAuth) state.redirectAfterAuth = ctx.redirectAfterAuth;
  }

  try {
    if (oauthErr) {
      history.replaceState(null, '', `${window.location.pathname}#/login`);
      showToast(oauthErr, 'error');
      return false;
    }

    if (authToken) {
      const user = await api.auth.completeRemoteToken(authToken);
      const prov = params.get('oauth_provider') === 'github' ? 'GitHub' : 'Google';
      const isNew = params.get('oauth_new') === '1';
      history.replaceState(null, '', `${window.location.pathname}#/dashboard`);
      await completeAuthRedirect(user, isNew, prov);
      return true;
    }

    if (accessToken) {
      const returnedState = params.get('state') || '';
      if (!ctx || !ctx.googleNonce || ctx.googleNonce !== returnedState) {
        throw new Error('Google sign-in state mismatch. Please try again.');
      }
      const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      const profile = await res.json();
      if (!res.ok || !profile.email) {
        throw new Error('Could not read your Google account email.');
      }
      const authRes = await api.auth.oauthContinue({
        provider: 'google',
        mode: ctx.mode || 'login',
        name: profile.name || profile.given_name || profile.email.split('@')[0],
        email: profile.email
      });
      history.replaceState(null, '', `${window.location.pathname}#/dashboard`);
      await completeAuthRedirect(authRes.user, authRes.isNew, 'Google');
      return true;
    }
  } catch (err) {
    history.replaceState(null, '', `${window.location.pathname}#/login`);
    showToast(err.message || 'OAuth login failed.', 'error');
  }
  return false;
}

window.addEventListener('hashchange', handleRoute);
setInterval(runDueAutoCycleSilently, 30000);
(async () => {
  await autoDetectRemoteBackend();
  const handledOAuth = await consumeOAuthReturn();
  if (!handledOAuth) {
    state.user = await api.auth.refreshMe();
    handleRoute();
  }
})();
