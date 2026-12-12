/**
 * Client-side website scan simulator for standalone frontend mode.
 * When connected to a real backend (mode: 'remote'), POST /api/sites/:id/scan replaces this.
 */

const ISSUE_TEMPLATES = [
  {
    category: 'Accessibility',
    severity: 'critical',
    title: 'Low contrast text on primary button',
    description: 'Foreground-to-background contrast ratio measured at 2.9:1, below the WCAG AA 4.5:1 threshold.',
    selector: 'header .cta-button, .hero-actions .btn-secondary',
    recommendation: 'Darken button text to #0F172A or increase background opacity to improve legibility.',
    assignee: 'Design',
    checkKey: 'accessibility',
    autoFixable: true,
    autoFixPatch: {
      summary: 'Updated button foreground token to #0F172A (contrast ratio raised from 2.9:1 to 11.4:1).',
      diff: '- color: #64748b;\n+ color: #0f172a; /* Auto-Solved: WCAG AA 11.4:1 */'
    }
  },
  {
    category: 'Broken Links',
    severity: 'critical',
    title: 'Broken internal link returns HTTP 404',
    description: 'Anchor link points to /pricing-legacy which returned HTTP 404 Not Found during crawl.',
    selector: 'footer nav a[href="/pricing-legacy"]',
    recommendation: 'Update the href to /pricing or configure a 301 redirect at the web server.',
    assignee: 'Dev',
    checkKey: 'links',
    autoFixable: true,
    autoFixPatch: {
      summary: 'Remapped broken /pricing-legacy route to active /pricing canonical path and added 301 rule.',
      diff: '- <a href="/pricing-legacy">Pricing</a>\n+ <a href="/pricing">Pricing</a>'
    }
  },
  {
    category: 'Accessibility',
    severity: 'warning',
    title: 'Missing alt text on product thumbnail',
    description: 'Image element lacks a descriptive alt attribute, impacting screen reader navigation.',
    selector: 'main .product-grid img.thumb-card:nth-child(2)',
    recommendation: 'Add a concise alt="Product dashboard preview" attribute or alt="" if decorative.',
    assignee: 'Content',
    checkKey: 'accessibility',
    autoFixable: true,
    autoFixPatch: {
      summary: 'Injected semantic alt="Product dashboard preview" attribute onto thumbnail image.',
      diff: '- <img class="thumb-card" src="/img/dash.png">\n+ <img class="thumb-card" src="/img/dash.png" alt="Product dashboard preview">'
    }
  },
  {
    category: 'Content & SEO',
    severity: 'warning',
    title: 'Duplicate meta description across subpages',
    description: 'Multiple crawled pages share the identical meta description tag.',
    selector: 'head > meta[name="description"]',
    recommendation: 'Provide unique 140–160 character summaries tailored to each landing route.',
    assignee: 'Content',
    checkKey: 'content',
    autoFixable: true,
    autoFixPatch: {
      summary: 'Generated route-specific meta description tag (148 chars) to eliminate duplication.',
      diff: '- <meta name="description" content="Welcome to our site">\n+ <meta name="description" content="Compare plans, automated uptime checks, and monitoring reports for your site.">'
    }
  },
  {
    category: 'Performance & SSL',
    severity: 'info',
    title: 'Uncompressed hero image exceeds 420 KB',
    description: 'Hero banner asset is served as PNG instead of WebP/AVIF, adding ~280 ms to LCP.',
    selector: 'section.hero img.hero-visual',
    recommendation: 'Convert image to WebP or AVIF and add explicit width/height attributes.',
    assignee: 'Dev',
    checkKey: 'performance',
    autoFixable: false,
    autoFixPatch: null
  },
  {
    category: 'Broken Links',
    severity: 'warning',
    title: 'External documentation link timed out',
    description: 'Outbound reference timed out after 5,000 ms while verifying external link integrity.',
    selector: '.docs-banner a[rel="noopener"]',
    recommendation: 'Verify the external target URL is still live or replace with an archived/updated link.',
    assignee: 'Content',
    checkKey: 'links',
    autoFixable: false,
    autoFixPatch: null
  },
  {
    category: 'Accessibility',
    severity: 'critical',
    title: 'Icon-only menu toggle missing aria-label',
    description: 'Mobile navigation button has no accessible name for assistive technologies.',
    selector: 'header button.mobile-toggle',
    recommendation: 'Add aria-label="Open navigation menu" and aria-expanded state.',
    assignee: 'Dev',
    checkKey: 'accessibility',
    autoFixable: true,
    autoFixPatch: {
      summary: 'Added aria-label="Open navigation menu" and aria-expanded="false" to button.',
      diff: '- <button class="mobile-toggle">\n+ <button class="mobile-toggle" aria-label="Open navigation menu" aria-expanded="false">'
    }
  },
  {
    category: 'Content & SEO',
    severity: 'info',
    title: 'Heading hierarchy skips from H1 to H3',
    description: 'Section heading uses <h3> directly inside main content without a preceding <h2>.',
    selector: 'main section.testimonials h3',
    recommendation: 'Use <h2> for top-level sections and reserve <h3> for nested cards.',
    assignee: 'Design',
    checkKey: 'content',
    autoFixable: true,
    autoFixPatch: {
      summary: 'Promoted section heading tag from <h3> to <h2> to preserve sequential outline.',
      diff: '- <h3 class="section-heading">Customer Reviews</h3>\n+ <h2 class="section-heading">Customer Reviews</h2>'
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
    return {
      summary: issue.resolutionNote || 'Automated fix applied.',
      diff: issue.fixDiff || ''
    };
  }
  const tpl = ISSUE_TEMPLATES.find((t) => t.title === issue.title || (t.category === issue.category && t.autoFixable));
  if (tpl && tpl.autoFixPatch) return tpl.autoFixPatch;
  return {
    summary: `Applied automated remediation for ${issue.category} (${issue.selector || 'target element'}).`,
    diff: `/* Auto-Solved rule applied for: ${issue.title} */\n${issue.recommendation || 'Resolved via automated policy.'}`
  };
}

export async function runLocalScanSimulation(site, onProgress, options = {}) {
  const autoSolveEnabled = typeof options.autoSolve === 'boolean'
    ? options.autoSolve
    : (site.mode === 'automatic' && site.autoSolve !== false);
  const trigger = options.trigger || (site.mode === 'automatic' ? 'automatic' : 'manual');

  const stages = [
    { pct: 18, label: 'Resolving DNS & verifying SSL certificate...' },
    { pct: 40, label: 'Crawling pages & checking HTTP status codes...' },
    { pct: 62, label: 'Running WCAG accessibility & contrast checks...' },
    { pct: 80, label: 'Auditing broken links, alt text, and metadata...' }
  ];
  if (autoSolveEnabled) {
    stages.push({ pct: 94, label: 'Auto-solving detected issues & verifying fixes...' });
  }
  stages.push({ pct: 100, label: 'Finalizing monitoring report...' });

  const stepDelay = options.fast ? 80 : 220;
  for (const stage of stages) {
    if (typeof onProgress === 'function') onProgress(stage);
    await new Promise((r) => setTimeout(r, stepDelay));
  }

  const seed = hashString(site.url + ':' + Date.now().toString().slice(0, -2) + ':' + Math.random().toString(36).slice(2, 6));
  const enabledChecks = new Set(site.checks && site.checks.length ? site.checks : ['accessibility', 'links', 'content', 'performance']);
  const candidates = ISSUE_TEMPLATES.filter((t) => enabledChecks.has(t.checkKey));
  const pool = candidates.length ? candidates : ISSUE_TEMPLATES;

  const issueCount = 2 + (seed % 3); // 2 to 4 issues per scan
  const picked = [];
  for (let i = 0; i < issueCount; i += 1) {
    const tpl = pool[(seed + i * 3) % pool.length];
    if (!picked.some((p) => p.title === tpl.title)) {
      picked.push(tpl);
    }
  }

  const pagesScanned = 8 + (seed % 18);
  const responseMs = 140 + (seed % 260);
  const scanId = 'scan_' + Date.now() + '_' + (seed % 1000);
  const createdAt = new Date().toISOString();
  const basePath = ['/', '/pricing', '/features', '/about', '/contact'][seed % 5];

  const issues = picked.map((tpl, idx) => {
    const solvedNow = Boolean(autoSolveEnabled && tpl.autoFixable);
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
      recommendation: tpl.recommendation,
      assignee: solvedNow ? 'Auto-Solver' : tpl.assignee,
      autoFixable: Boolean(tpl.autoFixable),
      autoSolved: solvedNow,
      resolvedBy: solvedNow ? 'Auto-Solver' : null,
      resolvedAt: solvedNow ? createdAt : null,
      resolutionNote: solvedNow && tpl.autoFixPatch ? tpl.autoFixPatch.summary : '',
      fixDiff: tpl.autoFixPatch ? tpl.autoFixPatch.diff : '',
      status: solvedNow ? 'resolved' : 'open',
      detectedAt: createdAt
    };
  });

  const remainingOpen = issues.filter((i) => i.status !== 'resolved');
  const criticalOpen = remainingOpen.filter((i) => i.severity === 'critical').length;
  const warningOpen = remainingOpen.filter((i) => i.severity === 'warning').length;
  const autoSolvedCount = issues.filter((i) => i.autoSolved).length;
  const healthScore = Math.max(58, Math.min(100, 99 - criticalOpen * 9 - warningOpen * 4 - (remainingOpen.length === 0 ? 0 : 1)));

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
