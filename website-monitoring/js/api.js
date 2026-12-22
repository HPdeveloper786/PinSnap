import { runLocalScanSimulation, normalizeUrl, extractDomainName, computeNextScanAt, getSuggestedAutoFix, enrichIssueDiagnostics } from './scanner.js';

/**
 * Backend-ready API client for SitePulse Website Monitoring.
 * - Default mode: 'local' (stores auth, sites, scans, issues in localStorage).
 * - Future backend mode: 'remote' (calls REST endpoints at config.baseUrl).
 */

const KEYS = {
  USERS: 'sitepulse_users_v1',
  SESSION: 'sitepulse_session_v1',
  DATA: 'sitepulse_data_v1',
  BACKEND_CFG: 'sitepulse_backend_cfg_v1'
};

const SUITE_MON = (typeof window !== 'undefined' && window.PINSNAP_SUITE_CONFIG?.monitoring) || null;

// Strict Lemon Squeezy config for Website Monitoring ONLY (separate from PinSnap & AuditSnap)
export const MONITORING_LS_CONFIG = {
  storeId: String(SUITE_MON?.pro?.storeId || SUITE_MON?.agency?.storeId || '').trim(),
  checkoutUrls: {
    Pro: String(SUITE_MON?.pro?.checkoutUrl || '').trim(),
    Agency: String(SUITE_MON?.agency?.checkoutUrl || '').trim()
  },
  variantIds: {
    Pro: String(SUITE_MON?.pro?.variantId || 'YOUR_MONITORING_PRO_VARIANT_ID').trim(),
    Agency: String(SUITE_MON?.agency?.variantId || 'YOUR_MONITORING_AGENCY_VARIANT_ID').trim()
  },
  // Map ONLY Website Monitoring Lemon Squeezy numeric Product IDs here:
  productPlans: {
    [String(SUITE_MON?.pro?.productId || 'YOUR_MONITORING_PRO_PRODUCT_ID').trim()]: 'Pro',
    [String(SUITE_MON?.agency?.productId || 'YOUR_MONITORING_AGENCY_PRODUCT_ID').trim()]: 'Agency'
  }
};

function isNonPlaceholderId(v) {
  const s = String(v || '').trim();
  return Boolean(s && !/^YOUR_/i.test(s));
}

function isNonPlaceholderCheckoutUrl(u) {
  const s = String(u || '').trim();
  return Boolean(s && !/YOUR_/i.test(s) && !/^https?:\/\/app\.lemonsqueezy\.com\/?$/i.test(s));
}

export function getMonitoringMissingLsFields(plan = 'Pro') {
  const target = plan === 'Agency' ? 'Agency' : 'Pro';
  const missing = [];
  if (!isNonPlaceholderId(MONITORING_LS_CONFIG.storeId)) missing.push('Store ID');
  const hasProductId = Object.entries(MONITORING_LS_CONFIG.productPlans || {}).some(([pid, p]) => p === target && isNonPlaceholderId(pid));
  if (!hasProductId) missing.push(`${target} Product ID`);
  if (!isNonPlaceholderId(MONITORING_LS_CONFIG.variantIds?.[target])) missing.push(`${target} Variant ID`);
  if (!isNonPlaceholderCheckoutUrl(MONITORING_LS_CONFIG.checkoutUrls?.[target])) missing.push(`${target} Checkout URL`);
  return missing;
}

export function isMonitoringCheckoutConfigured(plan = 'Pro') {
  return getMonitoringMissingLsFields(plan).length === 0;
}

export const PLAN_RULES = {
  Demo: { level: -1, maxSites: 3, label: 'Demo (Preview Only)' },
  Starter: { level: 0, maxSites: SUITE_MON?.starter?.maxSites ?? 3, freePagesPerScan: SUITE_MON?.starter?.freePagesPerScan ?? 10, label: 'Starter (Free)' },
  Pro: { level: 1, maxSites: SUITE_MON?.pro?.maxSites ?? 25, label: 'Pro Plan' },
  Agency: { level: 2, maxSites: SUITE_MON?.agency?.maxSites ?? Infinity, label: 'Agency Plan' }
};

export const PLAN_PRICING = {
  Starter: { monthly: 0, annual: 0, annualTotal: 0 },
  Pro: { monthly: SUITE_MON?.pro?.monthly ?? 29, annual: SUITE_MON?.pro?.annual ?? 23, annualTotal: SUITE_MON?.pro?.annualTotal ?? 276 },
  Agency: { monthly: SUITE_MON?.agency?.monthly ?? 79, annual: SUITE_MON?.agency?.annual ?? 63, annualTotal: SUITE_MON?.agency?.annualTotal ?? 756 }
};

export function canAccessTier(userPlan, requiredTier) {
  const tierLevel = { free: 0, pro: 1, agency: 2 }[requiredTier] ?? 0;
  const userLevel = (PLAN_RULES[userPlan] || PLAN_RULES.Starter).level;
  return userLevel >= tierLevel;
}

function luhnCheck(digits) {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (shouldDouble) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function detectCardBrand(digits) {
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'Amex';
  if (/^6(?:011|5)/.test(digits)) return 'Discover';
  return 'Card';
}

export function validatePaymentDetails({ holderName, cardNumber, expiry, cvc } = {}) {
  const cleanHolder = String(holderName || '').trim();
  if (cleanHolder.length < 2) {
    throw new Error('Payment required: enter the cardholder full name.');
  }

  const digits = String(cardNumber || '').replace(/[\s-]+/g, '');
  if (!/^\d{13,19}$/.test(digits) || /^(\d)\1+$/.test(digits) || !luhnCheck(digits)) {
    throw new Error('Payment declined: enter a valid credit or debit card number.');
  }

  const expMatch = String(expiry || '').trim().match(/^(0[1-9]|1[0-2])\s*\/\s*(\d{2}|\d{4})$/);
  if (!expMatch) {
    throw new Error('Payment declined: enter card expiry in MM/YY format.');
  }
  const expMonth = Number(expMatch[1]);
  const rawYear = Number(expMatch[2]);
  const expYear = expMatch[2].length === 2 ? 2000 + rawYear : rawYear;
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;
  if (expYear < curYear || (expYear === curYear && expMonth < curMonth)) {
    throw new Error('Payment declined: card is expired.');
  }

  const cleanCvc = String(cvc || '').trim();
  if (!/^\d{3,4}$/.test(cleanCvc)) {
    throw new Error('Payment declined: enter a valid 3 or 4 digit CVC.');
  }

  return {
    holderName: cleanHolder,
    digits,
    last4: digits.slice(-4),
    brand: detectCardBrand(digits),
    expMonth,
    expYear
  };
}

export const INTEGRATION_PROVIDERS = [
  { id: 'slack', name: 'Slack', category: 'alerts', tier: 'free', tierLabel: 'Starter (Free)', short: 'S', desc: 'Instant Block Kit alerts when scheduled scans detect or verify resolved issues.', fields: [{ key: 'channel', label: 'Slack Channel (Label)', placeholder: '#site-monitoring', sensitive: false, required: false, type: 'text' }, { key: 'webhookUrl', label: 'Incoming Webhook URL', placeholder: 'https://hooks.slack.com/services/...', sensitive: true, required: true, type: 'url' }] },
  { id: 'webhook', name: 'Custom Webhook', category: 'alerts', tier: 'free', tierLabel: 'Starter (Free)', short: 'WH', desc: 'HMAC-SHA256 signed JSON webhook events to any public HTTPS endpoint, SIEM, or listener.', fields: [{ key: 'webhookUrl', label: 'Endpoint URL (HTTPS)', placeholder: 'https://your-server.com/webhooks/detectbug', sensitive: true, required: true, type: 'url' }, { key: 'signingSecret', label: 'Webhook Signing Secret (HMAC-SHA256)', placeholder: 'whsec_... (optional)', sensitive: true, required: false, type: 'password' }] },
  { id: 'github', name: 'GitHub Issues', category: 'dev', tier: 'pro', tierLabel: 'Pro', short: 'GH', desc: 'Create GitHub Issues via REST API with selector traces, severity labels & diagnostics.', fields: [{ key: 'repo', label: 'Repository (owner/repo)', placeholder: 'acme/website', sensitive: false, required: true, type: 'text' }, { key: 'apiToken', label: 'GitHub Personal Access Token (Issues R/W)', placeholder: 'github_pat_... or ghp_...', sensitive: true, required: true, type: 'password' }] },
  { id: 'linear', name: 'Linear', category: 'dev', tier: 'pro', tierLabel: 'Pro', short: 'L', desc: 'Route diagnosed accessibility and broken-link bugs straight to Linear via GraphQL API.', fields: [{ key: 'teamId', label: 'Team Key or ID', placeholder: 'ENG', sensitive: false, required: true, type: 'text' }, { key: 'apiKey', label: 'Linear Personal API Key', placeholder: 'lin_api_...', sensitive: true, required: true, type: 'password' }] },
  { id: 'notion', name: 'Notion', category: 'alerts', tier: 'pro', tierLabel: 'Pro', short: 'N', desc: 'Sync diagnosed monitoring issues into a Notion database via the Notion REST API.', fields: [{ key: 'databaseId', label: 'Notion Database ID', placeholder: 'a1b2c3d4e5f6...', sensitive: false, required: true, type: 'text' }, { key: 'apiToken', label: 'Notion Internal Integration Secret', placeholder: 'ntn_... or secret_...', sensitive: true, required: true, type: 'password' }] },
  { id: 'trello', name: 'Trello', category: 'pm', tier: 'pro', tierLabel: 'Pro', short: 'T', desc: 'Push visual bug and accessibility cards straight to a Trello Board List via REST API.', fields: [{ key: 'listId', label: 'Trello Board List ID', placeholder: '65a1f2b3c4d5...', sensitive: false, required: true, type: 'text' }, { key: 'apiKey', label: 'Trello API Key', placeholder: '32-char Trello Key', sensitive: true, required: true, type: 'password' }, { key: 'apiToken', label: 'Trello API Token', placeholder: 'Trello OAuth / User Token', sensitive: true, required: true, type: 'password' }] },
  { id: 'jira', name: 'Jira', category: 'dev', tier: 'agency', tierLabel: 'Agency', short: 'J', desc: 'Create Jira Cloud bug tickets directly via Atlassian REST API v3 with ADF diagnostics.', fields: [{ key: 'domain', label: 'Jira Cloud Domain', placeholder: 'yourteam.atlassian.net', sensitive: false, required: true, type: 'text' }, { key: 'projectKey', label: 'Project Key', placeholder: 'WEB', sensitive: false, required: true, type: 'text' }, { key: 'email', label: 'Atlassian Account Email', placeholder: 'dev@agency.com', sensitive: false, required: true, type: 'email' }, { key: 'apiToken', label: 'Atlassian API Token', placeholder: 'ATATT3xFfGF0...', sensitive: true, required: true, type: 'password' }] },
  { id: 'clickup', name: 'ClickUp', category: 'pm', tier: 'agency', tierLabel: 'Agency', short: 'C', desc: 'Create client website tasks directly inside your ClickUp List via ClickUp API v2.', fields: [{ key: 'listId', label: 'ClickUp List ID', placeholder: '901204451', sensitive: false, required: true, type: 'text' }, { key: 'apiToken', label: 'ClickUp Personal API Token', placeholder: 'pk_...', sensitive: true, required: true, type: 'password' }] },
  { id: 'asana', name: 'Asana', category: 'pm', tier: 'agency', tierLabel: 'Agency', short: 'A', desc: 'Create website maintenance and bug remediation tasks directly in an Asana Project.', fields: [{ key: 'projectId', label: 'Asana Project GID', placeholder: '1204882910', sensitive: false, required: true, type: 'text' }, { key: 'apiToken', label: 'Asana Personal Access Token', placeholder: '1/120... or 2/...', sensitive: true, required: true, type: 'password' }] }
];

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

async function hashPassword(password) {
  if (window.crypto && window.crypto.subtle) {
    const enc = new TextEncoder().encode('sitepulse_salt:' + password);
    const buf = await window.crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Safe deterministic fallback if crypto.subtle is unavailable on file://
  let h = 0x811c9dc5;
  const s = 'sitepulse_salt:' + password;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return 'fb_' + (h >>> 0).toString(16);
}

function getRuntimeSiteConfig() {
  const w = typeof window !== 'undefined' ? window.MONITORING_CONFIG : null;
  return {
    apiMode: w?.apiMode || 'auto',
    apiBaseUrl: String(w?.apiBaseUrl || '/api').trim().replace(/\/+$/, '') || '/api'
  };
}

function defaultBackendConfig() {
  const rt = getRuntimeSiteConfig();
  return {
    mode: rt.apiMode === 'remote' ? 'remote' : 'local',
    baseUrl: rt.apiBaseUrl
  };
}

export function getBackendConfig() {
  return { ...defaultBackendConfig(), ...readJson(KEYS.BACKEND_CFG, {}) };
}

export function saveBackendConfig(cfg) {
  const rt = getRuntimeSiteConfig();
  const next = {
    mode: cfg.mode === 'remote' ? 'remote' : 'local',
    baseUrl: String(cfg.baseUrl || '').trim().replace(/\/+$/, '') || rt.apiBaseUrl,
    engine: cfg.engine || (cfg.mode === 'remote' ? 'remote-api' : 'browser-preview'),
    browserChecksAvailable: Boolean(cfg.browserChecksAvailable),
    override: Boolean(cfg.override)
  };
  writeJson(KEYS.BACKEND_CFG, next);
  return next;
}

async function probeJsonWithTimeout(url, ms = 1500) {
  try {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
    const res = await fetch(url, { signal: ctrl?.signal });
    if (timer) clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
}

export async function autoDetectRemoteBackend() {
  const manual = readJson(KEYS.BACKEND_CFG, null);
  if (manual && manual.override) return getBackendConfig();

  const rt = getRuntimeSiteConfig();
  if (rt.apiMode === 'local') return saveBackendConfig({ mode: 'local', baseUrl: rt.apiBaseUrl });
  if (rt.apiMode === 'remote') return saveBackendConfig({ mode: 'remote', baseUrl: rt.apiBaseUrl });

  const host = window.location.hostname || '';
  if (host.endsWith('.github.io') || window.location.protocol === 'file:') {
    return saveBackendConfig({ mode: 'local', baseUrl: rt.apiBaseUrl });
  }

  const isLoopback = host === '127.0.0.1' || host === 'localhost';
  const health = await probeJsonWithTimeout(`${rt.apiBaseUrl}/health`, 1800);
  if (health && health.ok) {
    let selectedBase = rt.apiBaseUrl;
    let selectedEngine = health.engine || 'remote-api';
    let selectedBrowserChecks = Boolean(health.browserChecksAvailable);

    // Local dev convenience: if Node preview /api lacks OAuth credentials and PHP backend on :8080 has OAuth configured, route to PHP backend automatically.
    if (isLoopback && window.location.port !== '8080' && rt.apiBaseUrl === '/api') {
      const localProvs = await probeJsonWithTimeout(`${rt.apiBaseUrl}/auth/oauth/providers`, 1200);
      if (!localProvs?.google?.configured && !localProvs?.github?.configured) {
        const phpBase = 'http://127.0.0.1:8080/api';
        const [phpHealth, phpProvs] = await Promise.all([
          probeJsonWithTimeout(`${phpBase}/health`, 1200),
          probeJsonWithTimeout(`${phpBase}/auth/oauth/providers`, 1200)
        ]);
        if (phpHealth?.ok && (phpProvs?.google?.configured || phpProvs?.github?.configured)) {
          selectedBase = phpBase;
          selectedEngine = phpHealth.engine || 'php-sqlite';
          selectedBrowserChecks = Boolean(phpHealth.browserChecksAvailable);
        }
      }
    }

    return saveBackendConfig({
      mode: 'remote',
      baseUrl: selectedBase,
      engine: selectedEngine,
      browserChecksAvailable: selectedBrowserChecks
    });
  }

  if (isLoopback && window.location.port !== '8080') {
    const phpBase = 'http://127.0.0.1:8080/api';
    const phpHealth = await probeJsonWithTimeout(`${phpBase}/health`, 1200);
    if (phpHealth && phpHealth.ok) {
      return saveBackendConfig({
        mode: 'remote',
        baseUrl: phpBase,
        engine: phpHealth.engine || 'php-sqlite',
        browserChecksAvailable: Boolean(phpHealth.browserChecksAvailable)
      });
    }
  }

  return saveBackendConfig({ mode: 'local', baseUrl: rt.apiBaseUrl });
}

const QA_CLEANUP_EMAILS = new Set([
  'alex.google.qa@gmail.com',
  'qa.mobile.oauth@gmail.com',
  'alexdevqa@users.noreply.github.com',
  'alexdevqa2@users.noreply.github.com',
  'qa-tester-20261215@example.com'
]);

function purgeQaLeftovers() {
  const users = readJson(KEYS.USERS, []);
  const filtered = users.filter((u) => !QA_CLEANUP_EMAILS.has(String(u.email || '').toLowerCase()));
  if (filtered.length !== users.length) {
    writeJson(KEYS.USERS, filtered);
  }
}

async function ensureSeedData() {
  purgeQaLeftovers();
  const users = readJson(KEYS.USERS, []);
  const existingIdx = users.findIndex((u) => u.email === 'demo@sitepulse.io');
  if (existingIdx === -1) {
    const demoHash = await hashPassword('DemoPass123!');
    const demoUser = {
      id: 'usr_demo_1',
      name: 'Demo Preview',
      email: 'demo@sitepulse.io',
      passwordHash: demoHash,
      plan: 'Demo',
      isDemo: true,
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 12).toISOString()
    };
    users.push(demoUser);
    writeJson(KEYS.USERS, users);
    seedUserWorkspace(demoUser.id);
  } else {
    users[existingIdx].plan = 'Demo';
    users[existingIdx].isDemo = true;
    writeJson(KEYS.USERS, users);
    seedUserWorkspace(users[existingIdx].id);
  }

  // Only seed the isolated read-only demo workspace in Local Preview mode; real signups initialize empty buckets.
}

function seedUserWorkspace(userId) {
  const db = readJson(KEYS.DATA, {});
  if (db[userId]) return;

  const now = Date.now();
  const h = (hrs) => new Date(now - hrs * 3600 * 1000).toISOString();

  db[userId] = {
    sites: [
      {
        id: 'site_1',
        name: 'YourStorefront',
        url: 'https://yourstore.com',
        mode: 'automatic',
        schedule: 'Daily',
        autoSolve: true,
        nextScanAt: computeNextScanAt('Daily', now - 23 * 3600 * 1000),
        checks: ['accessibility', 'links', 'content', 'performance'],
        active: true,
        healthScore: 85,
        uptime: 99.94,
        lastResponseMs: 214,
        lastScanAt: h(1),
        createdAt: h(240)
      },
      {
        id: 'site_2',
        name: 'Marketing Blog',
        url: 'https://blog.yourstore.com',
        mode: 'automatic',
        schedule: 'Daily',
        autoSolve: true,
        nextScanAt: computeNextScanAt('Daily', now - 18 * 3600 * 1000),
        checks: ['links', 'content', 'accessibility'],
        active: true,
        healthScore: 94,
        uptime: 99.99,
        lastResponseMs: 162,
        lastScanAt: h(5),
        createdAt: h(190)
      },
      {
        id: 'site_3',
        name: 'Checkout Portal',
        url: 'https://pay.yourstore.com',
        mode: 'manual',
        schedule: 'Daily',
        autoSolve: false,
        nextScanAt: null,
        checks: ['links', 'performance', 'accessibility'],
        active: true,
        healthScore: 98,
        uptime: 100,
        lastResponseMs: 145,
        lastScanAt: h(18),
        createdAt: h(120)
      }
    ],
    scans: [
      {
        id: 'scan_seed_1',
        siteId: 'site_1',
        siteName: 'YourStorefront',
        siteUrl: 'https://yourstore.com',
        trigger: 'automatic',
        mode: 'automatic',
        status: 'issues_found',
        httpStatus: 200,
        sslValid: true,
        pagesScanned: 18,
        responseMs: 214,
        healthScore: 85,
        issuesFound: 3,
        autoSolvedCount: 0,
        criticalCount: 1,
        createdAt: h(1)
      },
      {
        id: 'scan_seed_2',
        siteId: 'site_2',
        siteName: 'Marketing Blog',
        siteUrl: 'https://blog.yourstore.com',
        trigger: 'automatic',
        mode: 'automatic',
        status: 'issues_found',
        httpStatus: 200,
        sslValid: true,
        pagesScanned: 14,
        responseMs: 162,
        healthScore: 94,
        issuesFound: 1,
        autoSolvedCount: 0,
        criticalCount: 0,
        createdAt: h(5)
      },
      {
        id: 'scan_seed_3',
        siteId: 'site_3',
        siteName: 'Checkout Portal',
        siteUrl: 'https://pay.yourstore.com',
        trigger: 'manual',
        mode: 'manual',
        status: 'passed',
        httpStatus: 200,
        sslValid: true,
        pagesScanned: 9,
        responseMs: 145,
        healthScore: 98,
        issuesFound: 0,
        autoSolvedCount: 0,
        criticalCount: 0,
        createdAt: h(18)
      }
    ],
    issues: [
      {
        id: 'iss_seed_1',
        siteId: 'site_1',
        siteName: 'YourStorefront',
        siteUrl: 'https://yourstore.com',
        scanId: 'scan_seed_1',
        pageUrl: 'https://yourstore.com/',
        category: 'Accessibility',
        severity: 'critical',
        title: 'Low contrast text on hero CTA button',
        description: 'Measured contrast ratio 3.1:1 fails WCAG AA 4.5:1 requirement.',
        selector: 'section.hero a.cta-secondary',
        recommendation: 'Darken text color to #0F172A for clear readability.',
        assignee: 'Design',
        status: 'open',
        detectedAt: h(1)
      },
      {
        id: 'iss_seed_2',
        siteId: 'site_1',
        siteName: 'YourStorefront',
        siteUrl: 'https://yourstore.com',
        scanId: 'scan_seed_1',
        pageUrl: 'https://yourstore.com/catalog',
        category: 'Broken Links',
        severity: 'critical',
        title: 'Broken product link returns HTTP 404',
        description: 'Card button links to /collections/winter-sale which returned 404.',
        selector: '.catalog-grid a[href="/collections/winter-sale"]',
        recommendation: 'Update URL to /collections/seasonal or add a 301 redirect.',
        assignee: 'Dev',
        status: 'in_progress',
        detectedAt: h(1)
      },
      {
        id: 'iss_seed_3',
        siteId: 'site_1',
        siteName: 'YourStorefront',
        siteUrl: 'https://yourstore.com',
        scanId: 'scan_seed_1',
        pageUrl: 'https://yourstore.com/pricing',
        category: 'Accessibility',
        severity: 'warning',
        title: 'Missing alt text on feature image',
        description: 'Image element lacks alt text for screen readers.',
        selector: '.feature-banner img.preview',
        recommendation: 'Add descriptive alt="Automated scan report preview".',
        assignee: 'Content',
        status: 'open',
        detectedAt: h(1)
      },
      {
        id: 'iss_seed_4',
        siteId: 'site_2',
        siteName: 'Marketing Blog',
        siteUrl: 'https://blog.yourstore.com',
        scanId: 'scan_seed_2',
        pageUrl: 'https://blog.yourstore.com/launch',
        category: 'Content & SEO',
        severity: 'warning',
        title: 'Meta description exceeds 165 characters',
        description: 'Search engines may truncate the summary snippet on SERPs.',
        selector: 'head > meta[name="description"]',
        recommendation: 'Trim description to 140–155 characters with primary keyword upfront.',
        assignee: 'Content',
        status: 'open',
        detectedAt: h(5)
      }
    ],
    integrations: [
      {
        provider: 'slack',
        enabled: true,
        autoSync: true,
        config: {
          channel: '#site-monitoring',
          webhookUrl: 'http://127.0.0.1:4174/api/webhooks/sink'
        },
        connectedAt: h(72),
        lastTestedAt: h(1)
      }
    ],
    integrationLogs: [
      {
        id: 'ilog_seed_1',
        provider: 'slack',
        event: 'scan.completed',
        summary: 'YourStorefront: 3 issues detected (Health 85%) -> #site-monitoring',
        status: 'delivered',
        createdAt: h(1)
      }
    ],
    invoices: []
  };

  writeJson(KEYS.DATA, db);
}

function getCurrentSession() {
  return readJson(KEYS.SESSION, null);
}

function assertWritableSession() {
  const s = getCurrentSession();
  if (!s) throw new Error('Please log in first.');
  if (s.user && (s.user.isDemo || s.user.email === 'demo@sitepulse.io' || s.user.plan === 'Demo')) {
    throw new Error('DEMO_READ_ONLY: Demo dashboard is preview-only. Create a free account to use live features.');
  }
  return s;
}

function getUserBucket(userId) {
  const db = readJson(KEYS.DATA, {});
  if (!db[userId]) {
    db[userId] = { sites: [], scans: [], issues: [], integrations: [], integrationLogs: [], invoices: [] };
    writeJson(KEYS.DATA, db);
  }
  const bucket = db[userId];
  let mutated = false;
  if (!Array.isArray(bucket.integrations)) {
    bucket.integrations = userId === 'usr_demo_1'
      ? [{ provider: 'slack', enabled: true, autoSync: true, config: { channel: '#site-monitoring', webhookUrl: 'http://127.0.0.1:4174/api/webhooks/sink' }, connectedAt: new Date().toISOString(), lastTestedAt: new Date().toISOString() }]
      : [];
    mutated = true;
  }
  if (!Array.isArray(bucket.integrationLogs)) {
    bucket.integrationLogs = [];
    mutated = true;
  }
  if (!Array.isArray(bucket.invoices)) {
    bucket.invoices = [];
    mutated = true;
  }
  for (const s of bucket.sites || []) {
    if (!s.mode) {
      s.mode = 'automatic';
      mutated = true;
    }
    if (typeof s.autoSolve !== 'boolean') {
      s.autoSolve = s.mode === 'automatic';
      mutated = true;
    }
    if (s.mode === 'automatic' && !s.nextScanAt) {
      s.nextScanAt = computeNextScanAt(s.schedule || 'Daily');
      mutated = true;
    }
  }
  if (mutated) writeJson(KEYS.DATA, db);
  return { db, bucket };
}

async function remoteRequest(path, options = {}) {
  const cfg = getBackendConfig();
  const session = getCurrentSession();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (session && session.token) {
    headers.Authorization = `Bearer ${session.token}`;
    headers['X-Auth-Token'] = session.token;
  }
  const res = await fetch(`${cfg.baseUrl}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && session) {
    localStorage.removeItem(KEYS.SESSION);
  }
  if (!res.ok) {
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  auth: {
    async signup({ name, email, password, confirmPassword }) {
      const cfg = getBackendConfig();
      if (cfg.mode === 'remote') {
        const data = await remoteRequest('/auth/signup', {
          method: 'POST',
          body: JSON.stringify({ name, email, password, confirmPassword: confirmPassword ?? password })
        });
        if (data.token && data.user && !data.requiresVerification) {
          writeJson(KEYS.SESSION, { user: data.user, token: data.token });
        }
        return data;
      }

      await ensureSeedData();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanName = String(name || '').trim();
      const pass = String(password || '');
      const conf = confirmPassword !== undefined ? String(confirmPassword) : pass;
      if (!cleanName) throw new Error('Full name is required.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new Error('Please enter a valid email address.');
      if (pass.length < 8) throw new Error('Password must be at least 8 characters.');
      if (pass !== conf) throw new Error('Passwords do not match.');

      const users = readJson(KEYS.USERS, []);
      const existing = users.find((u) => u.email === cleanEmail);
      if (existing && existing.emailVerified !== false) {
        throw new Error('An account with this email already exists. Please log in instead.');
      }

      const passwordHash = await hashPassword(pass);
      const verificationCode = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      let user;
      if (existing) {
        existing.name = cleanName;
        existing.passwordHash = passwordHash;
        existing.emailVerified = false;
        existing.verificationCode = verificationCode;
        existing.verificationExpiresAt = expiresAt;
        user = existing;
      } else {
        user = {
          id: 'usr_' + Date.now(),
          name: cleanName,
          email: cleanEmail,
          passwordHash,
          plan: 'Starter',
          emailVerified: false,
          verificationCode,
          verificationExpiresAt: expiresAt,
          createdAt: new Date().toISOString()
        };
        users.push(user);
      }
      writeJson(KEYS.USERS, users);

      const db = readJson(KEYS.DATA, {});
      if (!db[user.id]) {
        db[user.id] = { sites: [], scans: [], issues: [], integrations: [], integrationLogs: [], invoices: [] };
        writeJson(KEYS.DATA, db);
      }

      return {
        requiresVerification: true,
        email: cleanEmail,
        emailDelivery: 'local_preview',
        devVerificationCode: verificationCode,
        message: `Local preview verification code: ${verificationCode}. Live email delivery requires the DetectBug backend.`
      };
    },

    async verifyEmail({ email, code }) {
      const cfg = getBackendConfig();
      if (cfg.mode === 'remote') {
        const data = await remoteRequest('/auth/verify-email', {
          method: 'POST',
          body: JSON.stringify({ email, code })
        });
        writeJson(KEYS.SESSION, { user: data.user, token: data.token });
        return data.user;
      }

      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanCode = String(code || '').trim();
      const users = readJson(KEYS.USERS, []);
      const found = users.find((u) => u.email === cleanEmail);
      if (!found) throw new Error('Account not found.');
      if (found.emailVerified !== false) {
        const safe = { id: found.id, name: found.name, email: found.email, plan: found.plan || 'Starter', emailVerified: true, isDemo: false, createdAt: found.createdAt };
        writeJson(KEYS.SESSION, { user: safe, token: 'local_' + found.id });
        return safe;
      }
      if (!found.verificationCode || found.verificationCode !== cleanCode) {
        throw new Error('Invalid verification code.');
      }
      found.emailVerified = true;
      delete found.verificationCode;
      delete found.verificationExpiresAt;
      writeJson(KEYS.USERS, users);
      const safe = { id: found.id, name: found.name, email: found.email, plan: found.plan || 'Starter', emailVerified: true, isDemo: false, createdAt: found.createdAt };
      writeJson(KEYS.SESSION, { user: safe, token: 'local_' + found.id });
      return safe;
    },

    async resendVerification(email) {
      const cfg = getBackendConfig();
      if (cfg.mode === 'remote') {
        return remoteRequest('/auth/resend-verification', {
          method: 'POST',
          body: JSON.stringify({ email })
        });
      }
      const cleanEmail = String(email || '').trim().toLowerCase();
      const users = readJson(KEYS.USERS, []);
      const found = users.find((u) => u.email === cleanEmail);
      if (!found) throw new Error('Account not found.');
      const code = String(Math.floor(100000 + Math.random() * 900000));
      found.verificationCode = code;
      writeJson(KEYS.USERS, users);
      return { ok: true, emailDelivery: 'local_preview', devVerificationCode: code, message: `Verification code refreshed (${code}).` };
    },

    async forgotPassword(email) {
      const cfg = getBackendConfig();
      if (cfg.mode === 'remote') {
        return remoteRequest('/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email })
        });
      }
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new Error('Enter a valid email address.');
      const users = readJson(KEYS.USERS, []);
      const found = users.find((u) => u.email === cleanEmail && !u.isDemo);
      if (!found) {
        return { ok: true, emailDelivery: 'local_preview', message: 'If an account matches that email, reset instructions have been prepared.' };
      }
      const token = Math.random().toString(16).slice(2, 10).toUpperCase();
      found.resetToken = token;
      writeJson(KEYS.USERS, users);
      return { ok: true, emailDelivery: 'local_preview', devResetToken: token, message: `Local preview reset code: ${token}` };
    },

    async resetPassword({ email, token, newPassword, confirmPassword }) {
      const cfg = getBackendConfig();
      if (cfg.mode === 'remote') {
        return remoteRequest('/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ email, token, newPassword, confirmPassword })
        });
      }
      const cleanEmail = String(email || '').trim().toLowerCase();
      const pass = String(newPassword || '');
      if (pass.length < 8) throw new Error('New password must be at least 8 characters.');
      if (confirmPassword !== undefined && pass !== String(confirmPassword)) throw new Error('Passwords do not match.');
      const users = readJson(KEYS.USERS, []);
      const found = users.find((u) => u.email === cleanEmail);
      if (!found || !found.resetToken || found.resetToken !== String(token || '').trim().toUpperCase()) {
        throw new Error('Invalid reset code or email.');
      }
      found.passwordHash = await hashPassword(pass);
      found.emailVerified = true;
      delete found.resetToken;
      writeJson(KEYS.USERS, users);
      return { ok: true, message: 'Password updated cleanly. You can now log in.' };
    },

    async login({ email, password }) {
      const cfg = getBackendConfig();
      if (cfg.mode === 'remote') {
        const res = await fetch(`${cfg.baseUrl}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const err = new Error(data.message || `Request failed (${res.status})`);
          err.code = data.code || '';
          err.email = data.email || email;
          throw err;
        }
        writeJson(KEYS.SESSION, { user: data.user, token: data.token });
        return data.user;
      }

      await ensureSeedData();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const users = readJson(KEYS.USERS, []);
      const found = users.find((u) => u.email === cleanEmail);
      if (!found) throw new Error('Invalid email or password.');

      const passwordHash = await hashPassword(password);
      if (found.passwordHash !== passwordHash) {
        throw new Error('Invalid email or password.');
      }
      if (found.emailVerified === false && !found.isDemo) {
        const err = new Error('Please verify your email address before logging in.');
        err.code = 'EMAIL_UNVERIFIED';
        err.email = cleanEmail;
        throw err;
      }

      const isDemo = Boolean(found.isDemo || found.email === 'demo@sitepulse.io');
      const safeUser = {
        id: found.id,
        name: found.name,
        email: found.email,
        plan: isDemo ? 'Demo' : (found.plan || 'Starter'),
        authProvider: found.authProvider || 'email',
        providers: Array.isArray(found.providers) ? found.providers : [found.authProvider || 'email'],
        oauthHandle: found.oauthHandle || '',
        emailVerified: true,
        isDemo,
        createdAt: found.createdAt
      };
      writeJson(KEYS.SESSION, { user: safeUser, token: 'local_' + found.id });
      return safeUser;
    },

    getOAuthAccounts(provider) {
      purgeQaLeftovers();
      const users = readJson(KEYS.USERS, []);
      return users
        .filter((u) => !u.isDemo && u.email !== 'demo@sitepulse.io' && ((Array.isArray(u.providers) && u.providers.includes(provider)) || u.authProvider === provider))
        .map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          plan: u.plan || 'Starter',
          oauthHandle: u.oauthHandle || ''
        }));
    },

    removeOAuthAccount(email) {
      const cleanEmail = String(email || '').trim().toLowerCase();
      const users = readJson(KEYS.USERS, []).filter((u) => u.email !== cleanEmail);
      writeJson(KEYS.USERS, users);
    },

    async oauthContinue({ provider, mode = 'login', name = '', email = '', handle = '', verifiedOAuth = false }) {
      const prov = provider === 'github' ? 'github' : 'google';
      const cfg = getBackendConfig();
      if (cfg.mode === 'remote') {
        const data = await remoteRequest(`/auth/oauth/${prov}`, {
          method: 'POST',
          body: JSON.stringify({ mode, name, email, handle })
        });
        writeJson(KEYS.SESSION, { user: data.user, token: data.token });
        return { user: data.user, isNew: Boolean(data.isNew) };
      }

      if (!verifiedOAuth) {
        throw new Error(`${prov === 'github' ? 'GitHub' : 'Google'} OAuth is not configured yet. Configure OAuth Client ID/Secret first.`);
      }

      await ensureSeedData();
      const cleanHandle = String(handle || '').trim().replace(/^@+/, '');
      let cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanEmail && prov === 'github' && cleanHandle) {
        cleanEmail = `${cleanHandle.toLowerCase()}@users.noreply.github.com`;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw new Error(`Please enter a valid ${prov === 'github' ? 'GitHub email or username' : 'Google email address'}.`);
      }
      if (cleanEmail === 'demo@sitepulse.io') {
        throw new Error('Use the Instant Demo button for the demo account.');
      }

      const users = readJson(KEYS.USERS, []);
      let found = users.find((u) => u.email === cleanEmail || (prov === 'github' && cleanHandle && u.oauthHandle && u.oauthHandle.toLowerCase() === cleanHandle.toLowerCase()));
      let isNew = false;

      if (found) {
        const provSet = new Set(Array.isArray(found.providers) ? found.providers : [found.authProvider || 'email']);
        provSet.add(prov);
        found.providers = Array.from(provSet);
        if (!found.authProvider) found.authProvider = prov;
        if (cleanHandle && !found.oauthHandle) found.oauthHandle = cleanHandle;
        if (!found.name && name.trim()) found.name = name.trim();
        writeJson(KEYS.USERS, users);
      } else {
        isNew = true;
        const cleanName = String(name || '').trim() || (prov === 'github' && cleanHandle ? cleanHandle : cleanEmail.split('@')[0]);
        found = {
          id: 'usr_' + Date.now(),
          name: cleanName,
          email: cleanEmail,
          passwordHash: null,
          plan: 'Starter',
          authProvider: prov,
          providers: [prov],
          oauthHandle: cleanHandle,
          createdAt: new Date().toISOString()
        };
        users.push(found);
        writeJson(KEYS.USERS, users);

        const db = readJson(KEYS.DATA, {});
        db[found.id] = { sites: [], scans: [], issues: [], integrations: [], integrationLogs: [], invoices: [] };
        writeJson(KEYS.DATA, db);
      }

      const safeUser = {
        id: found.id,
        name: found.name,
        email: found.email,
        plan: found.plan || 'Starter',
        authProvider: found.authProvider || prov,
        providers: found.providers || [prov],
        oauthHandle: found.oauthHandle || '',
        isDemo: false,
        createdAt: found.createdAt
      };
      writeJson(KEYS.SESSION, { user: safeUser, token: `local_oauth_${prov}_${found.id}` });
      return { user: safeUser, isNew };
    },

    async loginDemo() {
      await ensureSeedData();
      return api.auth.login({ email: 'demo@sitepulse.io', password: 'DemoPass123!' });
    },

    async logout() {
      localStorage.removeItem(KEYS.SESSION);
    },

    getSessionUser() {
      const s = getCurrentSession();
      if (!s || !s.user) return null;
      const isDemo = Boolean(s.user.isDemo || s.user.email === 'demo@sitepulse.io' || s.user.plan === 'Demo');
      return { ...s.user, isDemo, plan: isDemo ? 'Demo' : (s.user.plan || 'Starter') };
    },

    async refreshMe() {
      const cfg = getBackendConfig();
      const s = getCurrentSession();
      if (cfg.mode !== 'remote' || !s || !s.token) return this.getSessionUser();
      try {
        const data = await remoteRequest('/auth/me');
        if (data && data.user) {
          writeJson(KEYS.SESSION, { ...s, user: data.user });
          return data.user;
        }
      } catch {
        // Invalid/expired remote session cleared inside remoteRequest
      }
      return this.getSessionUser();
    },

    async completeRemoteToken(token) {
      const cleanToken = String(token || '').trim();
      if (!cleanToken) throw new Error('Missing OAuth session token.');
      writeJson(KEYS.SESSION, { user: null, token: cleanToken });
      const data = await remoteRequest('/auth/me');
      if (!data || !data.user) {
        localStorage.removeItem(KEYS.SESSION);
        throw new Error('Could not load authenticated profile.');
      }
      writeJson(KEYS.SESSION, { user: data.user, token: cleanToken });
      return data.user;
    },

    async getOAuthProvidersStatus() {
      const cfg = getBackendConfig();
      if (cfg.mode !== 'remote') return { google: { configured: false }, github: { configured: false } };
      try {
        return await remoteRequest('/auth/oauth/providers');
      } catch {
        return { google: { configured: false }, github: { configured: false } };
      }
    },

    async updateProfile({ name }) {
      const s = assertWritableSession();
      const cfg = getBackendConfig();
      if (cfg.mode === 'remote') {
        const data = await remoteRequest('/auth/me', {
          method: 'PATCH',
          body: JSON.stringify({ name })
        });
        writeJson(KEYS.SESSION, { ...s, user: data.user });
        return data.user;
      }

      const cleanName = String(name || '').trim();
      if (!cleanName) throw new Error('Name cannot be empty.');
      const users = readJson(KEYS.USERS, []);
      const idx = users.findIndex((u) => u.id === s.user.id);
      if (idx !== -1) {
        users[idx].name = cleanName;
        writeJson(KEYS.USERS, users);
      }
      const nextUser = { ...s.user, name: cleanName };
      writeJson(KEYS.SESSION, { ...s, user: nextUser });
      return nextUser;
    }
  },

  sites: {
    async list() {
      const s = getCurrentSession();
      if (!s) return [];
      if (getBackendConfig().mode === 'remote') return remoteRequest('/sites');
      return getUserBucket(s.user.id).bucket.sites;
    },

    async create({ name, url, schedule, mode, autoSolve, checks }) {
      const s = assertWritableSession();
      const normalized = normalizeUrl(url);
      if (!normalized) throw new Error('Enter a valid website URL (e.g., https://example.com).');

      const siteMode = mode === 'manual' ? 'manual' : 'automatic';
      const siteSchedule = schedule || 'Daily';
      const siteAutoSolve = typeof autoSolve === 'boolean' ? autoSolve : siteMode === 'automatic';

      if (getBackendConfig().mode === 'remote') {
        return remoteRequest('/sites', {
          method: 'POST',
          body: JSON.stringify({
            name: name || extractDomainName(normalized),
            url: normalized,
            mode: siteMode,
            schedule: siteSchedule,
            autoSolve: siteAutoSolve,
            checks
          })
        });
      }

      const { db, bucket } = getUserBucket(s.user.id);
      const planRule = PLAN_RULES[s.user.plan] || PLAN_RULES.Starter;
      if (bucket.sites.length >= planRule.maxSites) {
        throw new Error(`PLAN_LIMIT:${s.user.plan} plan allows up to ${planRule.maxSites} websites. Complete payment checkout for Pro or Agency to add more.`);
      }
      if (['Hourly', 'Every 15m'].includes(siteSchedule) && !canAccessTier(s.user.plan, 'pro')) {
        throw new Error('UPGRADE_REQUIRED:Hourly & 15-minute scans require the Pro or Agency Plan. Please pay and upgrade first.');
      }
      const site = {
        id: 'site_' + Date.now(),
        name: String(name || '').trim() || extractDomainName(normalized),
        url: normalized,
        mode: siteMode,
        schedule: siteSchedule,
        autoSolve: siteAutoSolve,
        nextScanAt: siteMode === 'automatic' ? computeNextScanAt(siteSchedule) : null,
        checks: Array.isArray(checks) && checks.length ? checks : ['accessibility', 'links', 'content', 'performance'],
        active: true,
        verified: false,
        verificationToken: 'sp-verify-' + Math.random().toString(36).slice(2, 10),
        healthScore: null,
        uptime: 100,
        lastResponseMs: null,
        lastScanAt: null,
        createdAt: new Date().toISOString()
      };
      bucket.sites.unshift(site);
      writeJson(KEYS.DATA, db);
      return site;
    },

    async verifyOwnership(siteId) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return remoteRequest(`/sites/${siteId}/verify`, { method: 'POST' });
      }
      throw new Error('Live domain ownership verification requires connecting the Backend REST API (PHP or Node server) so DNS TXT / meta tags can be verified.');
    },

    async updateSettings(siteId, patch) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return remoteRequest(`/sites/${siteId}`, {
          method: 'PATCH',
          body: JSON.stringify(patch)
        });
      }
      const { db, bucket } = getUserBucket(s.user.id);
      const site = bucket.sites.find((x) => x.id === siteId);
      if (!site) throw new Error('Website not found.');
      if (patch.schedule && ['Hourly', 'Every 15m'].includes(patch.schedule) && !canAccessTier(s.user.plan, 'pro')) {
        throw new Error('UPGRADE_REQUIRED:Hourly & 15-minute scans require the Pro or Agency Plan. Please pay and upgrade first.');
      }
      if (patch.mode) site.mode = patch.mode === 'manual' ? 'manual' : 'automatic';
      if (patch.schedule) site.schedule = patch.schedule;
      if (typeof patch.autoSolve === 'boolean') site.autoSolve = patch.autoSolve;
      site.nextScanAt = site.mode === 'automatic' ? computeNextScanAt(site.schedule || 'Daily') : null;
      writeJson(KEYS.DATA, db);
      return site;
    },

    async toggleActive(siteId) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return remoteRequest(`/sites/${siteId}/toggle`, { method: 'PATCH' });
      }
      const { db, bucket } = getUserBucket(s.user.id);
      const site = bucket.sites.find((x) => x.id === siteId);
      if (!site) throw new Error('Website not found.');
      site.active = !site.active;
      writeJson(KEYS.DATA, db);
      return site;
    },

    async remove(siteId) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return remoteRequest(`/sites/${siteId}`, { method: 'DELETE' });
      }
      const { db, bucket } = getUserBucket(s.user.id);
      bucket.sites = bucket.sites.filter((x) => x.id !== siteId);
      bucket.scans = bucket.scans.filter((x) => x.siteId !== siteId);
      bucket.issues = bucket.issues.filter((x) => x.siteId !== siteId);
      writeJson(KEYS.DATA, db);
    },

    async runScan(siteId, onProgress, options = {}) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return remoteRequest(`/sites/${siteId}/scan`, { method: 'POST', body: JSON.stringify(options) });
      }

      const { db, bucket } = getUserBucket(s.user.id);
      const site = bucket.sites.find((x) => x.id === siteId);
      if (!site) throw new Error('Website not found.');

      const { scan, issues } = await runLocalScanSimulation(site, onProgress, options);
      site.healthScore = scan.healthScore;
      site.lastResponseMs = scan.responseMs;
      site.lastScanAt = scan.createdAt;
      if (site.mode === 'automatic') {
        site.nextScanAt = computeNextScanAt(site.schedule || 'Daily');
      }

      bucket.scans.unshift(scan);
      bucket.issues = [...issues, ...bucket.issues];

      // Auto-dispatch alert notifications ONLY to verified integrations with autoSync enabled
      for (const integ of bucket.integrations || []) {
        if (integ.enabled && integ.verified && integ.autoSync) {
          bucket.integrationLogs.unshift({
            id: 'ilog_' + Date.now() + '_' + integ.provider,
            provider: integ.provider,
            event: 'scan.completed',
            summary: `${site.name}: ${scan.issuesFound} issues · Health ${scan.healthScore}% (Preview Alert)`,
            status: 'delivered',
            createdAt: new Date().toISOString()
          });
        }
      }
      if (bucket.integrationLogs.length > 50) bucket.integrationLogs.length = 50;

      writeJson(KEYS.DATA, db);
      return { site, scan, issues, extraSolved: 0 };
    },

    async runAutomaticCycle({ forceAll = false, onProgress } = {}) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return remoteRequest('/sites/auto-cycle', { method: 'POST', body: JSON.stringify({ forceAll }) });
      }

      const { bucket } = getUserBucket(s.user.id);
      const nowMs = Date.now();
      const targets = bucket.sites.filter((site) => {
        if (!site.active || site.mode !== 'automatic') return false;
        if (forceAll) return true;
        return !site.nextScanAt || new Date(site.nextScanAt).getTime() <= nowMs;
      });

      let scannedCount = 0;
      for (let i = 0; i < targets.length; i += 1) {
        const site = targets[i];
        await api.sites.runScan(
          site.id,
          (st) => {
            if (typeof onProgress === 'function') {
              onProgress({
                siteName: site.name,
                index: i + 1,
                total: targets.length,
                pct: st.pct,
                label: st.label
              });
            }
          },
          { trigger: 'automatic', autoSolve: false, fast: true }
        );
        scannedCount += 1;
      }
      return { scannedCount, autoSolvedCount: 0 };
    }
  },

  metrics: {
    async get() {
      const s = getCurrentSession();
      if (!s) return null;
      if (getBackendConfig().mode === 'remote') return remoteRequest('/metrics');
      const { bucket } = getUserBucket(s.user.id);
      const sites = bucket.sites || [];
      const scans = bucket.scans || [];
      const issues = bucket.issues || [];
      const integs = bucket.integrations || [];
      const openIssues = issues.filter((i) => i.status !== 'resolved');
      const resolvedIssues = issues.filter((i) => i.status === 'resolved');
      const verifiedResolved = resolvedIssues.filter((i) => i.testingStatus === 'passed');
      const scannedUptimes = sites.filter((x) => x.lastScanAt !== null && typeof x.uptime === 'number').map((x) => x.uptime);
      return {
        monitoredWebsites: sites.length,
        healthyWebsites: sites.filter((x) => x.lastScanAt !== null && (x.healthScore ?? 0) >= 90 && openIssues.every((i) => i.siteId !== x.id)).length,
        warningWebsites: sites.filter((x) => x.lastScanAt !== null && (x.healthScore ?? 0) >= 70 && ((x.healthScore ?? 100) < 90 || openIssues.some((i) => i.siteId === x.id))).length,
        downtimeWebsites: sites.filter((x) => x.lastScanAt !== null && ((x.uptime ?? 100) < 95 || (x.healthScore ?? 100) < 70)).length,
        detectedOpenIssues: openIssues.length,
        resolvedIssues: resolvedIssues.length,
        verifiedResolved: verifiedResolved.length,
        verifiedIntegrations: integs.filter((i) => i.verified).length,
        configuredIntegrations: integs.length,
        averageHealth: scans.length ? Math.round(scans.reduce((a, b) => a + (typeof b.healthScore === 'number' ? b.healthScore : 0), 0) / scans.length) : null,
        averageLatency: scans.length ? Math.round(scans.reduce((a, b) => a + (typeof b.responseMs === 'number' ? b.responseMs : 0), 0) / scans.length) : null,
        fleetUptime: scannedUptimes.length ? Number((scannedUptimes.reduce((a, b) => a + b, 0) / scannedUptimes.length).toFixed(2)) : null,
        totalScans: scans.length,
        passedScans: scans.filter((x) => x.status === 'passed').length
      };
    }
  },

  activity: {
    async list() {
      const s = getCurrentSession();
      if (!s) return [];
      if (getBackendConfig().mode === 'remote') return remoteRequest('/activity');
      const { bucket } = getUserBucket(s.user.id);
      const events = [
        ...(bucket.issues || []).slice(0, 8).map((iss) => ({
          id: `evt_iss_${iss.id}`,
          siteName: iss.siteName,
          siteUrl: iss.siteUrl || iss.pageUrl,
          eventType: iss.status === 'resolved' ? 'fix.verified' : 'issue.detected',
          status: iss.status === 'resolved' ? 'passed' : iss.severity,
          title: iss.status === 'resolved' ? `Fix Verified: ${iss.title}` : `Issue Detected: ${iss.title}`,
          createdAt: iss.resolvedAt || iss.detectedAt || iss.createdAt
        })),
        ...(bucket.scans || []).slice(0, 8).map((sc) => ({
          id: `evt_sc_${sc.id}`,
          siteName: sc.siteName,
          siteUrl: sc.siteUrl,
          eventType: sc.status === 'failed' ? 'scan.failed' : 'scan.completed',
          status: sc.status === 'passed' ? 'passed' : (sc.status === 'failed' ? 'failed' : 'warning'),
          title: `${sc.siteName} scan (${sc.pagesScanned} pages, ${sc.responseMs} ms) · Health ${sc.healthScore}%`,
          createdAt: sc.createdAt
        })),
        ...(bucket.integrationLogs || []).slice(0, 8).map((lg) => ({
          id: `evt_lg_${lg.id}`,
          siteName: lg.provider,
          siteUrl: '',
          eventType: lg.event,
          status: lg.status === 'failed' ? 'failed' : 'info',
          title: `${lg.provider}: ${lg.summary}`,
          createdAt: lg.createdAt
        }))
      ];
      return events.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)).slice(0, 20);
    }
  },

  scans: {
    async list() {
      const s = getCurrentSession();
      if (!s) return [];
      if (getBackendConfig().mode === 'remote') return remoteRequest('/scans');
      return getUserBucket(s.user.id).bucket.scans;
    }
  },

  issues: {
    async list() {
      const s = getCurrentSession();
      if (!s) return [];
      const rows = getBackendConfig().mode === 'remote'
        ? await remoteRequest('/issues')
        : getUserBucket(s.user.id).bucket.issues;
      return (rows || []).map(enrichIssueDiagnostics);
    },

    async update(issueId, patch) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return remoteRequest(`/issues/${issueId}`, {
          method: 'PATCH',
          body: JSON.stringify(patch)
        });
      }
      const { db, bucket } = getUserBucket(s.user.id);
      const issue = bucket.issues.find((x) => x.id === issueId);
      if (!issue) throw new Error('Issue not found.');
      Object.assign(issue, patch);
      writeJson(KEYS.DATA, db);
      return issue;
    },

    async runAiDiagnosis(issueId) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return enrichIssueDiagnostics(await remoteRequest(`/issues/${issueId}/diagnose`, { method: 'POST' }));
      }
      const { db, bucket } = getUserBucket(s.user.id);
      const idx = bucket.issues.findIndex((x) => x.id === issueId);
      if (idx === -1) throw new Error('Issue not found.');
      const enriched = enrichIssueDiagnostics(bucket.issues[idx]);
      const fix = getSuggestedAutoFix(enriched);
      enriched.lifecycle = 'awaiting_approval';
      enriched.testingStatus = 'untested';
      enriched.fixDiff = fix.diff;
      enriched.sourcePath = fix.filePath || enriched.sourcePath;
      enriched.resolutionNote = fix.summary;
      enriched.diagnosedAt = new Date().toISOString();
      bucket.issues[idx] = enriched;
      writeJson(KEYS.DATA, db);
      return enriched;
    },

    async approveAndTestFix(issueId) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return enrichIssueDiagnostics(await remoteRequest(`/issues/${issueId}/approve-verify`, { method: 'POST' }));
      }
      const { db, bucket } = getUserBucket(s.user.id);
      const issue = bucket.issues.find((x) => x.id === issueId);
      if (!issue) throw new Error('Issue not found.');
      issue.lifecycle = 'failed';
      issue.testingStatus = 'failed';
      issue.lastTestError = 'Independent verification requires connecting the live Backend REST API and authorized site source directory (Local Preview cannot apply or verify live production patches).';
      writeJson(KEYS.DATA, db);
      throw new Error(issue.lastTestError);
    },

    async rejectFix(issueId) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return enrichIssueDiagnostics(await remoteRequest(`/issues/${issueId}/reject`, { method: 'POST' }));
      }
      const { db, bucket } = getUserBucket(s.user.id);
      const issue = bucket.issues.find((x) => x.id === issueId);
      if (!issue) throw new Error('Issue not found.');
      issue.status = 'open';
      issue.lifecycle = 'diagnosed';
      issue.testingStatus = 'untested';
      issue.autoSolved = false;
      writeJson(KEYS.DATA, db);
      return enrichIssueDiagnostics(issue);
    },

    async rollbackFix(issueId) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return enrichIssueDiagnostics(await remoteRequest(`/issues/${issueId}/rollback`, { method: 'POST' }));
      }
      const { db, bucket } = getUserBucket(s.user.id);
      const issue = bucket.issues.find((x) => x.id === issueId);
      if (!issue) throw new Error('Issue not found.');
      issue.status = 'open';
      issue.lifecycle = 'awaiting_approval';
      issue.testingStatus = 'untested';
      issue.autoSolved = false;
      issue.resolvedAt = null;
      issue.resolvedBy = null;
      writeJson(KEYS.DATA, db);
      return enrichIssueDiagnostics(issue);
    },

    async createGitHubPr(issueId) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return remoteRequest(`/issues/${issueId}/github-pr`, { method: 'POST' });
      }
      throw new Error('GitHub Pull Request blocked: live OAuth write access and backend GitHub App credentials are required.');
    },

    async remove(issueId) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return remoteRequest(`/issues/${issueId}`, { method: 'DELETE' });
      }
      const { db, bucket } = getUserBucket(s.user.id);
      bucket.issues = bucket.issues.filter((x) => x.id !== issueId);
      writeJson(KEYS.DATA, db);
    }
  },

  integrations: {
    async list() {
      const s = getCurrentSession();
      if (!s) return { providers: INTEGRATION_PROVIDERS, connected: [], logs: [] };
      if (getBackendConfig().mode === 'remote') return remoteRequest('/integrations');
      const { bucket } = getUserBucket(s.user.id);
      return {
        providers: INTEGRATION_PROVIDERS,
        connected: bucket.integrations || [],
        logs: bucket.integrationLogs || []
      };
    },

    async save(providerId, { config, clearFields = [], autoSync = true }) {
      const s = assertWritableSession();
      const prov = INTEGRATION_PROVIDERS.find((p) => p.id === providerId);
      if (!prov) throw new Error('Unknown integration provider.');
      if (!canAccessTier(s.user.plan, prov.tier)) {
        throw new Error(`UPGRADE_REQUIRED:${prov.tierLabel}: ${prov.name} requires the ${prov.tierLabel} Plan. Starter accounts include Slack & Custom Webhook.`);
      }

      if (getBackendConfig().mode === 'remote') {
        return remoteRequest(`/integrations/${providerId}`, {
          method: 'PUT',
          body: JSON.stringify({ config, clearFields, autoSync })
        });
      }

      const { db, bucket } = getUserBucket(s.user.id);
      const existingIdx = bucket.integrations.findIndex((i) => i.provider === providerId);
      const prevCfg = existingIdx !== -1 ? (bucket.integrations[existingIdx].config || {}) : {};
      const clearSet = new Set(Array.isArray(clearFields) ? clearFields : []);
      const cleanCfg = {};
      const configuredFields = {};
      for (const f of prov.fields) {
        const incoming = String((config && config[f.key]) || '').trim();
        let val = incoming;
        if (clearSet.has(f.key)) {
          val = '';
        } else if (f.sensitive && (!incoming || incoming.includes('••••'))) {
          val = String(prevCfg[f.key] || '');
        }
        if (f.required && !val) {
          throw new Error(`${f.label} is required for ${prov.name}.`);
        }
        cleanCfg[f.key] = val;
        if (val) configuredFields[f.key] = true;
      }

      const record = {
        provider: providerId,
        enabled: true,
        verified: false,
        status: 'configured_unverified',
        lastError: '',
        autoSync: Boolean(autoSync),
        config: cleanCfg,
        configuredFields,
        connectedAt: existingIdx !== -1 ? bucket.integrations[existingIdx].connectedAt : new Date().toISOString(),
        lastTestedAt: null,
        lastSyncedAt: existingIdx !== -1 ? bucket.integrations[existingIdx].lastSyncedAt || null : null
      };
      if (existingIdx !== -1) bucket.integrations[existingIdx] = record;
      else bucket.integrations.unshift(record);

      bucket.integrationLogs.unshift({
        id: 'ilog_' + Date.now(),
        provider: providerId,
        event: 'integration.saved',
        summary: `${prov.name} configuration saved — awaiting connection verification test`,
        status: 'pending_verification',
        createdAt: new Date().toISOString()
      });
      writeJson(KEYS.DATA, db);
      return record;
    },

    async disconnect(providerId) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return remoteRequest(`/integrations/${providerId}`, { method: 'DELETE' });
      }
      const { db, bucket } = getUserBucket(s.user.id);
      bucket.integrations = bucket.integrations.filter((i) => i.provider !== providerId);
      bucket.integrationLogs.unshift({
        id: 'ilog_' + Date.now(),
        provider: providerId,
        event: 'integration.disconnected',
        summary: `Disconnected ${providerId}`,
        status: 'delivered',
        createdAt: new Date().toISOString()
      });
      writeJson(KEYS.DATA, db);
    },

    async test(providerId) {
      const s = assertWritableSession();
      if (getBackendConfig().mode === 'remote') {
        return remoteRequest(`/integrations/${providerId}/test`, { method: 'POST' });
      }
      const { db, bucket } = getUserBucket(s.user.id);
      const integ = bucket.integrations.find((i) => i.provider === providerId);
      if (!integ) throw new Error('Save integration configuration before running verification test.');

      const payload = {
        event: 'integration.test',
        provider: providerId,
        timestamp: new Date().toISOString(),
        text: `[DetectBug] Verification ping for ${providerId}`
      };

      const webhookUrl = integ.config && integ.config.webhookUrl;
      if (!webhookUrl || !/^https?:\/\//i.test(webhookUrl)) {
        const msg = `Verification failed: no valid HTTP(S) webhook/relay URL configured for ${providerId}, and live backend OAuth is not connected.`;
        integ.verified = false;
        integ.status = 'error';
        integ.lastError = msg;
        integ.lastTestedAt = new Date().toISOString();
        bucket.integrationLogs.unshift({
          id: 'ilog_' + Date.now(),
          provider: providerId,
          event: 'integration.test_failed',
          summary: msg,
          status: 'failed',
          createdAt: new Date().toISOString()
        });
        writeJson(KEYS.DATA, db);
        throw new Error(msg);
      }

      try {
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!res.ok) {
          throw new Error(`Endpoint returned HTTP ${res.status}`);
        }
        const deliveryNote = `HTTP ${res.status} verified by endpoint`;
        integ.verified = true;
        integ.status = 'connected';
        integ.lastError = '';
        integ.lastTestedAt = new Date().toISOString();
        bucket.integrationLogs.unshift({
          id: 'ilog_' + Date.now(),
          provider: providerId,
          event: 'integration.verified',
          summary: deliveryNote,
          status: 'delivered',
          createdAt: new Date().toISOString()
        });
        writeJson(KEYS.DATA, db);
        return { deliveryNote, verified: true };
      } catch (err) {
        const errMsg = `Connection verification failed (${err?.message || 'endpoint unreachable or blocked by CORS'}). Configure your PHP backend to proxy provider APIs.`;
        integ.verified = false;
        integ.status = 'error';
        integ.lastError = errMsg;
        integ.lastTestedAt = new Date().toISOString();
        bucket.integrationLogs.unshift({
          id: 'ilog_' + Date.now(),
          provider: providerId,
          event: 'integration.test_failed',
          summary: errMsg,
          status: 'failed',
          createdAt: new Date().toISOString()
        });
        writeJson(KEYS.DATA, db);
        throw new Error(errMsg);
      }
    },

    async syncIssue(issueId, providerId) {
      assertWritableSession();
      const cfg = getBackendConfig();
      if (cfg.mode !== 'remote') {
        throw new Error(`BACKEND_REQUIRED: Live issue synchronization to ${providerId} requires the DetectBug PHP backend API (${cfg.baseUrl}).`);
      }
      return remoteRequest(`/issues/${encodeURIComponent(issueId)}/sync/${encodeURIComponent(providerId)}`, {
        method: 'POST'
      });
    },

    async dispatchIssue(providerId, issue) {
      const s = assertWritableSession();
      const { db, bucket } = getUserBucket(s.user.id);
      const integ = bucket.integrations.find((i) => i.provider === providerId);
      if (!integ) throw new Error(`Connect ${providerId} in Integrations first.`);

      let deliveryNote = 'Queued in local receipt log';
      const webhookUrl = integ.config && integ.config.webhookUrl;
      if (webhookUrl && /^https?:\/\//i.test(webhookUrl)) {
        try {
          const res = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              event: 'issue.dispatched',
              provider: providerId,
              issue: { id: issue.id, title: issue.title, severity: issue.severity, pageUrl: issue.pageUrl, selector: issue.selector }
            })
          });
          deliveryNote = res.ok ? `Synced via HTTP ${res.status}` : `Synced (HTTP ${res.status})`;
        } catch {
          deliveryNote = 'Recorded locally (endpoint unreachable/CORS)';
        }
      }

      bucket.integrationLogs.unshift({
        id: 'ilog_' + Date.now(),
        provider: providerId,
        event: 'issue.dispatched',
        summary: `Pushed "${issue.title}" (${issue.siteName}) — ${deliveryNote}`,
        status: 'delivered',
        createdAt: new Date().toISOString()
      });
      writeJson(KEYS.DATA, db);
      return { deliveryNote };
    }
  },

  billing: {
    async listInvoices() {
      const cfg = getBackendConfig();
      if (cfg.mode === 'remote') {
        return remoteRequest('/billing/invoices');
      }
      const s = getCurrentSession();
      if (!s) return [];
      const { bucket } = getUserBucket(s.user.id);
      return bucket.invoices || [];
    },

    async checkout({ plan, cycle = 'monthly' }) {
      const s = assertWritableSession();
      if (!['Pro', 'Agency'].includes(plan)) {
        throw new Error('Checkout applies only to paid Pro or Agency plans.');
      }
      const currentPlan = s.user.plan || 'Starter';
      if ((PLAN_RULES[plan]?.level ?? 0) <= (PLAN_RULES[currentPlan]?.level ?? 0)) {
        throw new Error(`Your account is already on ${currentPlan} Plan.`);
      }
      if (!['monthly', 'annual'].includes(cycle)) {
        throw new Error('Invalid billing cycle.');
      }

      const missing = getMonitoringMissingLsFields(plan);
      const cfg = getBackendConfig();
      if (cfg.mode === 'remote') {
        if (missing.length > 0) {
          throw new Error(`Lemon Squeezy ${plan} checkout is not configured yet. Missing: ${missing.join(', ')}.`);
        }
        const data = await remoteRequest('/billing/checkout', {
          method: 'POST',
          body: JSON.stringify({ plan, cycle })
        });
        if (!data || !data.checkoutUrl || !isNonPlaceholderCheckoutUrl(data.checkoutUrl)) {
          throw new Error(`Lemon Squeezy ${plan} checkout URL is not configured on the billing server yet.`);
        }
        return { redirectCheckoutUrl: data.checkoutUrl, message: data.message };
      }

      if (missing.length > 0) {
        throw new Error(`Lemon Squeezy checkout is not configured yet. Missing: ${missing.join(', ')}.`);
      }
      const baseCheckout = MONITORING_LS_CONFIG.checkoutUrls[plan];
      const sep = baseCheckout.includes('?') ? '&' : '?';
      return {
        redirectCheckoutUrl: `${baseCheckout}${sep}checkout[email]=${encodeURIComponent(s.user.email)}`,
        message: `Opening Lemon Squeezy checkout for ${plan} Plan...`
      };
    },

    async activateLicense(licenseKey) {
      const s = assertWritableSession();
      const key = String(licenseKey || '').trim();
      if (!key) {
        throw new Error('Please enter your Lemon Squeezy license key.');
      }

      const cfg = getBackendConfig();
      if (cfg.mode === 'remote') {
        const data = await remoteRequest('/billing/activate-license', {
          method: 'POST',
          body: JSON.stringify({ licenseKey: key })
        });
        if (!data || !data.user) {
          throw new Error('Could not verify license key with server.');
        }
        writeJson(KEYS.SESSION, { ...s, user: data.user });
        return data;
      }

      const reqStore = String(MONITORING_LS_CONFIG.storeId || '').trim();
      const configuredPlans = Object.entries(MONITORING_LS_CONFIG.productPlans || {})
        .filter(([pid]) => isNonPlaceholderId(pid));
      if (!isNonPlaceholderId(reqStore) || configuredPlans.length === 0) {
        throw new Error('Lemon Squeezy Store ID and Website Monitoring Product IDs are not configured yet. License verification is disabled until configured.');
      }

      // Direct Lemon Squeezy License API activation in standalone Local Mode
      let actData;
      try {
        const resp = await fetch('https://api.lemonsqueezy.com/v1/licenses/activate', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: new URLSearchParams({
            license_key: key,
            instance_name: `Website Monitoring (${s.user.email})`
          })
        });
        actData = await resp.json();
      } catch {
        throw new Error('Could not reach api.lemonsqueezy.com. Check your connection or switch to your PHP backend.');
      }

      if (!actData || !actData.activated) {
        throw new Error(actData?.error || 'Invalid or already maxed Lemon Squeezy license key.');
      }

      const meta = actData.meta || {};
      const productName = String(meta.product_name || '');
      const productId = String(meta.product_id || '');
      const rejectAndDeactivate = async (msg) => {
        if (actData.instance?.id) {
          try {
            await fetch('https://api.lemonsqueezy.com/v1/licenses/deactivate', {
              method: 'POST',
              headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({ license_key: key, instance_id: actData.instance.id })
            });
          } catch {
            // Ignore cleanup failure
          }
        }
        throw new Error(msg);
      };

      if (String(meta.store_id || '') !== reqStore) {
        await rejectAndDeactivate('This license key belongs to a different store.');
      }

      const lowerProd = productName.toLowerCase();
      if (lowerProd.includes('pinsnap') || lowerProd.includes('auditsnap')) {
        await rejectAndDeactivate(`This license key is for "${productName}", not Website Monitoring. Please enter your Website Monitoring key.`);
      }

      const matched = configuredPlans.find(([pid]) => String(pid) === productId);
      if (!matched) {
        await rejectAndDeactivate(`This license key belongs to "${productName || 'another product'}", not Website Monitoring.`);
      }
      const plan = matched[1] === 'Agency' ? 'Agency' : 'Pro';
      const pricing = PLAN_PRICING[plan];
      const invoice = {
        id: 'inv_ls_' + Date.now(),
        plan,
        cycle: 'license',
        amount: pricing.monthly,
        currency: 'USD',
        cardBrand: 'Lemon Squeezy',
        last4: key.replace(/[^A-Za-z0-9]/g, '').slice(-4).toUpperCase() || 'KEY',
        holderName: actData.meta?.customer_email || s.user.email,
        status: 'paid',
        paidAt: new Date().toISOString()
      };

      const { db, bucket } = getUserBucket(s.user.id);
      bucket.invoices.unshift(invoice);
      writeJson(KEYS.DATA, db);

      const users = readJson(KEYS.USERS, []);
      const idx = users.findIndex((u) => u.id === s.user.id);
      if (idx !== -1) {
        users[idx].plan = plan;
        users[idx].licenseKey = key;
        writeJson(KEYS.USERS, users);
      }
      const nextUser = { ...s.user, plan, hasLicenseKey: true, isDemo: false };
      writeJson(KEYS.SESSION, { ...s, user: nextUser });
      return { user: nextUser, invoice };
    }
  },

  quickPreview: {
    async scan(url) {
      assertWritableSession();
      const cfg = getBackendConfig();
      if (cfg.mode !== 'remote') {
        throw new Error(`BACKEND_REQUIRED: Live Quick Preview requires the DetectBug monitoring backend API (${cfg.baseUrl}). Browser-only static hosting cannot execute server-side HTTP, TLS, link crawl, or headless JS/network scans.`);
      }
      return remoteRequest('/quick-preview/scan', {
        method: 'POST',
        body: JSON.stringify({ url })
      });
    }
  }
};
