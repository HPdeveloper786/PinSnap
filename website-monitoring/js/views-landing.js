import { INTEGRATION_PROVIDERS, PLAN_PRICING } from './api.js';
import { icons, providerIcon } from './icons.js';
import { esc, renderCodeDiffViewer } from './ui-charts.js';

export function renderLandingPage(state, renderHeader, renderFooter) {
  const demo = state.heroDemo;
  const monthly = !state.annualBilling;
  const previewIssues = demo.result
    ? demo.result.issues.slice(0, 3)
    : [
        {
          severity: 'critical',
          title: 'Low contrast text on primary CTA',
          assignee: 'Design',
          selector: 'header .cta-button',
          lifecycle: 'awaiting_approval',
          rootCause: 'Foreground slate token #64748b measures 2.9:1 against surface.'
        },
        {
          severity: 'critical',
          title: 'Broken internal link returns HTTP 404',
          assignee: 'Dev',
          selector: 'footer nav a[href="/pricing-legacy"]',
          lifecycle: 'fix_proposed',
          rootCause: 'Footer anchor points to retired slug /pricing-legacy.'
        },
        {
          severity: 'warning',
          title: 'Missing alt text on product thumbnail',
          assignee: 'Content',
          selector: 'main .product-grid img.thumb-card',
          lifecycle: 'diagnosed',
          rootCause: 'Media component renders <img> without bound alt text.'
        }
      ];

  const sampleDiff = `@@ -14,3 +14,3 @@\n .hero-actions .btn-secondary {\n-  color: #64748b;\n+  color: #0f172a; /* Verified WCAG AA 11.4:1 */\n }`;

  return `
    ${renderHeader()}

    <main>
      <!-- Hero Section -->
      <section class="hero-section" id="hero-scanner">
        <div class="container hero-grid">
          <div>
            <div class="pill-eyebrow">
              <span class="status-dot healthy"></span>
              <span>AI-Powered Website Monitoring SaaS</span>
            </div>
            <h1 class="hero-title">
              Monitor your websites. Detect problems automatically. <span class="hero-accent">Diagnose issues with AI.</span>
            </h1>
            <p class="hero-sub">
              Fix regressions before they impact your customers. Continuous checks track availability, response latency, broken links, WCAG accessibility, and SEO health — with AI root-cause diagnosis and approval-gated fix patches.
            </p>

            <form id="hero-scan-form" class="hero-scan-form" novalidate>
              <div class="hero-url-wrap">
                ${icons.globe}
                <label for="hero-url-input" class="sr-only">Website URL to scan</label>
                <input id="hero-url-input" class="hero-scan-input" type="url" placeholder="https://yourwebsite.com" value="${esc(demo.url)}" required />
              </div>
              <button type="submit" class="btn btn-primary" ${demo.scanning ? 'disabled' : ''}>
                ${demo.scanning ? 'Running Check...' : 'Run Quick Preview →'}
              </button>
            </form>

            ${
              demo.scanning
                ? `<div style="margin-bottom:14px;">
                    <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--muted);margin-bottom:6px;">
                      <span>${esc(demo.stageLabel)}</span>
                      <strong>${demo.progress}%</strong>
                    </div>
                    <div class="progress-track"><div class="progress-bar" style="width:${demo.progress}%"></div></div>
                  </div>`
                : ''
            }

            <div class="hero-subnote">
              ${
                state.user && !state.user.isDemo
                  ? `<span>✓ Signed in as <strong>${esc(state.user.name)}</strong> (${esc(state.user.plan)})</span>
                     <a href="#/dashboard" style="color:var(--primary);font-weight:600;text-decoration:underline;">Open Dashboard →</a>`
                  : `<span>Starter (Free): Up to 3 websites · Manual &amp; Daily checks</span>
                     <a href="#/signup" id="hero-demo-signup-link" style="color:var(--primary);font-weight:600;text-decoration:underline;">Create Free Account →</a>`
              }
            </div>

            <div class="hero-actions">
              <a href="#/signup" class="btn btn-primary btn-lg">Start Free Account</a>
              <button type="button" id="demo-login-btn-hero" class="btn btn-secondary btn-lg">${icons.play} Explore Read-Only Demo</button>
            </div>

            <div class="hero-kpis">
              <div class="hero-kpi"><strong>Up to 3 Sites</strong><span>Starter free plan</span></div>
              <div class="hero-kpi"><strong>AI Diagnosis</strong><span>Root cause + impact</span></div>
              <div class="hero-kpi"><strong>Auto-Fix Diffs</strong><span>Approval-gated PRs</span></div>
              <div class="hero-kpi"><strong>9 Integrations</strong><span>Slack, Jira, Linear +</span></div>
            </div>
          </div>

          <!-- Enterprise Telemetry Window -->
          <div class="telemetry-window">
            <div class="telemetry-chrome">
              <div style="display:flex;align-items:center;gap:8px;">
                <span class="window-dots" aria-hidden="true"><span></span><span></span><span></span></span>
                <span class="mono-text muted-text">${esc(demo.result ? demo.result.site.url : 'https://yourstore.com')}</span>
              </div>
              <span class="tag-badge tag-info">${demo.result ? 'Simulated Preview Scan' : 'Sample Telemetry Preview'}</span>
            </div>

            <div class="telemetry-body">
              <div class="telemetry-metrics-row">
                <div class="telemetry-stat">
                  <small>Health Score</small>
                  <strong style="color:var(--success);">${demo.result ? `${demo.result.scan.healthScore}%` : '86%'}</strong>
                </div>
                <div class="telemetry-stat">
                  <small>Response Time</small>
                  <strong>${demo.result ? `${demo.result.scan.responseMs} ms` : '184 ms'}</strong>
                </div>
                <div class="telemetry-stat">
                  <small>Issues Detected</small>
                  <strong>${demo.result ? demo.result.issues.length : 3} open</strong>
                </div>
              </div>

              ${previewIssues
                .map(
                  (iss) => `
                <div class="diag-preview-row">
                  <div style="min-width:0;">
                    <div style="display:flex;align-items:center;gap:7px;">
                      <span class="status-dot ${iss.severity === 'critical' ? 'critical' : 'warning'}"></span>
                      <strong style="font-size:13.5px;">${esc(iss.title)}</strong>
                    </div>
                    <div class="mono-text muted-text" style="font-size:11.5px;margin-top:3px;">${esc(iss.selector)}</div>
                    ${iss.rootCause ? `<div class="muted-text" style="font-size:12px;margin-top:4px;">AI Root Cause: ${esc(iss.rootCause)}</div>` : ''}
                  </div>
                  <span class="tag-badge ${iss.severity === 'critical' ? 'tag-danger' : 'tag-warning'}">${esc(iss.assignee || 'Diagnosed')}</span>
                </div>
              `
                )
                .join('')}

              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding-top:6px;border-top:1px solid var(--border);flex-wrap:wrap;">
                <span class="muted-text" style="font-size:12px;">Preview telemetry · Create an account to monitor your real domains</span>
                <a href="${state.user && !state.user.isDemo ? '#/dashboard' : '#/signup'}" class="btn btn-secondary btn-sm">Open Workspace →</a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- 9 Integrations Strip -->
      <section class="trust-strip" aria-label="Supported integrations">
        <div class="container trust-inner">
          <span class="trust-label">Connects With 9 Workflow &amp; Alert Integrations</span>
          <div class="trust-chips">
            ${INTEGRATION_PROVIDERS.map(
              (p) => `
              <a href="#/integrations?provider=${esc(p.id)}" class="trust-chip">
                <span class="trust-chip-dot ${p.tier === 'free' ? 'free' : p.tier === 'pro' ? 'pro' : 'agency'}"></span>
                <span>${esc(p.name)}</span>
              </a>
            `
            ).join('')}
          </div>
        </div>
      </section>

      <!-- Product Overview & Capabilities -->
      <section class="section">
        <div class="container">
          <div class="section-head">
            <div class="section-kicker">Monitoring Platform Capabilities</div>
            <h2 class="section-title">End-to-end observability, AI diagnostics &amp; safe remediation</h2>
            <p class="section-desc">Built independently for Website Monitoring — detect regressions quickly, diagnose root causes clearly, and verify fixes with confidence.</p>
          </div>

          <div class="cards-grid">
            <article class="feature-card">
              <div class="feat-icon blue">${icons.activity}</div>
              <h3>Continuous Uptime &amp; Latency</h3>
              <p>Scheduled HTTP, TLS, and multi-page response checks across all monitored client websites on Daily, Hourly, or 15-minute cadences.</p>
            </article>
            <article class="feature-card">
              <div class="feat-icon green">${icons.shield}</div>
              <h3>Website Health Scoring</h3>
              <p>Track unified health metrics combining uptime percentage, response latency, WCAG 2.1 AA contrast, broken 404 routes, and SEO metadata.</p>
            </article>
            <article class="feature-card">
              <div class="feat-icon indigo">${icons.cpu}</div>
              <h3>AI Diagnostics Engine</h3>
              <p>Every issue includes possible root cause, business impact analysis, affected element selector, and actionable engineering guidance.</p>
            </article>
            <article class="feature-card">
              <div class="feat-icon amber">${icons.wrench}</div>
              <h3>Approval-Gated Auto-Fix Center</h3>
              <p>Review AI-generated code diffs, approve or reject changes, run verification tests, trigger authorized GitHub PRs, and roll back safely.</p>
            </article>
            <article class="feature-card">
              <div class="feat-icon red">${icons.alert}</div>
              <h3>Structured Issue Lifecycle</h3>
              <p>Full incident traceability across Detected, Investigating, Diagnosed, Fix Proposed, Awaiting Approval, Testing, Resolved, and Failed.</p>
            </article>
            <article class="feature-card">
              <div class="feat-icon slate">${icons.link}</div>
              <h3>9 Team &amp; Alert Integrations</h3>
              <p>Route alerts and verified fix updates to Slack, Custom Webhook, GitHub Issues, Linear, Notion, Trello, Jira, ClickUp, and Asana.</p>
            </article>
          </div>
        </div>
      </section>

      <!-- AI Diagnostics & Auto-Fix Preview -->
      <section class="section section-surface" id="autofix-showcase">
        <div class="container split-layout" style="align-items:center;">
          <div>
            <div class="section-kicker">AI Diagnostics &amp; Auto-Fix Center</div>
            <h2 class="section-title">Inspect root causes &amp; verify code diffs before anything touches production</h2>
            <p class="hero-sub" style="font-size:15px;">
              Production changes never apply silently. Review every proposed patch inside the Auto-Fix Center, approve changes, execute verification tests, and keep complete rollback control.
            </p>
            <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:20px;">
              <div class="diag-box">
                <label>Root Cause &amp; Business Impact</label>
                <div style="font-size:13.5px;">Secondary button text (2.9:1 contrast) fails WCAG AA on mobile checkout screens, risking accessibility complaints and drop-offs.</div>
              </div>
              <div class="diag-box">
                <label>Authorization &amp; Verification Policy</label>
                <div style="font-size:13.5px;">Issues stay in <strong>Awaiting Approval</strong> or <strong>Testing</strong> until verified checks pass — failed tests remain marked <strong>Failed</strong>.</div>
              </div>
            </div>
            <a href="#/signup" class="btn btn-primary">Create Workspace Account →</a>
          </div>

          <div>
            <div class="panel-card" style="padding:18px;">
              <div class="panel-header" style="margin-bottom:12px;">
                <span style="font-weight:700;font-size:14px;">AI Fix Proposal · Contrast Remediation</span>
                <span class="tag-badge tag-warning">Awaiting Approval</span>
              </div>
              ${renderCodeDiffViewer(sampleDiff, 'src/styles/buttons.css')}
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;justify-content:flex-end;">
                <span class="tag-badge tag-neutral">Requires Verification</span>
                <span class="tag-badge tag-info">GitHub PR Ready (When Authorized)</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Preserved 3-Tier SaaS Pricing Section -->
      <section class="section" id="pricing-section">
        <div class="container">
          <div class="section-head">
            <div class="section-kicker">Transparent Website Monitoring Pricing</div>
            <h2 class="section-title">Start free, upgrade as your monitored sites grow</h2>
            <p class="section-desc">Independent Website Monitoring SaaS plans — PinSnap and AuditSnap Chrome extensions remain separate products.</p>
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
              <a href="#/signup" class="btn btn-secondary" style="margin-top:auto;">Start Free Account</a>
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

          <!-- Clear Feature Comparison Matrix -->
          <div class="panel-card" style="margin-top:28px;">
            <div class="panel-header" style="margin-bottom:12px;">
              <h3 class="panel-title">Plan Comparison</h3>
              <span class="tag-badge tag-neutral">Checkout disabled until Lemon Squeezy credentials are configured</span>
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
    </main>

    ${renderFooter()}
  `;
}
