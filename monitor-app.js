(() => {
  const root = document.getElementById('monitor-app-root');
  if (!root) return;

  const pageMode = document.body.getAttribute('data-monitor-page') || 'dashboard';
  const TOKEN_KEY = 'auditsnap_monitor_token';
  const escapeHtml = (v) =>
    String(v ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');

  const state = {
    token: localStorage.getItem(TOKEN_KEY) || '',
    user: null,
    authTab: 'login',
    authError: '',
    activeTab: 'analytics', // 'analytics' | 'monitors' | 'integrations' | 'deliveries'
    monitors: [],
    selectedMonitorId: null,
    roleFilter: 'all',
    supportedIntegrations: [],
    configuredIntegrations: [],
    selectedProvider: 'slack',
    deliveries: [],
    sinkEvents: [],
    statusMsg: ''
  };

  // Capture #auth_token=... returned from Google/GitHub OAuth callback
  if (window.location.hash.includes('auth_token=')) {
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    const oauthToken = hashParams.get('auth_token');
    if (oauthToken) {
      state.token = oauthToken;
      localStorage.setItem(TOKEN_KEY, oauthToken);
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }

  async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    const res = await fetch(url, { ...options, headers });
    const text = await res.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { error: text };
    }
    if (!res.ok) {
      throw new Error(json.error || `Request failed (${res.status})`);
    }
    return json;
  }

  function currentMonitor() {
    if (!state.monitors.length) return null;
    return state.monitors.find((m) => m.id === state.selectedMonitorId) || state.monitors[0];
  }

  function currentProviderSpec() {
    return (
      state.supportedIntegrations.find((s) => s.provider === state.selectedProvider) || {
        provider: 'slack',
        label: 'Slack',
        fields: ['webhookUrl'],
        hint: 'Incoming Webhook URL or /api/webhooks/sink'
      }
    );
  }

  function currentConfiguredIntegration() {
    return state.configuredIntegrations.find((i) => i.provider === state.selectedProvider) || null;
  }

  async function loadAuthenticatedData() {
    const me = await api('/api/auth/me');
    state.user = me.user;
    const [monRes, intRes, sinkRes] = await Promise.all([
      api('/api/monitor/monitors'),
      api('/api/monitor/integrations'),
      api('/api/webhooks/sink').catch(() => ({ events: [] }))
    ]);
    state.monitors = monRes.monitors || [];
    if (!currentMonitor() && state.monitors.length) {
      state.selectedMonitorId = state.monitors[0].id;
    } else if (currentMonitor()) {
      state.selectedMonitorId = currentMonitor().id;
    }
    state.supportedIntegrations = intRes.supported || [];
    state.configuredIntegrations = intRes.configured || [];
    state.deliveries = intRes.deliveries || [];
    state.sinkEvents = sinkRes.events || [];
  }

  const isStaticPagesHost = window.location.hostname.endsWith('.github.io') || window.location.protocol === 'file:';
  const hasLegacyNodeBackend = ['4173', '4174'].includes(window.location.port) && ['127.0.0.1', 'localhost'].includes(window.location.hostname);
  const wmRouteHref = (sub) => (isStaticPagesHost ? `website-monitoring/?route=${encodeURIComponent(sub)}` : `website-monitoring${sub}`);
  const dashReturnUrl = new URL(wmRouteHref('/dashboard'), window.location.href).href;

  function renderAuthScreen() {
    const isSignup = state.authTab === 'signup';
    root.innerHTML = `
      <div class="mon-auth-shell">
        <div class="mon-auth-copy">
          <span class="kicker indigo" style="display:inline-block;margin-bottom:10px;">Website Monitoring Portal</span>
          <h1 style="font-size:clamp(24px,3.2vw,30px);line-height:1.18;margin:0 0 12px;">${isSignup ? 'Create your Website Monitoring account' : 'Log in to your Website Monitoring Workspace'}</h1>
          <p>${
            isSignup
              ? 'Starter (Free) includes up to 3 monitored websites (10 pages per scan), Daily &amp; Manual checks, and Slack, Discord &amp; Webhook alerts.'
              : 'Access your Website Monitoring workspace, configure Automatic vs. Manual scan schedules, and manage integrations.'
          }</p>
          <ul class="check-list" style="margin-bottom:16px;">
            <li><svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>Starter Free ($0): Up to 3 monitored sites (10 pages/scan)</span></li>
            <li><svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>Choose <strong>Automatic Work</strong> or <strong>Manual Work</strong> per website</span></li>
            <li><svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>Connect Slack, Discord, GitHub, Jira, Linear, ClickUp &amp; Webhooks</span></li>
          </ul>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <a class="btn btn-yellow" href="${wmRouteHref('/signup')}">Start Free Account &rarr;</a>
            <a class="btn btn-outline-dark" href="${wmRouteHref('/login')}">Open Monitoring Login</a>
          </div>
        </div>
        <div class="mon-auth-box">
          <div class="mon-oauth-row">
            <a class="mon-oauth-btn" href="${hasLegacyNodeBackend ? `/api/auth/oauth/google?returnTo=${encodeURIComponent(dashReturnUrl)}` : wmRouteHref('/login')}" id="btn-oauth-google">
              <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.5 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.9c-.3 1.4-1 2.5-2.1 3.3v2.7h3.4c2-1.8 3.3-4.6 3.3-7.8Z"/><path fill="#34A853" d="M12 23c2.9 0 5.4-1 7.2-2.6l-3.4-2.7c-1 .7-2.2 1.1-3.8 1.1-2.9 0-5.4-2-6.3-4.6H2.2v2.9C4 20.6 7.7 23 12 23Z"/><path fill="#FBBC05" d="M5.7 14.2c-.2-.7-.4-1.4-.4-2.2s.1-1.5.4-2.2V6.9H2.2C1.4 8.4 1 10.1 1 12s.4 3.6 1.2 5.1l3.5-2.9Z"/><path fill="#EA4335" d="M12 5.2c1.6 0 3 .5 4.1 1.6l3.1-3.1C17.4 1.9 14.9 1 12 1 7.7 1 4 3.4 2.2 6.9l3.5 2.9C6.6 7.2 9.1 5.2 12 5.2Z"/></svg>
              <span>Continue with Google</span>
            </a>
            <a class="mon-oauth-btn github" href="${hasLegacyNodeBackend ? `/api/auth/oauth/github?returnTo=${encodeURIComponent(dashReturnUrl)}` : wmRouteHref('/login')}" id="btn-oauth-github">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .5C5.6.5.5 5.6.5 12c0 5.1 3.3 9.4 7.9 10.9.6.1.8-.3.8-.6v-2.1c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.1.1 1.7 1.2 1.7 1.2 1 1.7 2.6 1.2 3.3.9.1-.7.4-1.2.7-1.5-2.6-.3-5.3-1.3-5.3-5.8 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11 11 0 0 1 5.8 0c2.2-1.5 3.2-1.2 3.2-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.9 1.2 3.1 0 4.5-2.7 5.5-5.3 5.8.4.4.8 1.1.8 2.2v3.2c0 .3.2.7.8.6A11.5 11.5 0 0 0 23.5 12C23.5 5.6 18.4.5 12 .5Z"/></svg>
              <span>Continue with GitHub</span>
            </a>
          </div>
          <div class="mon-divider">or continue with email</div>
          <div class="mon-tabs-auth">
            <button type="button" class="monitor-filter-btn ${!isSignup ? 'is-active' : ''}" id="auth-tab-login">Log In</button>
            <button type="button" class="monitor-filter-btn ${isSignup ? 'is-active' : ''}" id="auth-tab-signup">Sign Up (New Account)</button>
          </div>
          ${state.authError ? `<div class="mon-error" id="auth-error-box">${escapeHtml(state.authError)}</div>` : (!hasLegacyNodeBackend ? `<div class="mon-error" id="auth-error-box">This portal has moved to the unified DetectBug Website Monitoring workspace. <a href="${wmRouteHref(isSignup ? '/signup' : '/login')}" style="color:inherit;font-weight:700;text-decoration:underline;">Continue to ${isSignup ? 'Start Free Account' : 'Log In'} &rarr;</a></div>` : '')}
          <form class="mon-form-grid" id="mon-auth-form">
            ${
              isSignup
                ? `<div class="mon-field">
                    <label for="auth-name">Full Name</label>
                    <input class="mon-input" id="auth-name" type="text" placeholder="Alex Studio" required />
                  </div>`
                : ''
            }
            <div class="mon-field">
              <label for="auth-email">Work Email</label>
              <input class="mon-input" id="auth-email" type="email" placeholder="you@agency.com" required />
            </div>
            <div class="mon-field">
              <label for="auth-password">Password</label>
              <input class="mon-input" id="auth-password" type="password" minlength="6" placeholder="Min. 6 characters" required />
            </div>
            <button type="submit" class="btn btn-emerald" id="auth-submit-btn">${isSignup ? 'Create Free Account &rarr;' : 'Log In to Workspace &rarr;'}</button>
          </form>
        </div>
      </div>`;

    document.getElementById('auth-tab-signup')?.addEventListener('click', () => {
      state.authTab = 'signup';
      state.authError = '';
      render();
    });
    document.getElementById('auth-tab-login')?.addEventListener('click', () => {
      state.authTab = 'login';
      state.authError = '';
      render();
    });

    document.getElementById('btn-oauth-google')?.addEventListener('click', (e) => {
      if (!hasLegacyNodeBackend) {
        e.preventDefault();
        state.authError = 'Google OAuth is not configured on static hosting yet (requires Google Cloud Client ID & Secret).';
        render();
      }
    });
    document.getElementById('btn-oauth-github')?.addEventListener('click', (e) => {
      if (!hasLegacyNodeBackend) {
        e.preventDefault();
        state.authError = 'GitHub OAuth is not configured on static hosting yet (requires GitHub OAuth Client ID & Secret).';
        render();
      }
    });

    document.getElementById('mon-auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!hasLegacyNodeBackend) {
        window.location.href = wmRouteHref(state.authTab === 'signup' ? '/signup' : '/login');
        return;
      }
      const email = document.getElementById('auth-email')?.value.trim();
      const password = document.getElementById('auth-password')?.value || '';
      const name = document.getElementById('auth-name')?.value.trim() || '';
      state.authError = '';
      if (isStaticPagesHost) {
        state.authError = 'Backend API (/api/auth) is not deployed on static GitHub Pages. Use the standalone Website Monitoring workspace instead.';
        render();
        return;
      }
      try {
        const endpoint = isSignup ? '/api/auth/signup' : '/api/auth/login';
        const res = await api(endpoint, {
          method: 'POST',
          body: JSON.stringify(isSignup ? { name, email, password } : { email, password })
        });
        state.token = res.token;
        localStorage.setItem(TOKEN_KEY, res.token);
        window.location.href = 'monitoring-dashboard.html';
        return;
      } catch (err) {
        state.authError = err.message || 'Authentication server unreachable.';
      }
      render();
    });
  }

  function computeAnalytics() {
    const totalSites = state.monitors.length;
    const autoSites = state.monitors.filter((m) => m.workMode === 'automatic').length;
    const manualSites = totalSites - autoSites;
    const totalPages = state.monitors.reduce((sum, m) => sum + (m.pagesScannedCount || 0), 0);
    const allIssues = state.monitors.flatMap((m) => m.issues || []);
    const activeInts = state.configuredIntegrations.filter((i) => i.enabled).length;

    const byCat = { accessibility: 0, links: 0, content: 0 };
    const byRole = { Design: 0, Dev: 0, Content: 0, Unassigned: 0 };
    allIssues.forEach((issue) => {
      if (byCat[issue.category] !== undefined) byCat[issue.category] += 1;
      if (byRole[issue.role] !== undefined) byRole[issue.role] += 1;
    });

    const healthScore = totalPages === 0 ? 100 : Math.max(15, 100 - Math.min(85, allIssues.length * 4));
    return {
      totalSites,
      autoSites,
      manualSites,
      totalPages,
      totalIssues: allIssues.length,
      activeInts,
      deliveriesCount: state.deliveries.length,
      byCat,
      byRole,
      healthScore
    };
  }

  function renderKpiHeader(analytics) {
    return `
      <div class="mon-kpi-grid">
        <div class="mon-kpi-card">
          <div class="mon-kpi-label">Monitored Websites</div>
          <div class="mon-kpi-val">${analytics.totalSites}</div>
          <div class="mon-kpi-sub">${analytics.autoSites} Automatic &bull; ${analytics.manualSites} Manual</div>
        </div>
        <div class="mon-kpi-card">
          <div class="mon-kpi-label">Pages Monitored</div>
          <div class="mon-kpi-val">${analytics.totalPages} <span style="font-size:14px;color:#64748b;font-weight:700;">/ ${Math.max(1, analytics.totalSites) * 10} free</span></div>
          <div class="mon-kpi-sub">First 10 pages/site free</div>
        </div>
        <div class="mon-kpi-card">
          <div class="mon-kpi-label">Site Health &amp; Issues</div>
          <div class="mon-kpi-val" style="color:${analytics.healthScore >= 80 ? '#059669' : analytics.healthScore >= 60 ? '#d97706' : '#dc2626'};">${analytics.healthScore}%</div>
          <div class="mon-kpi-sub">${analytics.totalIssues} active issue card(s)</div>
        </div>
        <div class="mon-kpi-card">
          <div class="mon-kpi-label">Integrations &amp; Alerts</div>
          <div class="mon-kpi-val">${analytics.activeInts} <span style="font-size:14px;color:#64748b;font-weight:700;">active</span></div>
          <div class="mon-kpi-sub">${analytics.deliveriesCount} webhook deliveries logged</div>
        </div>
      </div>`;
  }

  function renderAnalyticsTab(analytics) {
    const mon = currentMonitor();
    const total = Math.max(1, analytics.totalIssues);
    const pct = (n) => Math.round((n / total) * 100);
    const pages = mon?.pages || [];

    return `
      <div class="mon-analytics-grid">
        <div class="mon-chart-card">
          <h3>Issue Category Breakdown</h3>
          <div class="visual-bars">
            <div class="v-bar-row">
              <div class="v-bar-head"><span>Accessibility (Low Contrast, Alt Text, Buttons)</span><span>${analytics.byCat.accessibility} (${pct(analytics.byCat.accessibility)}%)</span></div>
              <div class="v-track"><div class="v-fill" style="width:${pct(analytics.byCat.accessibility)}%;background:#7c3aed;"></div></div>
            </div>
            <div class="v-bar-row">
              <div class="v-bar-head"><span>Broken Links &amp; Assets (404 / 500)</span><span>${analytics.byCat.links} (${pct(analytics.byCat.links)}%)</span></div>
              <div class="v-track"><div class="v-fill" style="width:${pct(analytics.byCat.links)}%;background:#dc2626;"></div></div>
            </div>
            <div class="v-bar-row">
              <div class="v-bar-head"><span>Content Quality (Placeholder Copy, H1, Meta)</span><span>${analytics.byCat.content} (${pct(analytics.byCat.content)}%)</span></div>
              <div class="v-track"><div class="v-fill" style="width:${pct(analytics.byCat.content)}%;background:#d97706;"></div></div>
            </div>
          </div>
          <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-emerald" id="quick-run-analytics-scan">${mon ? `Run Fresh Scan on ${escapeHtml(mon.label)}` : 'Go to Monitors'}</button>
            <button type="button" class="btn btn-outline" id="goto-monitors-btn">Configure Auto / Manual Work &rarr;</button>
          </div>
        </div>

        <div class="mon-chart-card">
          <h3>Team Assignment Analytics</h3>
          <div class="visual-bars">
            <div class="v-bar-row">
              <div class="v-bar-head"><span>Design Queue (Contrast &amp; UI Controls)</span><span>${analytics.byRole.Design}</span></div>
              <div class="v-track"><div class="v-fill" style="width:${pct(analytics.byRole.Design)}%;background:#7c3aed;"></div></div>
            </div>
            <div class="v-bar-row">
              <div class="v-bar-head"><span>Dev Queue (404 Routes, Broken Assets, Meta)</span><span>${analytics.byRole.Dev}</span></div>
              <div class="v-track"><div class="v-fill" style="width:${pct(analytics.byRole.Dev)}%;background:#dc2626;"></div></div>
            </div>
            <div class="v-bar-row">
              <div class="v-bar-head"><span>Content Queue (Alt Text, Copy, SEO Meta)</span><span>${analytics.byRole.Content}</span></div>
              <div class="v-track"><div class="v-fill" style="width:${pct(analytics.byRole.Content)}%;background:#d97706;"></div></div>
            </div>
            <div class="v-bar-row">
              <div class="v-bar-head"><span>Unassigned (Pending Manual Triage)</span><span>${analytics.byRole.Unassigned}</span></div>
              <div class="v-track"><div class="v-fill" style="width:${pct(analytics.byRole.Unassigned)}%;background:#64748b;"></div></div>
            </div>
          </div>
        </div>
      </div>

      <div style="margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
        <strong style="font-size:15px;">Per-Page Analytics (${escapeHtml(mon?.label || 'No monitor selected')})</strong>
        <span style="font-size:12.5px;color:#64748b;">Last scan: ${mon?.lastRunAt ? escapeHtml(new Date(mon.lastRunAt).toLocaleString()) : 'Not scanned yet'}</span>
      </div>
      <div class="mon-table-wrap">
        <table class="mon-table">
          <thead>
            <tr>
              <th>Page Path</th>
              <th>HTTP Status</th>
              <th>Page Title</th>
              <th>Issues Found</th>
              <th>Health Status</th>
            </tr>
          </thead>
          <tbody>
            ${
              pages.length === 0
                ? '<tr><td colspan="5" style="color:#64748b;">No crawl data recorded yet. Click "Run Fresh Scan" above to populate real page analytics.</td></tr>'
                : pages
                    .map((p) => {
                      const ok = Number(p.status) >= 200 && Number(p.status) < 400;
                      const healthy = ok && (p.issueCount || 0) === 0;
                      return `
                        <tr>
                          <td><code>${escapeHtml(p.path)}</code></td>
                          <td><strong style="color:${ok ? '#059669' : '#dc2626'};">${escapeHtml(p.status)}</strong></td>
                          <td>${escapeHtml(p.title || p.path)}</td>
                          <td><strong>${escapeHtml(p.issueCount ?? 0)}</strong></td>
                          <td><span class="mon-mode-badge ${healthy ? 'automatic' : 'manual'}" style="background:${healthy ? '#ecfdf5' : '#fef3c7'};color:${healthy ? '#047857' : '#92400e'};">${healthy ? 'Healthy' : 'Needs Review'}</span></td>
                        </tr>`;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>`;
  }

  function renderMonitorsTab() {
    const mon = currentMonitor();
    const tasks = mon?.autoTasks || {};
    const issues = mon?.issues || [];
    const roleCounts = { all: issues.length, Design: 0, Dev: 0, Content: 0, Unassigned: 0 };
    issues.forEach((i) => {
      if (roleCounts[i.role] !== undefined) roleCounts[i.role] += 1;
    });
    const visibleIssues =
      state.roleFilter === 'all' ? issues : issues.filter((i) => i.role === state.roleFilter);

    return `
      <form class="mon-add-form" id="add-monitor-form">
        <div class="mon-field">
          <label for="new-mon-url">Add Website to Monitor (First 10 Pages Free)</label>
          <input class="mon-input" id="new-mon-url" type="url" placeholder="https://example.com or http://127.0.0.1:4176/" required />
        </div>
        <div class="mon-field">
          <label for="new-mon-label">Site Label</label>
          <input class="mon-input" id="new-mon-label" type="text" placeholder="Client Landing Page" />
        </div>
        <div class="mon-field">
          <label for="new-mon-mode">Work Mode</label>
          <select class="mon-select" id="new-mon-mode">
            <option value="automatic" selected>Automatic Work</option>
            <option value="manual">Manual Work</option>
          </select>
        </div>
        <div class="mon-field">
          <label for="new-mon-interval">Schedule</label>
          <select class="mon-select" id="new-mon-interval">
            <option value="1m">Every 1m (Live)</option>
            <option value="hourly">Hourly</option>
            <option value="daily" selected>Daily</option>
            <option value="weekly">Weekly</option>
          </select>
        </div>
        <button type="submit" class="btn btn-emerald" id="add-monitor-btn">+ Add Site</button>
      </form>

      ${
        !mon
          ? '<div class="monitor-toast">No websites added yet. Add a URL above to begin monitoring.</div>'
          : `
        <div class="mon-split-board">
          <div>
            <div style="font-size:12px;font-weight:800;text-transform:uppercase;color:#475569;margin-bottom:8px;">Your Monitored Websites (${state.monitors.length})</div>
            <div class="mon-site-list">
              ${state.monitors
                .map(
                  (m) => `
                <div class="mon-site-card ${m.id === mon.id ? 'is-selected' : ''}" data-select-mon="${escapeHtml(m.id)}">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                    <strong style="font-size:14.5px;">${escapeHtml(m.label)}</strong>
                    <span class="mon-mode-badge ${escapeHtml(m.workMode)}">${escapeHtml(m.workMode)}</span>
                  </div>
                  <div style="font-family:var(--font-mono);font-size:11.5px;color:#475569;word-break:break-all;margin-bottom:6px;">${escapeHtml(m.url)}</div>
                  <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;color:#64748b;">
                    <span>${m.pagesScannedCount || 0}/10 pages &bull; ${m.issues?.length || 0} issues &bull; ${escapeHtml(m.interval)}</span>
                    ${
                      state.monitors.length > 1
                        ? `<button type="button" class="monitor-filter-btn" data-delete-mon="${escapeHtml(m.id)}" style="padding:3px 9px;font-size:11px;">Remove</button>`
                        : ''
                    }
                  </div>
                </div>`
                )
                .join('')}
            </div>

            <div style="margin-top:18px;font-size:12px;font-weight:800;text-transform:uppercase;color:#475569;margin-bottom:8px;">Recent Activity Log</div>
            <div style="display:grid;gap:6px;">
              ${(mon.activityLog || [])
                .slice(0, 5)
                .map(
                  (a) => `
                <div style="background:#f8fafc;border:1px solid var(--border);border-radius:10px;padding:9px 11px;font-size:12px;">
                  <strong style="text-transform:uppercase;color:${a.mode === 'automatic' ? '#1d4ed8' : '#059669'};">${escapeHtml(a.mode)}</strong>
                  <span> &mdash; ${escapeHtml(a.message)}</span>
                </div>`
                )
                .join('')}
            </div>
          </div>

          <div>
            <div class="mon-config-box">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px;">
                <strong style="font-size:16px;">Customer Work Mode &amp; Automation Controls</strong>
                <span class="monitor-quota-pill">${mon.pagesScannedCount || 0} / 10 Free Pages</span>
              </div>
              <p style="font-size:13px;color:#475569;">Choose whether this website runs <strong>Automatic Work</strong> or <strong>Manual Work</strong>, and select exactly which tasks run automatically.</p>

              <div class="mon-mode-switch" role="group" aria-label="Choose automatic or manual work mode">
                <button type="button" class="mon-mode-option ${mon.workMode === 'automatic' ? 'is-active' : ''}" data-set-mode="automatic" id="mode-btn-automatic">
                  <strong style="display:block;font-size:14px;">Automatic Work</strong>
                  <span style="font-size:12px;color:#475569;">Runs on schedule &amp; executes checked tasks automatically</span>
                </button>
                <button type="button" class="mon-mode-option ${mon.workMode === 'manual' ? 'is-active' : ''}" data-set-mode="manual" id="mode-btn-manual">
                  <strong style="display:block;font-size:14px;">Manual Work</strong>
                  <span style="font-size:12px;color:#475569;">Runs only when you click scan &amp; send to integration manually</span>
                </button>
              </div>

              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
                <label for="cfg-interval" style="font-size:12.5px;font-weight:700;color:#334155;">Auto-Schedule Cadence:</label>
                <select class="assign-select" id="cfg-interval" ${mon.workMode === 'manual' ? 'disabled' : ''}>
                  <option value="1m" ${mon.interval === '1m' ? 'selected' : ''}>Every 1 min (Live Demo)</option>
                  <option value="hourly" ${mon.interval === 'hourly' ? 'selected' : ''}>Hourly</option>
                  <option value="daily" ${mon.interval === 'daily' ? 'selected' : ''}>Daily</option>
                  <option value="weekly" ${mon.interval === 'weekly' ? 'selected' : ''}>Weekly</option>
                </select>
              </div>

              <div style="font-size:12px;font-weight:800;text-transform:uppercase;color:#475569;margin-top:8px;">Select Which Work Runs Automatically:</div>
              <div class="mon-task-checks">
                <label class="mon-check-row">
                  <input type="checkbox" id="task-schedule" ${tasks.scheduleEnabled ? 'checked' : ''} />
                  <div><strong>Scheduled Background Crawls</strong><div style="font-size:12px;color:#64748b;">Crawl up to 10 pages automatically on the selected schedule</div></div>
                </label>
                <label class="mon-check-row">
                  <input type="checkbox" id="task-a11y" ${tasks.checkAccessibility ? 'checked' : ''} />
                  <div><strong>Auto-Check Accessibility</strong><div style="font-size:12px;color:#64748b;">Detect WCAG low contrast ratios, missing alt text &amp; unlabeled controls</div></div>
                </label>
                <label class="mon-check-row">
                  <input type="checkbox" id="task-links" ${tasks.checkLinks ? 'checked' : ''} />
                  <div><strong>Auto-Check Broken Links &amp; Assets</strong><div style="font-size:12px;color:#64748b;">Verify HTTP status on internal routes and media images</div></div>
                </label>
                <label class="mon-check-row">
                  <input type="checkbox" id="task-content" ${tasks.checkContent ? 'checked' : ''} />
                  <div><strong>Auto-Check Content Quality</strong><div style="font-size:12px;color:#64748b;">Flag placeholder copy, stub href="#" links, duplicate H1 &amp; meta gaps</div></div>
                </label>
                <label class="mon-check-row">
                  <input type="checkbox" id="task-assign" ${tasks.autoAssignRoles ? 'checked' : ''} />
                  <div><strong>Auto-Assign Team Roles (Design / Dev / Content)</strong><div style="font-size:12px;color:#64748b;">Uncheck to keep discovered cards Unassigned for manual triage</div></div>
                </label>
                <label class="mon-check-row">
                  <input type="checkbox" id="task-dispatch" ${tasks.autoDispatchIntegrations ? 'checked' : ''} />
                  <div><strong>Auto-Send Issues to Connected Integrations</strong><div style="font-size:12px;color:#64748b;">Automatically push findings to enabled Slack/Discord/Jira/Linear/GitHub integrations</div></div>
                </label>
              </div>

              <div style="display:flex;flex-wrap:wrap;gap:10px;">
                <button type="button" class="btn btn-dark" id="save-mon-cfg-btn">Save Work Rules</button>
                <button type="button" class="btn btn-emerald" id="run-manual-btn">Run Manual Scan</button>
                <button type="button" class="btn btn-yellow" id="run-auto-btn">Trigger Auto-Work Cycle</button>
              </div>
            </div>

            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
              <strong style="font-size:14.5px;">Issue Cards (${issues.length})</strong>
              <div class="monitor-filters">
                ${['all', 'Design', 'Dev', 'Content', 'Unassigned']
                  .map(
                    (role) =>
                      `<button type="button" class="monitor-filter-btn ${state.roleFilter === role ? 'is-active' : ''}" data-role-filter="${role}">${role === 'all' ? 'All' : role} (${roleCounts[role]})</button>`
                  )
                  .join('')}
              </div>
            </div>

            <div class="monitor-queue" id="ws-issue-queue">
              ${
                visibleIssues.length === 0
                  ? '<div class="issue-card"><div class="issue-title">No issues in this view yet.</div><p style="font-size:13px;color:#475569;">Click "Run Manual Scan" or "Trigger Auto-Work Cycle" above to scan up to 10 pages live.</p></div>'
                  : visibleIssues
                      .map((item) => {
                        const catClass =
                          item.category === 'accessibility' ? 'a11y' : item.category === 'links' ? 'links' : 'content';
                        return `
                        <article class="issue-card" data-ws-issue="${escapeHtml(item.id)}">
                          <div class="issue-head">
                            <span class="issue-type-badge ${catClass}">${escapeHtml(item.badgeLabel)}</span>
                            <span style="font-size:12px;font-weight:700;color:#475569;">${escapeHtml(item.severity)}</span>
                          </div>
                          <div class="issue-title">${escapeHtml(item.title)}</div>
                          <div class="issue-selector">${escapeHtml(item.selector)}</div>
                          <div class="issue-footer">
                            <button type="button" class="monitor-filter-btn" data-dispatch-issue="${escapeHtml(item.id)}">Send to Integration &rarr;</button>
                            <label class="assign-group">
                              <span>Assign to:</span>
                              <select class="assign-select" data-ws-assign="${escapeHtml(item.id)}">
                                <option value="Unassigned" ${item.role === 'Unassigned' ? 'selected' : ''}>Unassigned</option>
                                <option value="Design" ${item.role === 'Design' ? 'selected' : ''}>Design</option>
                                <option value="Dev" ${item.role === 'Dev' ? 'selected' : ''}>Dev</option>
                                <option value="Content" ${item.role === 'Content' ? 'selected' : ''}>Content</option>
                              </select>
                            </label>
                          </div>
                        </article>`;
                      })
                      .join('')
              }
            </div>
          </div>
        </div>`
      }`;
  }

  function renderIntegrationsTab() {
    const spec = currentProviderSpec();
    const existing = currentConfiguredIntegration();
    const cfg = existing?.config || {};

    return `
      <div class="mon-int-grid">
        <div>
          <div style="font-size:12px;font-weight:800;text-transform:uppercase;color:#475569;margin-bottom:10px;">Select Integration Provider</div>
          <div class="mon-provider-grid">
            ${state.supportedIntegrations
              .map((p) => {
                const connected = state.configuredIntegrations.find((c) => c.provider === p.provider && c.enabled);
                return `
                  <button type="button" class="mon-provider-btn ${p.provider === spec.provider ? 'is-active' : ''}" data-pick-provider="${escapeHtml(p.provider)}">
                    <span>${escapeHtml(p.label)}</span>
                    <span style="font-size:11px;color:${connected ? '#059669' : '#94a3b8'};">${connected ? 'Connected' : 'Setup'}</span>
                  </button>`;
              })
              .join('')}
          </div>

          <div style="margin-top:20px;font-size:12px;font-weight:800;text-transform:uppercase;color:#475569;margin-bottom:8px;">Configured Integrations (${state.configuredIntegrations.length})</div>
          <div class="mon-delivery-list">
            ${
              state.configuredIntegrations.length === 0
                ? '<div class="mon-delivery-item">No integrations connected yet. Pick any integration to connect &amp; test.</div>'
                : state.configuredIntegrations
                    .map(
                      (c) => `
                  <div class="mon-delivery-item" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                    <div>
                      <strong>${escapeHtml(c.name)}</strong>
                      <span style="font-size:11.5px;margin-left:6px;color:${c.enabled ? '#059669' : '#64748b'};font-weight:700;">${c.enabled ? 'Enabled' : 'Paused'} &bull; ${c.autoSync ? 'Auto-Sync ON' : 'Manual Only'}</span>
                      <div style="font-size:11.5px;color:#64748b;">Last test: ${c.lastStatus ? `HTTP ${escapeHtml(c.lastStatus)}` : 'Not tested yet'}</div>
                    </div>
                    <button type="button" class="monitor-filter-btn" data-delete-int="${escapeHtml(c.id)}">Remove</button>
                  </div>`
                    )
                    .join('')
            }
          </div>
        </div>

        <div class="mon-config-box">
          <strong style="font-size:17px;display:block;margin-bottom:4px;">Configure ${escapeHtml(spec.label)} Integration</strong>
          <p style="font-size:13px;color:#475569;margin-bottom:14px;">${escapeHtml(spec.hint)}</p>
          <form class="mon-form-grid" id="int-config-form">
            <div class="mon-field">
              <label for="int-name">Integration Label</label>
              <input class="mon-input" id="int-name" type="text" value="${escapeHtml(existing?.name || spec.label)}" required />
            </div>
            ${spec.fields
              .map((field) => {
                const isSecret = field.toLowerCase().includes('token') || field.toLowerCase().includes('key');
                return `
                  <div class="mon-field">
                    <label for="int-field-${escapeHtml(field)}">${escapeHtml(field)}</label>
                    <input class="mon-input" id="int-field-${escapeHtml(field)}" data-int-field="${escapeHtml(field)}" type="${isSecret ? 'password' : 'text'}" value="${escapeHtml(cfg[field] || '')}" placeholder="Enter ${escapeHtml(field)}" />
                  </div>`;
              })
              .join('')}
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="monitor-filter-btn" id="use-local-sink-btn">Use Local Test Webhook (/api/webhooks/sink)</button>
            </div>
            <label class="mon-check-row">
              <input type="checkbox" id="int-enabled" ${existing ? (existing.enabled ? 'checked' : '') : 'checked'} />
              <div><strong>Integration Enabled</strong></div>
            </label>
            <label class="mon-check-row">
              <input type="checkbox" id="int-autosync" ${existing ? (existing.autoSync ? 'checked' : '') : 'checked'} />
              <div><strong>Allow Automatic Work Sync</strong><div style="font-size:12px;color:#64748b;">Receive issues automatically when a monitor runs Automatic Work</div></div>
            </label>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <button type="submit" class="btn btn-dark" id="save-int-btn">Save Integration</button>
              <button type="button" class="btn btn-emerald" id="test-int-btn">Test Connection Now</button>
            </div>
          </form>
        </div>
      </div>`;
  }

  function renderDeliveriesTab() {
    return `
      <div class="mon-split-board">
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <strong style="font-size:14.5px;">Integration Delivery Receipts (${state.deliveries.length})</strong>
            <button type="button" class="monitor-filter-btn" id="refresh-deliveries-btn">Refresh</button>
          </div>
          <div class="mon-delivery-list">
            ${
              state.deliveries.length === 0
                ? '<div class="mon-delivery-item">No dispatches yet. Connect an integration and click "Test Connection Now" or send an issue card.</div>'
                : state.deliveries
                    .map(
                      (d) => `
                  <div class="mon-delivery-item">
                    <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                      <strong>${escapeHtml(d.integrationName || d.provider)} &bull; <span style="text-transform:uppercase;color:${d.mode === 'automatic' ? '#1d4ed8' : '#059669'};">${escapeHtml(d.mode)}</span></strong>
                      <span style="font-weight:800;color:${d.ok ? '#059669' : '#dc2626'};">${d.ok ? 'DELIVERED' : 'FAILED'} (${escapeHtml(d.status)})</span>
                    </div>
                    <div style="font-size:12.5px;color:#334155;">${escapeHtml(d.payloadSummary)}</div>
                    <div style="font-family:var(--font-mono);font-size:11px;color:#64748b;margin-top:4px;">${escapeHtml(d.responsePreview)}</div>
                  </div>`
                    )
                    .join('')
            }
          </div>
        </div>

        <div>
          <strong style="font-size:14.5px;display:block;margin-bottom:10px;">Local Webhook Test Receiver (/api/webhooks/sink)</strong>
          <div class="mon-delivery-list">
            ${
              state.sinkEvents.length === 0
                ? '<div class="mon-delivery-item">No local webhook payloads received yet. Use "/api/webhooks/sink" as a Webhook URL in any integration to inspect real JSON payloads live.</div>'
                : state.sinkEvents
                    .slice(0, 6)
                    .map(
                      (evt) => `
                  <div class="mon-delivery-item">
                    <div style="font-size:11.5px;font-weight:700;color:#059669;margin-bottom:4px;">Event ${escapeHtml(evt.id)} &bull; ${escapeHtml(evt.receivedAt)}</div>
                    <pre class="visual-code" style="margin-top:0;max-height:140px;overflow:auto;">${escapeHtml(JSON.stringify(evt.payload, null, 2))}</pre>
                  </div>`
                    )
                    .join('')
            }
          </div>
        </div>
      </div>`;
  }

  function wireDashboardEvents() {
    document.getElementById('auth-logout-btn')?.addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
      state.token = '';
      state.user = null;
      localStorage.removeItem(TOKEN_KEY);
      window.location.href = 'monitoring-login.html';
    });

    document.querySelectorAll('[data-ws-tab]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.activeTab = btn.getAttribute('data-ws-tab');
        if (state.activeTab === 'deliveries' || state.activeTab === 'analytics') {
          await loadAuthenticatedData().catch(() => {});
        }
        render();
      });
    });

    document.getElementById('goto-monitors-btn')?.addEventListener('click', () => {
      state.activeTab = 'monitors';
      render();
    });

    document.getElementById('quick-run-analytics-scan')?.addEventListener('click', async () => {
      const mon = currentMonitor();
      if (!mon) {
        state.activeTab = 'monitors';
        render();
        return;
      }
      state.statusMsg = `Running live 10-page scan on ${mon.url}...`;
      render();
      try {
        const res = await api(`/api/monitor/monitors/${encodeURIComponent(mon.id)}/run`, {
          method: 'POST',
          body: JSON.stringify({ trigger: mon.workMode === 'automatic' ? 'automatic' : 'manual' })
        });
        state.statusMsg = `Analytics updated: scanned ${res.monitor.pagesScannedCount}/10 pages, ${res.monitor.issues.length} issue(s).`;
        await loadAuthenticatedData();
      } catch (err) {
        state.statusMsg = `Scan error: ${err.message}`;
      }
      render();
    });

    document.getElementById('add-monitor-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/monitor/monitors', {
          method: 'POST',
          body: JSON.stringify({
            url: document.getElementById('new-mon-url').value.trim(),
            label: document.getElementById('new-mon-label').value.trim(),
            workMode: document.getElementById('new-mon-mode').value,
            interval: document.getElementById('new-mon-interval').value
          })
        });
        state.selectedMonitorId = res.monitor.id;
        state.statusMsg = `Added monitor "${res.monitor.label}" in ${res.monitor.workMode} mode.`;
        await loadAuthenticatedData();
      } catch (err) {
        state.statusMsg = `Error: ${err.message}`;
      }
      render();
    });

    document.querySelectorAll('[data-select-mon]').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-delete-mon]')) return;
        state.selectedMonitorId = card.getAttribute('data-select-mon');
        state.roleFilter = 'all';
        render();
      });
    });

    document.querySelectorAll('[data-delete-mon]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-delete-mon');
        await api(`/api/monitor/monitors/${encodeURIComponent(id)}`, { method: 'DELETE' });
        await loadAuthenticatedData();
        state.statusMsg = 'Monitor deleted.';
        render();
      });
    });

    const readConfigPayload = (overrideMode) => {
      const mon = currentMonitor();
      return {
        workMode: overrideMode || mon.workMode,
        interval: document.getElementById('cfg-interval')?.value || mon.interval,
        autoTasks: {
          scheduleEnabled: Boolean(document.getElementById('task-schedule')?.checked),
          checkAccessibility: Boolean(document.getElementById('task-a11y')?.checked),
          checkLinks: Boolean(document.getElementById('task-links')?.checked),
          checkContent: Boolean(document.getElementById('task-content')?.checked),
          autoAssignRoles: Boolean(document.getElementById('task-assign')?.checked),
          autoDispatchIntegrations: Boolean(document.getElementById('task-dispatch')?.checked)
        }
      };
    };

    document.querySelectorAll('[data-set-mode]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const mon = currentMonitor();
        if (!mon) return;
        const mode = btn.getAttribute('data-set-mode');
        const res = await api(`/api/monitor/monitors/${encodeURIComponent(mon.id)}`, {
          method: 'PATCH',
          body: JSON.stringify(readConfigPayload(mode))
        });
        state.statusMsg = `Work mode switched to ${res.monitor.workMode.toUpperCase()}.`;
        await loadAuthenticatedData();
        render();
      });
    });

    document.getElementById('save-mon-cfg-btn')?.addEventListener('click', async () => {
      const mon = currentMonitor();
      if (!mon) return;
      await api(`/api/monitor/monitors/${encodeURIComponent(mon.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(readConfigPayload())
      });
      state.statusMsg = 'Saved automation rules and selected work tasks.';
      await loadAuthenticatedData();
      render();
    });

    const triggerRun = async (triggerType) => {
      const mon = currentMonitor();
      if (!mon) return;
      try {
        await api(`/api/monitor/monitors/${encodeURIComponent(mon.id)}`, {
          method: 'PATCH',
          body: JSON.stringify(readConfigPayload())
        });
        state.statusMsg = `Running ${triggerType} 10-page crawl on ${mon.url}...`;
        render();
        const res = await api(`/api/monitor/monitors/${encodeURIComponent(mon.id)}/run`, {
          method: 'POST',
          body: JSON.stringify({ trigger: triggerType })
        });
        state.statusMsg = `${triggerType === 'automatic' ? 'Auto-Work cycle' : 'Manual scan'} finished: ${res.monitor.pagesScannedCount}/10 pages, ${res.monitor.issues.length} issue(s)${res.dispatchedCount ? `, ${res.dispatchedCount} integration alert(s) auto-sent` : ''}.`;
        await loadAuthenticatedData();
      } catch (err) {
        state.statusMsg = `Scan error: ${err.message}`;
      }
      render();
    };

    document.getElementById('run-manual-btn')?.addEventListener('click', () => triggerRun('manual'));
    document.getElementById('run-auto-btn')?.addEventListener('click', () => triggerRun('automatic'));

    document.querySelectorAll('[data-role-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.roleFilter = btn.getAttribute('data-role-filter');
        render();
      });
    });

    document.querySelectorAll('[data-ws-assign]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const mon = currentMonitor();
        if (!mon) return;
        const issueId = sel.getAttribute('data-ws-assign');
        await api(`/api/monitor/monitors/${encodeURIComponent(mon.id)}/issue`, {
          method: 'PATCH',
          body: JSON.stringify({ issueId, role: sel.value })
        });
        state.statusMsg = `Issue #${issueId} assigned to ${sel.value}.`;
        await loadAuthenticatedData();
        render();
      });
    });

    document.querySelectorAll('[data-dispatch-issue]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const mon = currentMonitor();
        if (!mon) return;
        const issueId = btn.getAttribute('data-dispatch-issue');
        try {
          const res = await api(`/api/monitor/monitors/${encodeURIComponent(mon.id)}/dispatch`, {
            method: 'POST',
            body: JSON.stringify({ issueId })
          });
          const okCount = res.receipts.filter((r) => r.ok).length;
          state.statusMsg = `Sent Issue #${issueId} manually to ${okCount}/${res.receipts.length} integration(s).`;
          await loadAuthenticatedData();
        } catch (err) {
          state.statusMsg = err.message;
        }
        render();
      });
    });

    document.querySelectorAll('[data-pick-provider]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedProvider = btn.getAttribute('data-pick-provider');
        render();
      });
    });

    document.getElementById('use-local-sink-btn')?.addEventListener('click', () => {
      const input = document.getElementById('int-field-webhookUrl');
      if (input) input.value = '/api/webhooks/sink';
    });

    const collectIntegrationPayload = () => {
      const config = {};
      document.querySelectorAll('[data-int-field]').forEach((el) => {
        config[el.getAttribute('data-int-field')] = el.value.trim();
      });
      return {
        provider: state.selectedProvider,
        name: document.getElementById('int-name')?.value.trim() || state.selectedProvider,
        enabled: Boolean(document.getElementById('int-enabled')?.checked),
        autoSync: Boolean(document.getElementById('int-autosync')?.checked),
        config
      };
    };

    document.getElementById('int-config-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/monitor/integrations', {
          method: 'POST',
          body: JSON.stringify(collectIntegrationPayload())
        });
        state.statusMsg = `Saved ${res.integration.name} integration.`;
        await loadAuthenticatedData();
      } catch (err) {
        state.statusMsg = err.message;
      }
      render();
    });

    document.getElementById('test-int-btn')?.addEventListener('click', async () => {
      try {
        const res = await api('/api/monitor/integrations/test', {
          method: 'POST',
          body: JSON.stringify(collectIntegrationPayload())
        });
        state.statusMsg = res.receipt.ok
          ? `${res.integration.name} test succeeded (HTTP ${res.receipt.status}) — check Deliveries tab!`
          : `${res.integration.name} test returned HTTP ${res.receipt.status}: ${res.receipt.responsePreview}`;
        await loadAuthenticatedData();
      } catch (err) {
        state.statusMsg = err.message;
      }
      render();
    });

    document.querySelectorAll('[data-delete-int]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-delete-int');
        await api(`/api/monitor/integrations/${encodeURIComponent(id)}`, { method: 'DELETE' });
        state.statusMsg = 'Integration removed.';
        await loadAuthenticatedData();
        render();
      });
    });

    document.getElementById('refresh-deliveries-btn')?.addEventListener('click', async () => {
      await loadAuthenticatedData();
      render();
    });
  }

  function renderDashboard() {
    const u = state.user;
    const providers = (u.authProviders || ['email']).join(', ');
    const analytics = computeAnalytics();

    root.innerHTML = `
      <div class="mon-dash-head">
        <div class="mon-user-chip">
          <div>
            <strong style="font-size:15.5px;display:block;">${escapeHtml(u.name)}</strong>
            <span style="font-size:12px;color:#cbd5e1;">${escapeHtml(u.email)}</span>
          </div>
          <span class="mon-provider-pill">${escapeHtml(providers)}</span>
        </div>
        <button type="button" class="btn btn-outline-dark" id="auth-logout-btn" style="min-height:38px;padding:7px 14px;font-size:13px;">Sign Out</button>
      </div>
      <div class="mon-nav-tabs" role="tablist" aria-label="Monitoring dashboard views">
        <button type="button" class="mon-tab-btn ${state.activeTab === 'analytics' ? 'is-active' : ''}" data-ws-tab="analytics">Dashboard &amp; Website Analytics</button>
        <button type="button" class="mon-tab-btn ${state.activeTab === 'monitors' ? 'is-active' : ''}" data-ws-tab="monitors">Monitors &amp; Auto/Manual Work (${state.monitors.length})</button>
        <button type="button" class="mon-tab-btn ${state.activeTab === 'integrations' ? 'is-active' : ''}" data-ws-tab="integrations">Integrations (${state.configuredIntegrations.filter((i) => i.enabled).length} Active)</button>
        <button type="button" class="mon-tab-btn ${state.activeTab === 'deliveries' ? 'is-active' : ''}" data-ws-tab="deliveries">Delivery Receipts (${state.deliveries.length})</button>
      </div>
      <div class="mon-panel-body">
        ${renderKpiHeader(analytics)}
        ${state.statusMsg ? `<div class="monitor-toast" id="ws-status-toast" style="margin-top:0;margin-bottom:16px;">${escapeHtml(state.statusMsg)}</div>` : ''}
        ${
          state.activeTab === 'analytics'
            ? renderAnalyticsTab(analytics)
            : state.activeTab === 'monitors'
            ? renderMonitorsTab()
            : state.activeTab === 'integrations'
            ? renderIntegrationsTab()
            : renderDeliveriesTab()
        }
      </div>`;
    wireDashboardEvents();
  }

  function render() {
    if (pageMode === 'login') {
      if (state.user) {
        window.location.href = 'monitoring-dashboard.html';
        return;
      }
      renderAuthScreen();
      return;
    }

    if (!state.user) {
      window.location.href = hasLegacyNodeBackend ? 'monitoring-login.html' : wmRouteHref('/login');
      return;
    }
    renderDashboard();
  }

  (async () => {
    if (hasLegacyNodeBackend) {
      try {
        await loadAuthenticatedData();
      } catch {
        state.user = null;
        state.token = '';
        localStorage.removeItem(TOKEN_KEY);
      }
    }
    render();
  })();
})();
