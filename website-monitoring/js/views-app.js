import { PLAN_RULES, PLAN_PRICING, INTEGRATION_PROVIDERS, canAccessTier, getBackendConfig, getMonitoringMissingLsFields, isMonitoringCheckoutConfigured } from './api.js';
import { icons, providerIcon } from './icons.js';
import { LIFECYCLE_STAGES, getSuggestedAutoFix } from './scanner.js';
import { esc, formatTime, getLifecycleBadge, renderInlineHealth, renderCodeDiffViewer, renderAnalyticsCharts, wmUrl } from './ui-charts.js';

function getInitialsTag(name) {
  return String(name || 'W').trim().slice(0, 2).toUpperCase();
}

function formatNextRun(site) {
  if (!site.active) return 'Paused';
  if (site.mode === 'manual') return 'Manual only';
  if (!site.nextScanAt) return `Scheduled (${site.schedule || 'Daily'})`;
  const diffMin = Math.round((new Date(site.nextScanAt).getTime() - Date.now()) / 60000);
  if (diffMin <= 0) return 'Due now';
  if (diffMin < 60) return `In ${diffMin}m`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 48) return `In ${diffHr}h`;
  return new Date(site.nextScanAt).toLocaleDateString();
}

function renderSeverityBadge(sev) {
  if (sev === 'critical') return '<span class="tag-badge tag-danger">Critical</span>';
  if (sev === 'warning') return '<span class="tag-badge tag-warning">Warning</span>';
  return '<span class="tag-badge tag-neutral">Info</span>';
}

function getSiteHealthLabel(site, openIssuesForSite) {
  if (site.lastScanAt == null && site.healthScore == null) {
    return { text: 'Not Scanned', cls: 'tag-neutral', dot: 'info' };
  }
  if ((site.uptime ?? 100) < 95 || (site.healthScore ?? 100) < 70) {
    return { text: 'Downtime / Critical', cls: 'tag-danger', dot: 'critical' };
  }
  if (openIssuesForSite > 0 || (site.healthScore ?? 100) < 90) {
    return { text: 'Warning', cls: 'tag-warning', dot: 'warning' };
  }
  return { text: 'Healthy', cls: 'tag-success', dot: 'healthy' };
}

export function renderIssuesTable(issues, options = {}) {
  if (!issues.length) {
    return `
      <div class="empty-state">
        <p class="muted-text" style="margin:0;">No issues match the selected filters.</p>
      </div>
    `;
  }
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Issue &amp; Affected URL</th>
            <th>Website</th>
            <th>Severity</th>
            <th>AI Diagnosis</th>
            <th>Lifecycle</th>
            <th>Detected</th>
            <th class="text-right">Action</th>
          </tr>
        </thead>
        <tbody>
          ${issues
            .map((i) => {
              const lc = getLifecycleBadge(i.lifecycle);
              return `
                <tr>
                  <td data-label="Issue">
                    <div style="font-weight:700;">${esc(i.title)}</div>
                    <div class="mono-text muted-text" style="font-size:11.5px;">${esc(i.pageUrl || i.selector)}</div>
                    ${Array.isArray(i.syncedLinks) && i.syncedLinks.length ? `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;">${i.syncedLinks.map((lk) => `<span class="tag-badge tag-success" style="font-size:10.5px;">${esc(lk.provider)}: ${esc(lk.externalId || 'synced')}</span>`).join('')}</div>` : ''}
                  </td>
                  <td data-label="Website">${esc(i.siteName)}</td>
                  <td data-label="Severity">${renderSeverityBadge(i.severity)}</td>
                  <td data-label="AI Diagnosis">
                    <span class="tag-badge tag-info">${esc(i.aiConfidence || 'Diagnosed')}</span>
                  </td>
                  <td data-label="Lifecycle"><span class="tag-badge ${lc.cls}">${esc(lc.label)}</span></td>
                  <td data-label="Detected" class="muted-text">${formatTime(i.detectedAt)}</td>
                  <td data-label="Action" class="text-right">
                    <div style="display:inline-flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                      <button type="button" class="btn btn-secondary btn-sm" data-open-issue="${esc(i.id)}">Inspect</button>
                      ${options.showAutoFixLink ? `<button type="button" class="btn btn-primary btn-sm" data-goto-autofix="${esc(i.id)}">Auto-Fix</button>` : ''}
                    </div>
                  </td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

export function renderOverviewView(state) {
  const cfg = getBackendConfig();
  const isRemote = cfg.mode === 'remote';
  const sites = state.sites;
  const openIssues = state.issues.filter((i) => i.status !== 'resolved');
  const resolvedIssues = state.issues.filter((i) => i.status === 'resolved');
  const verifiedResolvedCount = resolvedIssues.filter((i) => i.testingStatus === 'passed').length;

  const m = state.metrics;
  const healthySites = m ? m.healthyWebsites : sites.filter((s) => {
    const cnt = openIssues.filter((i) => i.siteId === s.id).length;
    return typeof s.healthScore === 'number' && s.healthScore >= 90 && cnt === 0 && (s.uptime ?? 100) >= 95;
  }).length;
  const downtimeSites = m ? m.downtimeWebsites : sites.filter((s) => s.lastScanAt && ((s.uptime ?? 100) < 95 || (typeof s.healthScore === 'number' && s.healthScore < 70))).length;
  const warningSites = m ? m.warningWebsites : Math.max(0, sites.filter((s) => typeof s.healthScore === 'number').length - healthySites - downtimeSites);
  const autoSitesCount = sites.filter((s) => s.active && s.mode === 'automatic').length;
  const latestScan = state.scans[0] || null;
  const anyVerifiedSite = sites.some((s) => s.verified);
  const anyVerifiedInteg = state.integrations.some((i) => i.verified);

  // Recent Activity Feed assembled purely from real database audit_logs / workspace events
  const activityEvents = (state.activity && state.activity.length)
    ? state.activity.slice(0, 8).map((ev) => {
        const st = String(ev.status || '').toLowerCase();
        const badge = st === 'passed'
          ? { cls: 'tag-success', label: ev.eventType === 'fix.verified' ? 'Fix Verified' : ev.eventType === 'site.verified' ? 'Verified' : 'Passed' }
          : st === 'failed' || st === 'critical'
            ? { cls: 'tag-danger', label: ev.eventType === 'scan.failed' ? 'Scan Failed' : ev.eventType?.includes('verify') ? 'Failed' : 'Critical' }
            : st === 'warning'
              ? { cls: 'tag-warning', label: 'Warning' }
              : { cls: 'tag-info', label: 'Activity' };
        return {
          time: ev.createdAt,
          badge,
          title: ev.title,
          meta: [ev.siteName, ev.siteUrl, ev.actor].filter(Boolean).join(' · ')
        };
      })
    : [
        ...state.issues.slice(0, 4).map((iss) => ({
          time: iss.resolvedAt || iss.detectedAt,
          badge: iss.status === 'resolved' ? { cls: 'tag-success', label: 'Fix Verified' } : { cls: 'tag-danger', label: 'Issue Detected' },
          title: iss.title,
          meta: `${iss.siteName} (${iss.siteUrl || iss.pageUrl || ''}) · ${getLifecycleBadge(iss.lifecycle).label}`
        })),
        ...state.scans.slice(0, 3).map((sc) => ({
          time: sc.createdAt,
          badge: sc.status === 'passed' ? { cls: 'tag-success', label: 'Scan Passed' } : sc.status === 'failed' ? { cls: 'tag-danger', label: 'Scan Failed' } : { cls: 'tag-warning', label: 'Issues Found' },
          title: `${sc.siteName} check (${sc.pagesScanned} pages, ${sc.responseMs} ms)`,
          meta: `${sc.siteUrl} · ${sc.trigger === 'automatic' ? 'Scheduled Auto-Scan' : 'Manual Check'} · Health ${sc.healthScore}%`
        })),
        ...state.integrationLogs.slice(0, 3).map((lg) => ({
          time: lg.createdAt,
          badge: lg.status === 'failed' ? { cls: 'tag-danger', label: 'Integration Error' } : { cls: 'tag-info', label: 'Integration' },
          title: `${lg.provider}: ${lg.summary}`,
          meta: lg.event
        }))
      ]
        .sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0))
        .slice(0, 8);

  return `
    ${
      !state.user.isDemo && !isRemote
        ? `<section class="notice-banner info" role="status" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:0;">
            <div><strong>Local Preview Mode (Browser Storage):</strong> Connect your PHP or Node Backend REST API to monitor live URLs, inspect TLS certificates, run background schedules, and store authentic database records.</div>
            <a href="${wmUrl('/settings')}" class="btn btn-secondary btn-sm">Configure Backend API →</a>
          </section>`
        : ''
    }
    ${
      !state.user.isDemo && sites.length === 0
        ? `<section class="panel-card">
            <div class="panel-header">
              <div>
                <h2 class="panel-title">Website Monitoring Onboarding Guide</h2>
                <p class="muted-text" style="margin:3px 0 0;font-size:13px;">Complete these 4 steps to start monitoring your first live domain.</p>
              </div>
              <button type="button" id="open-add-site-btn-onboard" class="btn btn-primary btn-sm" data-open-add-site>${icons.plus} Add First Website</button>
            </div>
            <div class="onboarding-steps">
              <div class="onboard-step ${sites.length > 0 ? 'done' : ''}">
                <strong>1. Add Website URL</strong>
                <span class="muted-text" style="font-size:12.5px;">Register domain &amp; check frequency (${esc((PLAN_RULES[state.user.plan] || PLAN_RULES.Starter).maxSites)} sites on your plan).</span>
              </div>
              <div class="onboard-step ${anyVerifiedSite ? 'done' : ''}">
                <strong>2. Verify Ownership</strong>
                <span class="muted-text" style="font-size:12.5px;">Confirm domain meta/DNS verification token before scanning.</span>
              </div>
              <div class="onboard-step ${state.scans.length > 0 ? 'done' : ''}">
                <strong>3. Scan &amp; AI Diagnose</strong>
                <span class="muted-text" style="font-size:12.5px;">Run health checks, inspect root causes &amp; review Auto-Fix diffs.</span>
              </div>
              <div class="onboard-step ${anyVerifiedInteg ? 'done' : ''}">
                <strong>4. Connect Alerts</strong>
                <span class="muted-text" style="font-size:12.5px;">Verify Slack, Webhook, Jira, Linear, or GitHub alerts.</span>
              </div>
            </div>
          </section>`
        : ''
    }

    <section class="panel-card" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;">
      <div>
        <div style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;text-transform:uppercase;color:var(--primary);letter-spacing:0.04em;">
          <span class="status-dot ${autoSitesCount > 0 ? 'healthy' : 'info'}"></span>
          <span>Automated Operations Control</span>
        </div>
        <div style="font-size:16px;font-weight:800;margin-top:4px;">
          ${autoSitesCount} scheduled monitor(s) · ${sites.length - autoSitesCount} manual · Last scan: ${latestScan ? formatTime(latestScan.createdAt) : 'None yet'}
        </div>
      </div>
      <div class="toolbar">
        <button type="button" id="run-auto-daily-btn" class="btn btn-primary btn-sm" ${autoSitesCount === 0 ? 'disabled' : ''}>${icons.play} Run Scheduled Cycle</button>
        <a href="${wmUrl('/autofix')}" class="btn btn-secondary btn-sm">${icons.wrench} Open Auto-Fix Center</a>
      </div>
    </section>

    <!-- 4 Overview KPI Cards -->
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Monitored Websites</span><span class="feat-icon blue">${icons.globe}</span></div>
        <div class="kpi-value">${sites.length}</div>
        <div class="kpi-sub">${healthySites} healthy · ${warningSites} warning · ${downtimeSites} downtime</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Detected Issues</span><span class="feat-icon ${openIssues.length ? 'amber' : 'green'}">${icons.alert}</span></div>
        <div class="kpi-value">${openIssues.length}</div>
        <div class="kpi-sub">${openIssues.filter((i) => i.severity === 'critical').length} critical requiring review</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Verified Resolved</span><span class="feat-icon green">${icons.shield}</span></div>
        <div class="kpi-value" style="color:var(--success);">${m ? m.verifiedResolved : verifiedResolvedCount}</div>
        <div class="kpi-sub">${m ? m.resolvedIssues : resolvedIssues.length} historical resolved total</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Verified Integrations</span><span class="feat-icon indigo">${icons.link}</span></div>
        <div class="kpi-value">${m ? m.verifiedIntegrations : state.integrations.filter((i) => i.verified).length} / 9</div>
        <div class="kpi-sub">${m ? m.configuredIntegrations : state.integrations.length} configured total</div>
      </div>
    </div>

    <div class="split-layout">
      ${renderAnalyticsCharts(sites, state.scans, state, icons)}

      <!-- Recent Activity Feed -->
      <section class="panel-card" style="display:flex;flex-direction:column;gap:12px;">
        <div class="panel-header" style="margin-bottom:0;">
          <h2 class="panel-title">Recent Activity Feed</h2>
          <a href="${wmUrl('/scans')}" style="font-size:12.5px;font-weight:600;color:var(--primary);">Scan log →</a>
        </div>
        ${
          activityEvents.length
            ? `<div style="display:flex;flex-direction:column;gap:8px;">
                ${activityEvents
                  .map(
                    (ev) => `
                  <div class="diag-box" style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
                    <div style="min-width:0;">
                      <div style="font-weight:600;font-size:13px;">${esc(ev.title)}</div>
                      <div class="muted-text" style="font-size:11.5px;margin-top:2px;">${esc(ev.meta)} · ${esc(formatTime(ev.time))}</div>
                    </div>
                    <span class="tag-badge ${ev.badge.cls}">${esc(ev.badge.label)}</span>
                  </div>
                `
                  )
                  .join('')}
              </div>`
            : `<div class="empty-state" style="padding:26px;">
                <p class="muted-text" style="margin:0;">No activity recorded yet. Add and scan a website to see live incidents and diagnosis logs.</p>
              </div>`
        }
      </section>
    </div>

    <section class="panel-card">
      <div class="panel-header">
        <h2 class="panel-title">Open Issues &amp; AI Diagnostics</h2>
        <div class="toolbar">
          <a href="${wmUrl('/autofix')}" class="btn btn-primary btn-sm">${icons.wrench} Review in Auto-Fix Center (${openIssues.length})</a>
          <a href="${wmUrl('/issues')}" class="btn btn-secondary btn-sm">All Issues →</a>
        </div>
      </div>
      ${renderIssuesTable(openIssues.slice(0, 6), { showAutoFixLink: true })}
    </section>
  `;
}

export function renderSitesView(state) {
  const query = state.siteSearch.trim().toLowerCase();
  const filtered = state.sites.filter(
    (s) => !query || s.name.toLowerCase().includes(query) || s.url.toLowerCase().includes(query)
  );
  const openIssues = state.issues.filter((i) => i.status !== 'resolved');

  return `
    <section class="panel-card">
      <div class="panel-header">
        <div class="toolbar" style="flex:1;">
          <label for="site-search" class="sr-only">Search monitored websites</label>
          <input id="site-search" type="search" class="form-input" style="max-width:320px;" placeholder="Filter by website name or URL..." value="${esc(state.siteSearch)}" />
        </div>
        <div class="toolbar">
          <span class="tag-badge tag-neutral">${filtered.length} website(s)</span>
          ${!state.user.isDemo ? `<button type="button" class="btn btn-primary btn-sm" data-open-add-site>${icons.plus} Add Website</button>` : ''}
        </div>
      </div>

      ${
        filtered.length
          ? `<div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Website</th>
                    <th>Health &amp; Uptime</th>
                    <th>Response</th>
                    <th>Ownership</th>
                    <th>Schedule</th>
                    <th>Problems</th>
                    <th class="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${filtered
                    .map((s) => {
                      const siteOpen = openIssues.filter((i) => i.siteId === s.id).length;
                      const hLabel = getSiteHealthLabel(s, siteOpen);
                      return `
                        <tr>
                          <td data-label="Website">
                            <div style="display:flex;align-items:center;gap:10px;">
                              <span class="site-monogram" aria-hidden="true">${esc(getInitialsTag(s.name))}</span>
                              <div style="min-width:0;">
                                <div style="font-weight:700;">${esc(s.name)}</div>
                                <div class="mono-text muted-text" style="font-size:11.5px;">${esc(s.url)}</div>
                              </div>
                            </div>
                          </td>
                          <td data-label="Health & Uptime">
                            <div style="display:flex;flex-direction:column;gap:4px;">
                              <span class="tag-badge ${hLabel.cls}"><span class="status-dot ${hLabel.dot}"></span> ${hLabel.text}</span>
                              <span class="muted-text" style="font-size:12px;">${typeof s.uptime === 'number' && s.lastScanAt ? `${s.uptime}% uptime` : 'Not scanned yet'} · ${renderInlineHealth(s.healthScore)}</span>
                              ${s.lastError ? `<span style="color:var(--danger);font-size:11.5px;">${esc(s.lastError)}</span>` : ''}
                            </div>
                          </td>
                          <td data-label="Response">
                            <div>${s.lastResponseMs ? `${s.lastResponseMs} ms` : '—'}</div>
                            <div class="muted-text" style="font-size:11.5px;">Last: ${formatTime(s.lastScanAt)}</div>
                          </td>
                          <td data-label="Ownership">
                            ${
                              s.verified
                                ? `<span class="tag-badge tag-success">Verified</span>`
                                : `<button type="button" class="btn btn-secondary btn-sm" data-verify-site="${esc(s.id)}">Verify Domain</button>`
                            }
                          </td>
                          <td data-label="Schedule">
                            <div style="font-weight:600;font-size:13px;">${s.mode === 'automatic' ? `Auto · ${esc(s.schedule)}` : 'Manual'}</div>
                            <div class="muted-text" style="font-size:11.5px;">Next: ${formatNextRun(s)}</div>
                          </td>
                          <td data-label="Problems">
                            <span class="tag-badge ${siteOpen > 0 ? 'tag-warning' : 'tag-success'}">${siteOpen} open</span>
                          </td>
                          <td data-label="Actions" class="text-right">
                            <div style="display:inline-flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                              <button type="button" class="btn btn-primary btn-sm" data-scan-site="${esc(s.id)}">${icons.play} Scan</button>
                              <button type="button" class="btn btn-secondary btn-sm" data-toggle-mode="${esc(s.id)}">${s.mode === 'automatic' ? 'Set Manual' : 'Set Auto'}</button>
                              <button type="button" class="btn btn-secondary btn-sm" data-toggle-site="${esc(s.id)}">${s.active ? 'Pause' : 'Resume'}</button>
                              <button type="button" class="btn btn-danger btn-sm" data-delete-site="${esc(s.id)}">Delete</button>
                            </div>
                          </td>
                        </tr>
                      `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>`
          : `<div class="empty-state">
              <h3 style="margin:0 0 6px;">No monitored websites</h3>
              <p class="muted-text" style="margin:0 0 14px;">Add a website URL to begin availability, accessibility, and broken-link monitoring.</p>
              ${!state.user.isDemo ? `<button type="button" class="btn btn-primary btn-sm" data-open-add-site>${icons.plus} Add Website</button>` : ''}
            </div>`
      }
    </section>
  `;
}

export function renderIssuesView(state) {
  const f = state.issueFilter;
  const filtered = state.issues.filter((i) => {
    if (f.severity !== 'all' && i.severity !== f.severity) return false;
    if (f.status !== 'all' && i.status !== f.status) return false;
    if (f.siteId !== 'all' && i.siteId !== f.siteId) return false;
    return true;
  });

  return `
    <section class="panel-card">
      <div class="panel-header">
        <div class="toolbar">
          <label for="filter-sev" class="sr-only">Severity</label>
          <select id="filter-sev" class="form-select" style="width:auto;min-height:36px;">
            <option value="all" ${f.severity === 'all' ? 'selected' : ''}>All Severities</option>
            <option value="critical" ${f.severity === 'critical' ? 'selected' : ''}>Critical</option>
            <option value="warning" ${f.severity === 'warning' ? 'selected' : ''}>Warning</option>
            <option value="info" ${f.severity === 'info' ? 'selected' : ''}>Info</option>
          </select>

          <label for="filter-stat" class="sr-only">Status</label>
          <select id="filter-stat" class="form-select" style="width:auto;min-height:36px;">
            <option value="all" ${f.status === 'all' ? 'selected' : ''}>All Statuses</option>
            <option value="open" ${f.status === 'open' ? 'selected' : ''}>Open</option>
            <option value="in_progress" ${f.status === 'in_progress' ? 'selected' : ''}>In Progress</option>
            <option value="resolved" ${f.status === 'resolved' ? 'selected' : ''}>Resolved</option>
          </select>

          <label for="filter-site" class="sr-only">Website</label>
          <select id="filter-site" class="form-select" style="width:auto;min-height:36px;">
            <option value="all" ${f.siteId === 'all' ? 'selected' : ''}>All Websites</option>
            ${state.sites.map((s) => `<option value="${esc(s.id)}" ${f.siteId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
        </div>

        <div class="toolbar">
          <a href="${wmUrl('/autofix')}" class="btn btn-primary btn-sm">${icons.wrench} AI Auto-Fix Center</a>
          <span class="tag-badge tag-neutral">${filtered.length} issue(s)</span>
        </div>
      </div>
      ${renderIssuesTable(filtered, { showAutoFixLink: true })}
    </section>
  `;
}

export function renderAutoFixCenterView(state) {
  const issues = state.issues;
  const attention = issues.filter((i) => i.status !== 'resolved' && i.lifecycle !== 'failed');
  const pendingApproval = issues.filter((i) => i.lifecycle === 'awaiting_approval' || i.lifecycle === 'fix_proposed');
  const verifiedResolved = issues.filter((i) => i.status === 'resolved' && i.testingStatus === 'passed');
  const failedAttempts = issues.filter((i) => i.lifecycle === 'failed' || i.testingStatus === 'failed');

  const tab = state.autoFixTab || 'attention';
  const listByTab = tab === 'pending'
    ? pendingApproval
    : tab === 'verified'
      ? verifiedResolved
      : tab === 'failed'
        ? failedAttempts
        : attention;

  const selectedId = state.selectedAutoFixId && issues.some((i) => i.id === state.selectedAutoFixId)
    ? state.selectedAutoFixId
    : (listByTab[0]?.id || issues[0]?.id || null);
  const selected = issues.find((i) => i.id === selectedId) || null;
  const fix = selected ? getSuggestedAutoFix(selected) : null;
  const lc = selected ? getLifecycleBadge(selected.lifecycle) : null;

  return `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Requires Attention</span><span class="feat-icon amber">${icons.alert}</span></div>
        <div class="kpi-value">${attention.length}</div>
        <div class="kpi-sub">Open diagnosed issues</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Pending Approval</span><span class="feat-icon blue">${icons.code}</span></div>
        <div class="kpi-value">${pendingApproval.length}</div>
        <div class="kpi-sub">AI patch proposals ready</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Verified Fixes</span><span class="feat-icon green">${icons.shield}</span></div>
        <div class="kpi-value" style="color:var(--success);">${verifiedResolved.length}</div>
        <div class="kpi-sub">Passed verification checks</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head"><span class="kpi-label">Failed Attempts</span><span class="feat-icon red">${icons.alert}</span></div>
        <div class="kpi-value" style="color:var(--danger);">${failedAttempts.length}</div>
        <div class="kpi-sub">Manual review required</div>
      </div>
    </div>

    <section class="panel-card">
      <div class="panel-header">
        <div class="toolbar">
          ${[
            ['attention', `Requires Attention (${attention.length})`],
            ['pending', `Pending Approval (${pendingApproval.length})`],
            ['verified', `Verified Fixes (${verifiedResolved.length})`],
            ['failed', `Failed (${failedAttempts.length})`]
          ]
            .map(([id, label]) => `<button type="button" class="btn btn-sm ${tab === id ? 'btn-primary' : 'btn-secondary'}" data-autofix-tab="${id}">${label}</button>`)
            .join('')}
        </div>
        <span class="muted-text" style="font-size:12px;">Source-code access &amp; approval enforced before any production change</span>
      </div>

      ${
        issues.length === 0
          ? `<div class="empty-state"><p class="muted-text" style="margin:0;">No issues queued in Auto-Fix Center yet.</p></div>`
          : `<div class="split-layout">
              <div style="display:flex;flex-direction:column;gap:8px;">
                ${
                  listByTab.length
                    ? listByTab
                        .map((i) => {
                          const badge = getLifecycleBadge(i.lifecycle);
                          const isActive = selected && selected.id === i.id;
                          return `
                            <button type="button" class="diag-box" data-autofix-select="${esc(i.id)}" style="text-align:left;cursor:pointer;${isActive ? 'border-color:var(--primary);background:var(--primary-soft);' : ''}">
                              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                                <strong style="font-size:13.5px;">${esc(i.title)}</strong>
                                <span class="tag-badge ${badge.cls}">${esc(badge.label)}</span>
                              </div>
                              <div class="mono-text muted-text" style="font-size:11.5px;">${esc(i.siteName)} · ${esc(i.sourcePath || i.selector)}</div>
                            </button>
                          `;
                        })
                        .join('')
                    : `<div class="empty-state"><p class="muted-text" style="margin:0;">No items in this queue.</p></div>`
                }
              </div>

              <div>
                ${
                  selected
                    ? `<div class="panel-card" style="padding:18px;display:flex;flex-direction:column;gap:14px;">
                        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
                          <div>
                            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
                              ${renderSeverityBadge(selected.severity)}
                              <span class="tag-badge ${lc.cls}">${esc(lc.label)}</span>
                              <span class="tag-badge tag-neutral">Test: ${esc(selected.testingStatus || 'untested')}</span>
                            </div>
                            <h3 style="margin:0;font-size:16.5px;">${esc(selected.title)}</h3>
                            <div class="mono-text muted-text" style="font-size:11.5px;margin-top:3px;">${esc(selected.pageUrl || selected.siteUrl)}</div>
                          </div>
                        </div>

                        <div class="pipeline-steps" aria-label="Issue resolution workflow">
                          ${LIFECYCLE_STAGES.map((st) => {
                            const isCur = selected.lifecycle === st.id;
                            const isDone = selected.lifecycle === 'resolved' && st.id !== 'failed';
                            return `<span class="pipeline-step ${isCur ? (st.id === 'failed' ? 'failed' : 'active') : (isDone ? 'done' : '')}">${esc(st.label)}</span>`;
                          }).join('')}
                        </div>

                        <div class="diag-meta-grid">
                          <div class="diag-box">
                            <label>Possible Root Cause</label>
                            <div style="font-size:13px;">${esc(selected.rootCause)}</div>
                          </div>
                          <div class="diag-box">
                            <label>Business Impact</label>
                            <div style="font-size:13px;">${esc(selected.businessImpact)}</div>
                          </div>
                        </div>

                        <div>
                          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                            <strong style="font-size:13px;">AI-Generated Fix Proposal</strong>
                            <span class="muted-text" style="font-size:12px;">${esc(fix.summary)}</span>
                          </div>
                          ${renderCodeDiffViewer(fix.diff, fix.filePath)}
                        </div>

                        ${selected.lastTestError ? `<div class="error-banner" style="margin:0;">${esc(selected.lastTestError)}</div>` : ''}

                        <div style="display:flex;gap:8px;flex-wrap:wrap;">
                          <button type="button" class="btn btn-secondary btn-sm" data-ai-diagnose="${esc(selected.id)}">${icons.cpu} Re-Run AI Diagnosis</button>
                          ${
                            selected.status !== 'resolved'
                              ? `<button type="button" class="btn btn-primary btn-sm" data-autofix-approve="${esc(selected.id)}">${icons.check} Approve &amp; Verify Fix</button>
                                 <button type="button" class="btn btn-secondary btn-sm" data-autofix-reject="${esc(selected.id)}">Reject Proposal</button>`
                              : `<button type="button" class="btn btn-danger btn-sm" data-autofix-rollback="${esc(selected.id)}">${icons.rollback} Rollback Change</button>`
                          }
                          <button type="button" class="btn btn-secondary btn-sm" data-autofix-pr="${esc(selected.id)}">${icons.gitPr} Create GitHub PR</button>
                        </div>
                      </div>`
                    : ''
                }
              </div>
            </div>`
      }
    </section>
  `;
}

export function renderScansView(state) {
  const total = state.scans.length;
  const passed = state.scans.filter((s) => s.status === 'passed').length;
  const avgMs = total ? Math.round(state.scans.reduce((acc, s) => acc + (s.responseMs || 0), 0) / total) : 0;

  return `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-head"><span class="kpi-label">Total Scans</span></div><div class="kpi-value">${total}</div><div class="kpi-sub">Recorded runs</div></div>
      <div class="kpi-card"><div class="kpi-head"><span class="kpi-label">Clean Passes</span></div><div class="kpi-value">${passed}</div><div class="kpi-sub">${total ? `${Math.round((passed / total) * 100)}% clean rate` : 'No scans recorded yet'}</div></div>
      <div class="kpi-card"><div class="kpi-head"><span class="kpi-label">Average Latency</span></div><div class="kpi-value">${avgMs ? `${avgMs} ms` : '—'}</div><div class="kpi-sub">Across monitored checks</div></div>
      <div class="kpi-card"><div class="kpi-head"><span class="kpi-label">Issues Verified</span></div><div class="kpi-value">${state.issues.filter((i) => i.status === 'resolved' && i.testingStatus === 'passed').length}</div><div class="kpi-sub">${state.issues.filter((i) => i.status === 'resolved').length} historical resolved</div></div>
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
        total
          ? `<div class="table-wrap">
              <table>
                <thead><tr><th>Website</th><th>Trigger</th><th>Status</th><th>Pages</th><th>Latency</th><th>Health</th><th>Timestamp</th></tr></thead>
                <tbody>
                  ${state.scans
                    .map(
                      (sc) => `
                    <tr>
                      <td data-label="Website"><strong>${esc(sc.siteName)}</strong><div class="mono-text muted-text" style="font-size:11.5px;">${esc(sc.siteUrl)}</div></td>
                      <td data-label="Trigger"><span class="tag-badge ${sc.trigger === 'automatic' ? 'tag-info' : sc.trigger === 'verification' ? 'tag-indigo' : 'tag-neutral'}">${sc.trigger === 'automatic' ? 'Scheduled' : sc.trigger === 'verification' ? 'Verification' : 'Manual'}</span></td>
                      <td data-label="Status"><span class="tag-badge ${sc.status === 'passed' || sc.status === 'clean' ? 'tag-success' : sc.status === 'failed' ? 'tag-danger' : 'tag-warning'}">${sc.status === 'passed' || sc.status === 'clean' ? 'Passed' : sc.status === 'failed' ? 'Failed' : 'Issues Found'}</span>${sc.errorMessage ? `<div style="color:var(--danger);font-size:11px;margin-top:3px;">${esc(sc.errorMessage)}</div>` : ''}</td>
                      <td data-label="Pages">${sc.pagesScanned}</td>
                      <td data-label="Latency">${sc.responseMs} ms</td>
                      <td data-label="Health">${renderInlineHealth(sc.healthScore)}</td>
                      <td data-label="Timestamp" class="muted-text">${new Date(sc.createdAt).toLocaleString()}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
          : `<div class="empty-state"><p class="muted-text" style="margin:0;">No scan runs recorded yet.</p></div>`
      }
    </section>
  `;
}

export function renderIntegrationsView(state) {
  const connectedMap = new Map(state.integrations.map((i) => [i.provider, i]));
  const cat = state.integrationCat || 'all';
  const filtered = INTEGRATION_PROVIDERS.filter((p) => cat === 'all' || p.category === cat);
  const demo = Boolean(state.user?.isDemo);

  return `
    <section class="panel-card">
      <div class="panel-header">
        <div>
          <h2 class="panel-title">Integrations Hub (9 Providers)</h2>
          <p class="muted-text" style="margin:4px 0 0;font-size:13px;">
            Integrations only show <strong>Verified Connected</strong> after passing a real backend/webhook test. Starters include Slack &amp; Custom Webhook.
          </p>
        </div>
        <div class="toolbar">
          ${[
            ['all', 'All (9)'],
            ['alerts', 'Alerts & Docs'],
            ['dev', 'Dev Trackers'],
            ['pm', 'Agency PM']
          ]
            .map(([id, label]) => `<button type="button" class="btn btn-sm ${cat === id ? 'btn-primary' : 'btn-secondary'}" data-int-filter="${id}">${label}</button>`)
            .join('')}
        </div>
      </div>

      <div class="cards-grid">
        ${filtered
          .map((p) => {
            const conn = connectedMap.get(p.id);
            const allowed = !demo && canAccessTier(state.user.plan, p.tier);
            const tierBadge = p.tier === 'free' ? 'tag-success' : p.tier === 'pro' ? 'tag-info' : 'tag-warning';
            const statusBadge = !conn
              ? { cls: 'tag-neutral', text: 'Not Connected' }
              : conn.verified
                ? { cls: 'tag-success', text: 'Verified Connected' }
                : conn.status === 'error'
                  ? { cls: 'tag-danger', text: 'Verification Failed' }
                  : { cls: 'tag-warning', text: 'Saved (Unverified)' };

            return `
              <article class="feature-card">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
                  <div style="display:flex;align-items:center;gap:10px;">
                    <span class="integ-brand" aria-hidden="true">${providerIcon(p.id)}</span>
                    <div>
                      <div style="font-weight:700;font-size:15px;">${esc(p.name)}</div>
                      <div class="muted-text" style="font-size:11.5px;">Last sync: ${(conn?.lastSyncedAt || conn?.lastTestedAt) ? esc(formatTime(conn.lastSyncedAt || conn.lastTestedAt)) : 'Never'}</div>
                    </div>
                  </div>
                  <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
                    <span class="tag-badge ${tierBadge}">${esc(p.tierLabel)}</span>
                    <span class="tag-badge ${statusBadge.cls}">${esc(statusBadge.text)}</span>
                  </div>
                </div>

                <p>${esc(p.desc)}</p>

                ${
                  conn?.lastError
                    ? `<div class="error-banner" style="margin:0;font-size:12px;padding:8px 10px;">${esc(conn.lastError)}</div>`
                    : ''
                }

                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:auto;padding-top:4px;">
                  ${
                    demo
                      ? `<button type="button" class="btn btn-secondary btn-sm" data-demo-locked="Create a free account to connect ${esc(p.name)}">Preview Only</button>`
                      : !allowed
                        ? `<button type="button" class="btn btn-primary btn-sm" data-open-upgrade="${esc(p.name)} requires the ${esc(p.tierLabel)} Plan.">Upgrade to ${esc(p.tierLabel)}</button>`
                        : `<button type="button" class="btn ${conn ? 'btn-secondary' : 'btn-primary'} btn-sm" data-open-integ="${esc(p.id)}">${conn ? 'Configure' : 'Connect'}</button>
                           ${
                             conn
                               ? `<button type="button" class="btn btn-secondary btn-sm" data-test-integ="${esc(p.id)}">Test Connection</button>
                                  <button type="button" class="btn btn-danger btn-sm" data-disconnect-integ="${esc(p.id)}">Disconnect</button>`
                               : ''
                           }`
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
        <h2 class="panel-title">Integration Synchronization &amp; Delivery Log</h2>
        <span class="tag-badge tag-neutral">${state.integrationLogs.length} event(s)</span>
      </div>
      ${
        state.integrationLogs.length
          ? `<div class="table-wrap">
              <table>
                <thead><tr><th>Provider</th><th>Event</th><th>Details</th><th>Status</th><th>Time</th></tr></thead>
                <tbody>
                  ${state.integrationLogs
                    .slice(0, 15)
                    .map(
                      (log) => `
                    <tr>
                      <td data-label="Provider"><strong style="text-transform:capitalize;">${esc(log.provider)}</strong></td>
                      <td data-label="Event"><span class="tag-badge tag-neutral">${esc(log.event)}</span></td>
                      <td data-label="Details">${esc(log.summary)}</td>
                      <td data-label="Status"><span class="tag-badge ${log.status === 'failed' ? 'tag-danger' : log.status === 'pending_verification' ? 'tag-warning' : 'tag-success'}">${esc(log.status)}</span></td>
                      <td data-label="Time" class="muted-text">${formatTime(log.createdAt)}</td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
          : `<div class="empty-state"><p class="muted-text" style="margin:0;">No synchronization attempts recorded yet.</p></div>`
      }
    </section>
  `;
}

export function renderSettingsView(state) {
  const cfg = getBackendConfig();
  const curPlan = state.user.plan || 'Starter';
  const curLevel = (PLAN_RULES[curPlan] || PLAN_RULES.Starter).level;
  const demo = Boolean(state.user.isDemo);
  const monthly = !state.annualBilling;

  return `
    <section class="panel-card">
      <div class="panel-header">
        <div>
          <h2 class="panel-title">Subscription &amp; Lemon Squeezy Billing</h2>
          <p class="muted-text" style="margin:4px 0 0;font-size:13px;">Website Monitoring SaaS plans · Upgrade &amp; license checks require live Lemon Squeezy configuration.</p>
        </div>
        <div class="toolbar">
          <div class="billing-toggle" role="group" aria-label="Billing interval" style="margin-top:0;">
            <button type="button" class="billing-btn ${monthly ? 'active' : ''}" data-billing="monthly">Monthly</button>
            <button type="button" class="billing-btn ${!monthly ? 'active' : ''}" data-billing="annual">Annual (20% Off)</button>
          </div>
          <span class="tag-badge ${demo ? 'tag-warning' : 'tag-success'}">${esc((PLAN_RULES[curPlan] || PLAN_RULES.Starter).label)}</span>
        </div>
      </div>

      <div class="cards-grid">
        ${[
          ['Starter', `$0/mo`, 'Up to 3 websites · Manual & daily · Slack & Webhook · JSON/CSV'],
          ['Pro', monthly ? `$${PLAN_PRICING.Pro.monthly}/mo` : `$${PLAN_PRICING.Pro.annual}/mo`, 'Up to 25 websites · Hourly/15-min · Auto-Solve · GitHub, Linear, Notion, Trello'],
          ['Agency', monthly ? `$${PLAN_PRICING.Agency.monthly}/mo` : `$${PLAN_PRICING.Agency.annual}/mo`, 'Unlimited websites · Jira, ClickUp, Asana + All Pro · Custom API & White-Label']
        ]
          .map(([planName, price, desc]) => {
            const targetLevel = (PLAN_RULES[planName] || PLAN_RULES.Starter).level;
            const isCurrent = curPlan === planName;
            const isIncluded = !demo && curLevel > targetLevel;
            const lsReady = planName === 'Starter' ? true : isMonitoringCheckoutConfigured(planName);
            const btnLabel = demo
              ? 'Create Account First'
              : isCurrent
                ? 'Current Plan'
                : isIncluded
                  ? `Included in ${curPlan}`
                  : lsReady
                    ? `Upgrade (${price})`
                    : `Setup Required (${price})`;
            const disabled = !demo && (isCurrent || isIncluded);
            return `
              <div class="plan-tier-card ${isCurrent ? 'active-tier' : ''}">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <strong>${planName}</strong>
                  <span style="font-weight:800;font-size:18px;">${price}</span>
                </div>
                <div class="muted-text" style="font-size:13px;">${desc}</div>
                <button type="button" class="btn ${disabled ? 'btn-secondary' : 'btn-primary'} btn-sm" style="margin-top:auto;" ${demo ? 'data-demo-locked="Create a free account to manage plans."' : `data-open-checkout="${planName}"`} ${disabled ? 'disabled' : ''}>
                  ${esc(btnLabel)}
                </button>
              </div>
            `;
          })
          .join('')}
      </div>

      <form id="settings-license-form" style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border);display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;">
        <div class="form-group" style="flex:1 1 260px;">
          <label class="form-label" for="settings-ls-key">Website Monitoring License Key</label>
          <input id="settings-ls-key" type="text" class="form-input" placeholder="Paste Website Monitoring Lemon Squeezy key..." ${demo ? 'disabled' : ''} />
        </div>
        <button type="submit" class="btn btn-secondary btn-sm" ${demo ? 'disabled' : ''}>Activate License Key</button>
      </form>
      ${
        !isMonitoringCheckoutConfigured('Pro')
          ? `<div class="notice-banner" style="margin-top:12px;margin-bottom:0;">
              <strong>Lemon Squeezy Not Configured Yet:</strong> Missing ${esc(getMonitoringMissingLsFields('Pro').join(', '))}. Live upgrades &amp; license verification stay disabled until configured.
            </div>`
          : ''
      }
    </section>

    <div class="cards-grid-2">
      <section class="panel-card">
        <div class="panel-header"><h2 class="panel-title">Account Profile &amp; Appearance</h2></div>
        <form id="profile-form" style="display:flex;flex-direction:column;gap:12px;">
          <div class="form-group">
            <label class="form-label" for="prof-name">Display Name</label>
            <input id="prof-name" type="text" class="form-input" value="${esc(state.user.name)}" required ${demo ? 'disabled' : ''} />
          </div>
          <div class="form-group">
            <label class="form-label" for="prof-email">Account Email</label>
            <input id="prof-email" type="email" class="form-input" value="${esc(state.user.email)}" disabled />
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" data-toggle-theme>${state.theme === 'dark' ? icons.sun : icons.moon} Switch to ${state.theme === 'dark' ? 'Light' : 'Dark'} Theme</button>
            <button type="submit" class="btn btn-primary btn-sm" ${demo ? 'disabled' : ''}>Save Profile</button>
          </div>
        </form>
      </section>

      <section class="panel-card">
        <div class="panel-header">
          <h2 class="panel-title">Backend API Adapter</h2>
          <span class="tag-badge ${cfg.mode === 'remote' ? 'tag-success' : 'tag-info'}">${cfg.mode === 'remote' ? 'Connected REST API' : 'Local Mode'}</span>
        </div>
        <form id="backend-cfg-form" style="display:flex;flex-direction:column;gap:12px;">
          <div class="form-group">
            <label class="form-label" for="cfg-mode">Data Source Mode</label>
            <select id="cfg-mode" class="form-select">
              <option value="local" ${cfg.mode === 'local' ? 'selected' : ''}>Local Mode (Browser Preview)</option>
              <option value="remote" ${cfg.mode === 'remote' ? 'selected' : ''}>Remote REST Backend (PHP API)</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="cfg-url">Backend Base URL</label>
            <input id="cfg-url" type="url" class="form-input" value="${esc(cfg.baseUrl)}" placeholder="/api" />
          </div>
          <button type="submit" class="btn btn-secondary btn-sm" style="align-self:flex-start;">Save Adapter Setting</button>
        </form>
      </section>
    </div>
  `;
}
