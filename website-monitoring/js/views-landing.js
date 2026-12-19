import { INTEGRATION_PROVIDERS, PLAN_PRICING } from './api.js';
import { icons, providerIcon } from './icons.js';
import { esc, renderCodeDiffViewer, wmUrl } from './ui-charts.js';

export function renderLandingPage(state, renderHeader, renderFooter) {
  const demo = state.heroDemo;
  const monthly = !state.annualBilling;
  const isAuthenticated = Boolean(state.user && !state.user.isDemo);
  const realResult = demo.result;

  const previewIssues = realResult
    ? realResult.issues.slice(0, 4)
    : [
        {
          severity: 'critical',
          title: 'Low contrast text on primary CTA (Sample)',
          assignee: 'Design',
          selector: 'header .cta-button',
          lifecycle: 'awaiting_approval',
          rootCause: 'Sample example only: muted foreground contrast below WCAG 2.1 AA 4.5:1 threshold.'
        },
        {
          severity: 'critical',
          title: 'Broken internal link returns HTTP 404 (Sample)',
          assignee: 'Dev',
          selector: 'footer nav a[href="/pricing-legacy"]',
          lifecycle: 'fix_proposed',
          rootCause: 'Sample example only: navigation link resolves to retired slug.'
        },
        {
          severity: 'warning',
          title: 'Missing alt text on hero thumbnail (Sample)',
          assignee: 'Content',
          selector: 'main .product-grid img.thumb-card',
          lifecycle: 'diagnosed',
          rootCause: 'Sample example only: <img> lacks descriptive alt attribute.'
        }
      ];

  const sampleDiff = `@@ -14,3 +14,3 @@\n .hero-actions .btn-secondary {\n-  color: #94A3B8;\n+  color: #080F1E; /* Verified WCAG AA Contrast */\n }`;

  return `
    ${renderHeader()}

    <main>
      <!-- Hero Section -->
      <section class="hero-section" id="hero-scanner">
        <div class="container hero-grid">
          <div>
            <div class="pill-eyebrow">
              <span class="status-dot healthy"></span>
              <span>DetectBug by BuildMesh &bull; Detect Bugs. Protect Websites.</span>
            </div>
            <h1 class="hero-title">
              Your Website Deserves <span class="hero-accent">24/7 Protection.</span>
            </h1>
            <p class="hero-sub">
              Monitor uptime, detect technical problems, diagnose errors with AI, and keep your website healthy from one intelligent platform.
            </p>

            <form id="hero-scan-form" class="hero-scan-form" novalidate>
              <div class="hero-url-wrap">
                ${icons.globe}
                <label for="hero-url-input" class="sr-only">Website URL to scan with Quick Preview</label>
                <input id="hero-url-input" class="hero-scan-input" type="url" placeholder="https://yourwebsite.com" value="${esc(demo.url)}" required />
              </div>
              <button type="submit" class="btn btn-primary" ${demo.scanning ? 'disabled' : ''}>
                ${demo.scanning ? 'Running Real Scan...' : 'Run Quick Preview →'}
              </button>
            </form>

            ${
              demo.scanning
                ? `<div style="margin-bottom:14px;">
                    <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--muted);margin-bottom:6px;">
                      <span>${esc(demo.stageLabel || 'Running real HTTP, TLS, link & browser checks...')}</span>
                      <strong>${demo.progress}%</strong>
                    </div>
                    <div class="progress-track"><div class="progress-bar" style="width:${demo.progress}%"></div></div>
                  </div>`
                : ''
            }

            ${
              demo.error
                ? `<div class="notice-banner" role="alert" style="margin-bottom:14px;border-color:var(--danger-border);background:var(--danger-soft);color:var(--danger-ink);">
                    ${esc(demo.error)}
                  </div>`
                : ''
            }

            <div class="hero-subnote">
              ${
                isAuthenticated
                  ? `<span>✓ Signed in as <strong>${esc(state.user.name)}</strong> (${esc(state.user.plan)}) · Quick Preview runs live server checks directly</span>
                     <a href="${wmUrl('/dashboard')}" style="color:var(--cyan);font-weight:600;text-decoration:underline;">Open Dashboard →</a>`
                  : `<span>Free account + email verification required before running live Quick Preview checks</span>
                     <a href="${wmUrl('/signup?next=quick-preview')}" id="hero-demo-signup-link" style="color:var(--cyan);font-weight:600;text-decoration:underline;">Create Free Account →</a>`
              }
            </div>

            <div class="hero-actions">
              <a href="${wmUrl('/signup')}" class="btn btn-primary btn-lg">Start Free Monitoring</a>
              <button type="button" id="demo-login-btn-hero" class="btn btn-secondary btn-lg">${icons.play} Explore Demo Dashboard</button>
            </div>

            <div class="hero-kpis">
              <div class="hero-kpi"><strong>24/7 Uptime</strong><span>HTTP, TLS &amp; Latency</span></div>
              <div class="hero-kpi"><strong>JS &amp; Network</strong><span>Runtime failure checks</span></div>
              <div class="hero-kpi"><strong>AI Diagnostics</strong><span>Root cause + safe diff</span></div>
              <div class="hero-kpi"><strong>9 Integrations</strong><span>Slack, Jira, Linear +</span></div>
            </div>
          </div>

          <!-- Dashboard & Quick Preview Window -->
          <div class="telemetry-window" id="quick-preview-results">
            <div class="telemetry-chrome">
              <div style="display:flex;align-items:center;gap:8px;">
                <span class="window-dots" aria-hidden="true"><span></span><span></span><span></span></span>
                <span class="mono-text muted-text">${esc(realResult ? realResult.site.url : 'detectbug.dev — Telemetry Preview')}</span>
              </div>
              <span class="tag-badge ${realResult ? 'tag-success' : 'tag-info'}">
                ${realResult ? 'Live Quick Preview Scan' : 'Illustrative Preview Only'}
              </span>
            </div>

            <div class="telemetry-body">
              ${
                realResult
                  ? `<div class="telemetry-metrics-row">
                      <div class="telemetry-stat">
                        <small>Health Score</small>
                        <strong style="color:${realResult.scan.healthScore >= 85 ? 'var(--success)' : realResult.scan.healthScore >= 65 ? 'var(--warning)' : 'var(--danger)'};">${realResult.scan.healthScore}%</strong>
                      </div>
                      <div class="telemetry-stat">
                        <small>HTTP / Latency</small>
                        <strong>${realResult.scan.httpStatus || 'ERR'} · ${realResult.scan.responseMs} ms</strong>
                      </div>
                      <div class="telemetry-stat">
                        <small>SSL / Links / JS</small>
                        <strong>${realResult.scan.sslValid === null ? 'HTTP' : (realResult.scan.sslValid ? 'TLS OK' : 'TLS ERR')} · ${realResult.scan.brokenLinksCount} 404 · ${realResult.scan.jsErrorsCount || 0} JS</strong>
                      </div>
                    </div>
                    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;font-size:12px;">
                      <div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:8px;">
                        <span class="muted-text">Availability</span><br/>
                        <strong style="color:${realResult.scan.available ? 'var(--success)' : 'var(--danger)'};">${realResult.scan.available ? 'Online' : 'Unreachable'}</strong>
                      </div>
                      <div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:8px;">
                        <span class="muted-text">Failed Network</span><br/>
                        <strong>${realResult.scan.failedRequestsCount || 0} request(s)</strong>
                      </div>
                      <div style="background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:8px;">
                        <span class="muted-text">Accessibility</span><br/>
                        <strong>${realResult.scan.accessibilityCount || 0} issue(s)</strong>
                      </div>
                    </div>`
                  : `<div class="telemetry-metrics-row">
                      <div class="telemetry-stat">
                        <small>Sample Health</small>
                        <strong style="color:var(--cyan);">Sample Preview</strong>
                      </div>
                      <div class="telemetry-stat">
                        <small>Live Checks</small>
                        <strong>Auth Required</strong>
                      </div>
                      <div class="telemetry-stat">
                        <small>Browser Engine</small>
                        <strong>HTTP · TLS · DOM</strong>
                      </div>
                    </div>`
              }

              ${
                realResult && realResult.issues.length === 0
                  ? `<div class="diag-preview-row">
                      <div>
                        <div style="display:flex;align-items:center;gap:7px;">
                          <span class="status-dot healthy"></span>
                          <strong>No critical defects detected in Quick Preview</strong>
                        </div>
                        <div class="muted-text" style="font-size:12px;margin-top:4px;">Checked ${realResult.scan.pagesScanned} endpoint(s) · Add website inside your workspace for continuous daily/hourly monitoring.</div>
                      </div>
                      <span class="tag-badge tag-success">Passed</span>
                    </div>`
                  : previewIssues
                      .map(
                        (iss) => `
                  <div class="diag-preview-row">
                    <div style="min-width:0;">
                      <div style="display:flex;align-items:center;gap:7px;">
                        <span class="status-dot ${iss.severity === 'critical' ? 'critical' : 'warning'}"></span>
                        <strong style="font-size:13.5px;">${esc(iss.title)}</strong>
                      </div>
                      <div class="mono-text muted-text" style="font-size:11.5px;margin-top:3px;">${esc(iss.selector || iss.pageUrl || '')}</div>
                      ${iss.rootCause ? `<div class="muted-text" style="font-size:12px;margin-top:4px;">AI Root Cause: ${esc(iss.rootCause)}</div>` : ''}
                    </div>
                    <span class="tag-badge ${iss.severity === 'critical' ? 'tag-danger' : 'tag-warning'}">${esc(iss.assignee || 'Diagnosed')}</span>
                  </div>
                `
                      )
                      .join('')
              }

              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding-top:6px;border-top:1px solid var(--border);flex-wrap:wrap;">
                <span class="muted-text" style="font-size:12px;">${realResult ? 'Real server-side Quick Preview telemetry above' : 'Sample preview — create & verify a free account to run live scans'}</span>
                <a href="${isAuthenticated ? wmUrl('/dashboard') : wmUrl('/signup?next=quick-preview')}" class="btn btn-secondary btn-sm">${isAuthenticated ? 'Open Workspace →' : 'Verify & Scan →'}</a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 9 Integrations Strip -->
      <section class="trust-strip" id="integrations-bar" aria-label="Supported integrations">
        <div class="container trust-inner">
          <span class="trust-label">9 Workflow &amp; Alert Integrations in DetectBug</span>
          <div class="trust-chips">
            ${INTEGRATION_PROVIDERS.map(
              (p) => `
              <a href="${wmUrl(`/integrations?provider=${encodeURIComponent(p.id)}`)}" class="trust-chip">
                <span class="trust-chip-dot ${p.tier === 'free' ? 'free' : p.tier === 'pro' ? 'pro' : 'agency'}"></span>
                <span>${esc(p.name)}</span>
              </a>
            `
            ).join('')}
          </div>
        </div>
      </section>

      <!-- Monitoring Features Grid -->
      <section class="section" id="features-section">
        <div class="container">
          <div class="section-head">
            <div class="section-kicker">Website Monitoring Capabilities</div>
            <h2 class="section-title">Detect Bugs. Protect Websites. Every Layer Covered.</h2>
            <p class="section-desc">Built by BuildMesh on detectbug.dev — continuous backend checks catch outages, broken routes, JavaScript runtime errors, and WCAG accessibility failures early.</p>
          </div>

          <div class="cards-grid">
            <article class="feature-card">
              <div class="feat-icon blue">${icons.activity}</div>
              <h3>24/7 Uptime &amp; HTTP Status</h3>
              <p>Scheduled server-side HTTP status, availability, and latency monitoring across all verified customer websites on Daily, Hourly, or 15-minute cadences.</p>
            </article>
            <article class="feature-card">
              <div class="feat-icon green">${icons.shield}</div>
              <h3>SSL/TLS &amp; Security Checks</h3>
              <p>Automatic TLS handshake verification inspecting issuer trust and exact certificate expiration windows before browsers block traffic.</p>
            </article>
            <article class="feature-card">
              <div class="feat-icon indigo">${icons.link}</div>
              <h3>Broken Link Detection</h3>
              <p>Crawl internal navigation and content links automatically to isolate HTTP 404/5xx dead ends across live landing and product pages.</p>
            </article>
            <article class="feature-card">
              <div class="feat-icon red">${icons.alert}</div>
              <h3>JS Errors &amp; Failed Requests</h3>
              <p>Headless browser monitoring captures uncaught runtime console exceptions and failed subresource/API network requests automatically.</p>
            </article>
            <article class="feature-card">
              <div class="feat-icon amber">${icons.gauge}</div>
              <h3>Performance &amp; Accessibility</h3>
              <p>Track response time regressions alongside WCAG 2.1 AA color contrast ratios, viewport configuration, and missing image alt attributes.</p>
            </article>
            <article class="feature-card">
              <div class="feat-icon blue">${icons.cpu}</div>
              <h3>AI Diagnostics &amp; Alerts</h3>
              <p>Receive root-cause explanations, severity scoring, and instant alerts across Slack, Webhooks, GitHub Issues, Linear, Jira, Notion, Trello, ClickUp, and Asana.</p>
            </article>
          </div>
        </div>
      </section>

      <!-- How It Works -->
      <section class="section section-surface" id="how-it-works">
        <div class="container">
          <div class="section-head">
            <div class="section-kicker">How DetectBug Works</div>
            <h2 class="section-title">From domain verification to verified resolution in 3 steps</h2>
          </div>
          <div class="how-grid">
            <article class="step-card">
              <div class="step-badge">01</div>
              <h3>Verify Domain Ownership</h3>
              <p class="muted-text">Add your site URL and confirm ownership via HTML meta tag, well-known file, or DNS TXT record to unlock scheduled scans.</p>
            </article>
            <article class="step-card">
              <div class="step-badge">02</div>
              <h3>Continuous Multi-Layer Scans</h3>
              <p class="muted-text">DetectBug runs server-side availability, TLS, broken-link, performance, accessibility, JS runtime, and network request checks in the background.</p>
            </article>
            <article class="step-card">
              <div class="step-badge">03</div>
              <h3>AI Diagnosis &amp; Approved Auto-Fix</h3>
              <p class="muted-text">Review AI root-cause findings and code diffs in your Auto-Fix Center, approve changes explicitly, and verify fixes independently.</p>
            </article>
          </div>
        </div>
      </section>

      <!-- AI Diagnostics & Auto-Fix Preview -->
      <section class="section" id="autofix-showcase">
        <div class="container split-layout" style="align-items:center;">
          <div>
            <div class="section-kicker">AI Diagnostics &amp; Auto-Fix Center</div>
            <h2 class="section-title">Inspect root causes &amp; verify code diffs before anything touches production</h2>
            <p class="hero-sub" style="font-size:15px;">
              DetectBug never alters customer websites silently. Review every AI-proposed diff inside the Auto-Fix Center, grant explicit approval, run live verification tests, and roll back cleanly if needed.
            </p>
            <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:20px;">
              <div class="diag-box">
                <label>Root Cause &amp; Business Impact</label>
                <div style="font-size:13.5px;">Secondary button text below WCAG 2.1 AA contrast threshold harms mobile legibility and accessibility compliance.</div>
              </div>
              <div class="diag-box">
                <label>Independent Verification Gate</label>
                <div style="font-size:13.5px;">Every fix moves from <strong>Awaiting Approval</strong> to <strong>Testing</strong> and is marked <strong>Resolved</strong> only after post-patch re-scans verify the defect is gone.</div>
              </div>
            </div>
            <a href="${wmUrl('/signup')}" class="btn btn-primary">Create DetectBug Account →</a>
          </div>

          <div>
            <div class="panel-card" style="padding:18px;">
              <div class="panel-header" style="margin-bottom:12px;">
                <span style="font-weight:700;font-size:14px;">AI Fix Proposal &bull; Contrast Remediation</span>
                <span class="tag-badge tag-warning">Awaiting Approval</span>
              </div>
              ${renderCodeDiffViewer(sampleDiff, 'src/styles/buttons.css')}
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;justify-content:flex-end;">
                <span class="tag-badge tag-neutral">Requires Verification</span>
                <span class="tag-badge tag-info">Audit Trail Logged</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Preserved 3-Tier DetectBug SaaS Pricing Section -->
      <section class="section section-surface" id="pricing-section">
        <div class="container">
          <div class="section-head">
            <div class="section-kicker">Transparent DetectBug Monitoring Pricing</div>
            <h2 class="section-title">Start free, upgrade as your monitored fleet scales</h2>
            <p class="section-desc">Dedicated DetectBug SaaS plans by BuildMesh — PinSnap and AuditSnap Chrome extensions remain separate products with independent licensing.</p>
            <div class="billing-toggle" role="group" aria-label="Billing interval">
              <button type="button" class="billing-btn ${monthly ? 'active' : ''}" data-billing="monthly">Monthly</button>
              <button type="button" class="billing-btn ${!monthly ? 'active' : ''}" data-billing="annual">Annual (Save 20%)</button>
            </div>
          </div>

          <div class="cards-grid">
            <article class="price-card">
              <div>
                <div style="font-weight:700;font-size:16px;">Starter</div>
                <p class="muted-text" style="margin:4px 0 0;font-size:13.5px;">For personal sites &amp; core alert notifications</p>
              </div>
              <div class="price-amount">$0<span class="muted-text" style="font-size:14px;font-weight:500;"> / month</span></div>
              <ul class="price-list">
                <li>${icons.check} Up to 3 monitored websites</li>
                <li>${icons.check} Manual &amp; daily scheduled checks</li>
                <li>${icons.check} Slack and Custom Webhook notifications</li>
                <li>${icons.check} JSON and CSV report exports</li>
              </ul>
              <a href="${wmUrl('/signup')}" class="btn btn-secondary" style="margin-top:auto;">Start Free Account</a>
            </article>

            <article class="price-card featured">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <div style="font-weight:700;font-size:16px;">Pro</div>
                <span class="tag-badge tag-info">Recommended</span>
              </div>
              <p class="muted-text" style="margin:-8px 0 0;font-size:13.5px;">For growing product &amp; SaaS teams</p>
              <div>
                <div class="price-amount">$${monthly ? PLAN_PRICING.Pro.monthly : PLAN_PRICING.Pro.annual}<span class="muted-text" style="font-size:14px;font-weight:500;"> / month</span></div>
                ${!monthly ? `<div class="muted-text" style="font-size:12px;">Billed $${PLAN_PRICING.Pro.annualTotal} annually</div>` : ''}
              </div>
              <ul class="price-list">
                <li>${icons.check} Up to 25 monitored websites</li>
                <li>${icons.check} Hourly &amp; 15-minute automatic scans</li>
                <li>${icons.check} Auto-Solve functionality &amp; AI diffs</li>
                <li>${icons.check} GitHub, Linear, Notion and Trello</li>
                <li>${icons.check} Team issue assignment and triage</li>
              </ul>
              <button type="button" class="btn btn-primary" data-landing-plan="Pro" style="margin-top:auto;">Select Pro Plan →</button>
            </article>

            <article class="price-card">
              <div>
                <div style="font-weight:700;font-size:16px;">Agency</div>
                <p class="muted-text" style="margin:4px 0 0;font-size:13.5px;">For agencies managing full client fleets</p>
              </div>
              <div>
                <div class="price-amount">$${monthly ? PLAN_PRICING.Agency.monthly : PLAN_PRICING.Agency.annual}<span class="muted-text" style="font-size:14px;font-weight:500;"> / month</span></div>
                ${!monthly ? `<div class="muted-text" style="font-size:12px;">Billed $${PLAN_PRICING.Agency.annualTotal} annually</div>` : ''}
              </div>
              <ul class="price-list">
                <li>${icons.check} Unlimited client websites</li>
                <li>${icons.check} All Pro monitoring &amp; integrations</li>
                <li>${icons.check} Jira, ClickUp and Asana integrations</li>
                <li>${icons.check} Custom REST API and webhooks</li>
                <li>${icons.check} White-label scheduled reports</li>
              </ul>
              <button type="button" class="btn btn-secondary" data-landing-plan="Agency" style="margin-top:auto;">Select Agency Plan →</button>
            </article>
          </div>

          <div class="panel-card" style="margin-top:28px;">
            <div class="panel-header" style="margin-bottom:12px;">
              <h3 class="panel-title">Plan Comparison</h3>
              <span class="tag-badge tag-neutral">Checkout activates when Lemon Squeezy credentials are configured</span>
            </div>
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Capability</th>
                    <th>Starter ($0/mo)</th>
                    <th>Pro ($29/mo)</th>
                    <th>Agency ($79/mo)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr><td data-label="Capability"><strong>Monitored Websites</strong></td><td data-label="Starter">Up to 3 sites</td><td data-label="Pro">Up to 25 sites</td><td data-label="Agency">Unlimited sites</td></tr>
                  <tr><td data-label="Capability"><strong>Scan Schedule</strong></td><td data-label="Starter">Manual &amp; Daily</td><td data-label="Pro">Hourly &amp; 15-min Auto</td><td data-label="Agency">Hourly &amp; 15-min Auto</td></tr>
                  <tr><td data-label="Capability"><strong>AI Diagnostics &amp; Auto-Solve</strong></td><td data-label="Starter">Diagnostics Preview</td><td data-label="Pro">Full AI Auto-Solve</td><td data-label="Agency">Full AI Auto-Solve + SLA</td></tr>
                  <tr><td data-label="Capability"><strong>Alert &amp; Dev Integrations</strong></td><td data-label="Starter">Slack, Webhook</td><td data-label="Pro">+ GitHub, Linear, Notion, Trello</td><td data-label="Agency">+ Jira, ClickUp, Asana</td></tr>
                  <tr><td data-label="Capability"><strong>Exports &amp; API</strong></td><td data-label="Starter">JSON &amp; CSV</td><td data-label="Pro">JSON, CSV &amp; Team Triage</td><td data-label="Agency">Custom REST API + White-Label</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      <!-- FAQ -->
      <section class="section" id="faq-section">
        <div class="container">
          <div class="section-head">
            <div class="section-kicker">Frequently Asked Questions</div>
            <h2 class="section-title">Everything you need to know about DetectBug</h2>
          </div>
          <div class="faq-list">
            <details class="faq-item" open>
              <summary><span>Why does Quick Preview require a verified account?</span><span>+</span></summary>
              <p>Quick Preview executes real server-side HTTP, TLS, link crawl, and headless browser diagnostics against your entered URL. Requiring a free verified DetectBug account prevents automated scan abuse and returns you straight to your scan report as soon as you register.</p>
            </details>
            <details class="faq-item">
              <summary><span>Does DetectBug monitor my websites when my browser is closed?</span><span>+</span></summary>
              <p>Yes. When hosted with the DetectBug backend (detectbug.dev API / server scheduler or cron worker), monitoring jobs run continuously on your configured Daily, Hourly, or 15-minute cadence with duplicate-scan locking and alert delivery.</p>
            </details>
            <details class="faq-item">
              <summary><span>Are PinSnap and AuditSnap subscriptions separate from DetectBug?</span><span>+</span></summary>
              <p>Yes. DetectBug (operated by BuildMesh at detectbug.dev) has its own plans, Lemon Squeezy license keys, and accounts, completely independent from PinSnap and AuditSnap Chrome extension licenses.</p>
            </details>
            <details class="faq-item">
              <summary><span>Does Auto-Fix modify my live code automatically without permission?</span><span>+</span></summary>
              <p>Never. DetectBug keeps fixes in <strong>Awaiting Approval</strong> with a full unified diff until an authorized user approves execution and an independent verification re-scan passes.</p>
            </details>
          </div>
        </div>
      </section>

      <!-- Final CTA -->
      <section class="section section-surface">
        <div class="container">
          <div class="cta-band">
            <div class="section-kicker" style="margin-bottom:8px;">DetectBug by BuildMesh</div>
            <h2>Ready for 24/7 Website Protection?</h2>
            <p>Create your free Starter workspace, verify your domain, and catch broken links, JS errors, and downtime before customers notice.</p>
            <div style="display:flex;justify-content:center;gap:12px;flex-wrap:wrap;">
              <a href="${wmUrl('/signup')}" class="btn btn-primary btn-lg">Start Free Account →</a>
              <a href="${wmUrl('/login')}" class="btn btn-secondary btn-lg">Log In to Dashboard</a>
            </div>
          </div>
        </div>
      </section>
    </main>

    ${renderFooter()}
  `;
}
