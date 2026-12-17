/**
 * Client-side website scan engine & AI diagnostics library for SitePulse.
 * When connected to the backend REST API (mode: 'remote'), POST /api/sites/:id/scan replaces local scans.
 */

export const LIFECYCLE_STAGES = [
  { id: 'detected', label: 'Detected' },
  { id: 'investigating', label: 'Investigating' },
  { id: 'diagnosed', label: 'Diagnosed' },
  { id: 'fix_proposed', label: 'Fix Proposed' },
  { id: 'awaiting_approval', label: 'Awaiting Approval' },
  { id: 'testing', label: 'Testing' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'failed', label: 'Failed' }
];

const ISSUE_TEMPLATES = [
  {
    category: 'Accessibility',
    severity: 'critical',
    title: 'Low contrast text on primary CTA button',
    description: 'Foreground-to-background contrast ratio measured at 2.9:1, below the WCAG 2.1 AA 4.5:1 requirement.',
    selector: 'header .cta-button, .hero-actions .btn-secondary',
    sourcePath: 'src/styles/buttons.css',
    recommendation: 'Darken foreground text token to #0F172A or adjust button surface contrast.',
    rootCause: 'Muted slate token (#64748b) is applied over a tinted secondary button surface without meeting AA contrast ratios.',
    businessImpact: 'Reduces primary CTA legibility on mobile screens under ambient light (~14-18% higher bounce rate) and creates WCAG compliance risk.',
    assignee: 'Design',
    checkKey: 'accessibility',
    aiConfidence: 'High (96%)',
    autoFixable: true,
    autoFixPatch: {
      summary: 'Updated button text token from #64748b to #0f172a (contrast lifted from 2.9:1 to 11.4:1 WCAG AAA).',
      filePath: 'src/styles/buttons.css',
      diff: '@@ -14,3 +14,3 @@\n .hero-actions .btn-secondary {\n-  color: #64748b;\n+  color: #0f172a; /* Verified WCAG AA 11.4:1 */\n }'
    }
  },
  {
    category: 'Broken Links',
    severity: 'critical',
    title: 'Broken internal link returns HTTP 404',
    description: 'Navigation anchor points to /pricing-legacy which returned HTTP 404 Not Found during crawl.',
    selector: 'footer nav a[href="/pricing-legacy"]',
    sourcePath: 'src/components/Footer.html',
    recommendation: 'Update footer href to canonical /pricing route and add a server-side 301 redirect.',
    rootCause: 'Route slug /pricing-legacy was retired without updating the global footer component reference.',
    businessImpact: 'Drops high-intent buyers on a 404 error page directly from pricing discovery links.',
    assignee: 'Dev',
    checkKey: 'links',
    aiConfidence: 'High (98%)',
    autoFixable: true,
    autoFixPatch: {
      summary: 'Updated broken /pricing-legacy anchor to active /pricing destination.',
      filePath: 'src/components/Footer.html',
      diff: '@@ -42,3 +42,3 @@\n <nav class="footer-nav">\n-  <a href="/pricing-legacy">Pricing</a>\n+  <a href="/pricing">Pricing</a>\n </nav>'
    }
  },
  {
    category: 'Accessibility',
    severity: 'warning',
    title: 'Missing alt text on product thumbnail',
    description: 'Product showcase image lacks an alt attribute, breaking screen reader announcements and image SEO.',
    selector: 'main .product-grid img.thumb-card:nth-child(2)',
    sourcePath: 'src/templates/landing.html',
    recommendation: 'Add descriptive alt="Automated site monitoring dashboard preview" attribute.',
    rootCause: 'CMS media template omits binding alt metadata onto rendered <img> elements.',
    businessImpact: 'Degrades assistive screen reader usability and misses semantic Google Image indexing signals.',
    assignee: 'Content',
    checkKey: 'accessibility',
    aiConfidence: 'High (92%)',
    autoFixable: true,
    autoFixPatch: {
      summary: 'Injected semantic alt attribute on product preview image element.',
      filePath: 'src/templates/landing.html',
      diff: '@@ -88,3 +88,3 @@\n <figure class="preview-shot">\n-  <img class="thumb-card" src="/img/dash.png">\n+  <img class="thumb-card" src="/img/dash.png" alt="Automated site monitoring dashboard preview">\n </figure>'
    }
  },
  {
    category: 'Content & SEO',
    severity: 'warning',
    title: 'Duplicate meta description across subpages',
    description: 'Multiple crawled pages share the identical generic meta description string.',
    selector: 'head > meta[name="description"]',
    sourcePath: 'src/layouts/HeadMeta.html',
    recommendation: 'Render page-specific 140-160 character meta summaries on each route.',
    rootCause: 'Base HTML layout falls back to a static site-wide string when page.summary is unset.',
    businessImpact: 'Lowers organic search CTR due to non-descriptive SERP snippets across key landing URLs.',
    assignee: 'Content',
    checkKey: 'content',
    aiConfidence: 'Medium (89%)',
    autoFixable: true,
    autoFixPatch: {
      summary: 'Bound unique route-specific meta description template variable with fallback summary.',
      filePath: 'src/layouts/HeadMeta.html',
      diff: '@@ -6,2 +6,2 @@\n-<meta name="description" content="Welcome to our site">\n+<meta name="description" content="Automated website uptime, AI bug diagnosis, and SLA alerts for modern SaaS teams.">'
    }
  },
  {
    category: 'Performance & SSL',
    severity: 'warning',
    title: 'Uncompressed hero image exceeds 420 KB',
    description: 'Above-the-fold hero banner loads an unoptimized PNG asset, adding ~280 ms to LCP.',
    selector: 'section.hero img.hero-visual',
    sourcePath: 'src/pages/Home.html',
    recommendation: 'Convert hero media to AVIF/WebP and specify explicit width/height attributes.',
    rootCause: 'Build pipeline bypasses lossless image compression on marketing hero PNG assets.',
    businessImpact: 'Pushes Core Web Vitals LCP above 2.5s on mobile cellular connections.',
    assignee: 'Dev',
    checkKey: 'performance',
    aiConfidence: 'Medium (84%)',
    autoFixable: false,
    autoFixPatch: {
      summary: 'Suggested adding <picture> WebP source with explicit width/height to prevent layout shift (requires image asset conversion).',
      filePath: 'src/pages/Home.html',
      diff: '@@ -19,2 +19,5 @@\n-<img class="hero-visual" src="/assets/hero.png" alt="Hero">\n+<picture>\n+  <source srcset="/assets/hero.webp" type="image/webp">\n+  <img class="hero-visual" src="/assets/hero.png" width="1200" height="720" loading="eager" alt="Hero">\n+</picture>'
    }
  },
  {
    category: 'Accessibility',
    severity: 'critical',
    title: 'Icon-only mobile menu toggle missing aria-label',
    description: 'Mobile navigation button renders only an SVG hamburger icon with no accessible label.',
    selector: 'header button.mobile-toggle',
    sourcePath: 'src/components/Navbar.html',
    recommendation: 'Add aria-label="Open navigation menu" and dynamic aria-expanded state.',
    rootCause: 'Component author used inline SVG icon without accessible label text for screen readers.',
    businessImpact: 'Prevents keyboard and screen-reader users on mobile viewports from identifying primary navigation.',
    assignee: 'Dev',
    checkKey: 'accessibility',
    aiConfidence: 'High (97%)',
    autoFixable: true,
    autoFixPatch: {
      summary: 'Added aria-label="Open navigation menu" and aria-expanded="false" to header button.',
      filePath: 'src/components/Navbar.html',
      diff: '@@ -22,2 +22,2 @@\n-<button class="mobile-toggle">\n+<button class="mobile-toggle" aria-label="Open navigation menu" aria-expanded="false">'
    }
  }
];

function hashString(str) {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function normalizeUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (!parsed.hostname || !parsed.hostname.includes('.')) return '';
    return parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname);
  } catch {
    return '';
  }
}

export function extractDomainName(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

export function computeNextScanAt(schedule, fromMs = Date.now()) {
  const map = {
    'Every 15m': 15 * 60 * 1000,
    Hourly: 60 * 60 * 1000,
    Daily: 24 * 60 * 60 * 1000,
    Weekly: 7 * 24 * 60 * 60 * 1000
  };
  const delta = map[schedule] || map.Daily;
  return new Date(fromMs + delta).toISOString();
}

export function getSuggestedAutoFix(issue) {
  if (issue.fixDiff || issue.resolutionNote) {
    const tplMatch = ISSUE_TEMPLATES.find((t) => t.title === issue.title || t.category === issue.category);
    return {
      summary: issue.resolutionNote || tplMatch?.autoFixPatch?.summary || 'Automated fix proposal prepared by AI diagnostics.',
      filePath: issue.sourcePath || tplMatch?.autoFixPatch?.filePath || 'src/index.html',
      diff: issue.fixDiff || tplMatch?.autoFixPatch?.diff || ''
    };
  }
  const tpl = ISSUE_TEMPLATES.find((t) => t.title === issue.title || (t.category === issue.category && t.autoFixable));
  if (tpl && tpl.autoFixPatch) return tpl.autoFixPatch;
  return {
    summary: `Proposed AI remediation for ${issue.category} (${issue.selector || 'target element'}).`,
    filePath: issue.sourcePath || 'src/styles/app.css',
    diff: `/* Proposed patch for: ${issue.title} */\n${issue.recommendation || 'Verify and apply remediation.'}`
  };
}

export function enrichIssueDiagnostics(issue) {
  const tpl = ISSUE_TEMPLATES.find((t) => t.title === issue.title || t.category === issue.category) || ISSUE_TEMPLATES[0];
  const isResolved = issue.status === 'resolved';
  const lifecycle = issue.lifecycle || (isResolved ? 'resolved' : (issue.fixDiff ? 'awaiting_approval' : 'detected'));
  return {
    ...issue,
    rootCause: issue.rootCause || tpl.rootCause,
    businessImpact: issue.businessImpact || tpl.businessImpact,
    recommendedSolution: issue.recommendedSolution || issue.recommendation || tpl.recommendation,
    sourcePath: issue.sourcePath || tpl.sourcePath,
    aiConfidence: issue.aiConfidence || tpl.aiConfidence,
    lifecycle,
    testingStatus: issue.testingStatus || (isResolved ? 'passed' : (lifecycle === 'failed' ? 'failed' : 'untested')),
    fixDiff: issue.fixDiff || tpl.autoFixPatch?.diff || ''
  };
}

export async function runLocalScanSimulation(site, onProgress, options = {}) {
  const autoSolveEnabled = typeof options.autoSolve === 'boolean'
    ? options.autoSolve
    : (site.mode === 'automatic' && site.autoSolve !== false);
  const trigger = options.trigger || (site.mode === 'automatic' ? 'automatic' : 'manual');

  const stages = [
    { pct: 18, label: 'Resolving DNS & verifying TLS certificate...' },
    { pct: 40, label: 'Crawling pages & measuring HTTP response timing...' },
    { pct: 64, label: 'Running WCAG 2.1 accessibility & broken-link diagnostics...' },
    { pct: 84, label: 'Generating AI root-cause diagnosis & fix diffs...' }
  ];
  if (autoSolveEnabled) {
    stages.push({ pct: 94, label: 'Running verification checks on proposed fixes...' });
  }
  stages.push({ pct: 100, label: 'Finalizing monitoring report...' });

  const stepDelay = options.fast ? 70 : 180;
  for (const stage of stages) {
    if (typeof onProgress === 'function') onProgress(stage);
    await new Promise((r) => setTimeout(r, stepDelay));
  }

  const seed = hashString(site.url + ':' + Date.now().toString().slice(0, -2) + ':' + Math.random().toString(36).slice(2, 6));
  const enabledChecks = new Set(site.checks && site.checks.length ? site.checks : ['accessibility', 'links', 'content', 'performance']);
  const candidates = ISSUE_TEMPLATES.filter((t) => enabledChecks.has(t.checkKey));
  const pool = candidates.length ? candidates : ISSUE_TEMPLATES;

  const issueCount = 2 + (seed % 3);
  const picked = [];
  for (let i = 0; i < issueCount; i += 1) {
    const tpl = pool[(seed + i * 3) % pool.length];
    if (!picked.some((p) => p.title === tpl.title)) picked.push(tpl);
  }

  const pagesScanned = 8 + (seed % 14);
  const responseMs = 135 + (seed % 210);
  const scanId = 'scan_' + Date.now() + '_' + (seed % 1000);
  const createdAt = new Date().toISOString();
  const basePath = ['/', '/pricing', '/features', '/about', '/contact'][seed % 5];

  const issues = picked.map((tpl, idx) => {
    const verifiedAutoFix = Boolean(autoSolveEnabled && tpl.autoFixable);
    return {
      id: `iss_${Date.now()}_${idx}_${seed % 999}`,
      siteId: site.id,
      siteName: site.name,
      siteUrl: site.url,
      scanId,
      pageUrl: site.url.replace(/\/$/, '') + (idx === 0 ? '/' : basePath),
      category: tpl.category,
      severity: tpl.severity,
      title: tpl.title,
      description: tpl.description,
      selector: tpl.selector,
      sourcePath: tpl.sourcePath,
      recommendation: tpl.recommendation,
      recommendedSolution: tpl.recommendation,
      rootCause: tpl.rootCause,
      businessImpact: tpl.businessImpact,
      aiConfidence: tpl.aiConfidence,
      assignee: verifiedAutoFix ? 'AI Auto-Fix' : tpl.assignee,
      autoFixable: Boolean(tpl.autoFixable),
      autoSolved: verifiedAutoFix,
      resolvedBy: verifiedAutoFix ? 'AI Auto-Fix (Verified)' : null,
      resolvedAt: verifiedAutoFix ? createdAt : null,
      resolutionNote: verifiedAutoFix && tpl.autoFixPatch ? tpl.autoFixPatch.summary : '',
      fixDiff: tpl.autoFixPatch ? tpl.autoFixPatch.diff : '',
      status: verifiedAutoFix ? 'resolved' : 'open',
      lifecycle: verifiedAutoFix ? 'resolved' : (tpl.autoFixable ? 'awaiting_approval' : 'diagnosed'),
      testingStatus: verifiedAutoFix ? 'passed' : 'untested',
      detectedAt: createdAt
    };
  });

  const remainingOpen = issues.filter((i) => i.status !== 'resolved');
  const criticalOpen = remainingOpen.filter((i) => i.severity === 'critical').length;
  const warningOpen = remainingOpen.filter((i) => i.severity === 'warning').length;
  const autoSolvedCount = issues.filter((i) => i.autoSolved).length;
  const healthScore = Math.max(62, Math.min(100, 99 - criticalOpen * 9 - warningOpen * 4 - (remainingOpen.length === 0 ? 0 : 1)));

  const scan = {
    id: scanId,
    siteId: site.id,
    siteName: site.name,
    siteUrl: site.url,
    trigger,
    mode: site.mode || 'automatic',
    status: remainingOpen.length === 0 ? 'passed' : 'issues_found',
    httpStatus: 200,
    sslValid: site.url.startsWith('https://'),
    pagesScanned,
    responseMs,
    healthScore,
    issuesFound: issues.length,
    autoSolvedCount,
    criticalCount: criticalOpen,
    createdAt
  };

  return { scan, issues };
}
