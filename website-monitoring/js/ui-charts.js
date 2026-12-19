export function detectAppBase() {
  const p = window.location.pathname || '/';
  const m = p.match(/^(.*\/website-monitoring)(?:\/.*)?$/);
  return m ? m[1] : '';
}

export const APP_BASE = detectAppBase();

export function wmUrl(target = '/') {
  const cleanTarget = String(target || '/').replace(/^#/, '');
  const qIdx = cleanTarget.indexOf('?');
  const rawPath = qIdx >= 0 ? cleanTarget.slice(0, qIdx) : cleanTarget;
  const query = qIdx >= 0 ? cleanTarget.slice(qIdx) : '';
  const normPath = !rawPath || rawPath === '/' ? '' : (rawPath.startsWith('/') ? rawPath : `/${rawPath}`);
  const fullPath = `${APP_BASE}${normPath}` || '/';
  return `${fullPath}${query}`;
}

export function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const diffMin = Math.round((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return d.toLocaleDateString();
}

export function getLifecycleBadge(lifecycle) {
  const map = {
    detected: { label: 'Detected', cls: 'tag-danger' },
    investigating: { label: 'Investigating', cls: 'tag-info' },
    diagnosed: { label: 'Diagnosed', cls: 'tag-indigo' },
    fix_proposed: { label: 'Fix Proposed', cls: 'tag-info' },
    awaiting_approval: { label: 'Awaiting Approval', cls: 'tag-warning' },
    testing: { label: 'Testing', cls: 'tag-info' },
    resolved: { label: 'Resolved', cls: 'tag-success' },
    failed: { label: 'Failed', cls: 'tag-danger' }
  };
  return map[lifecycle] || map.detected;
}

export function renderInlineHealth(score) {
  if (typeof score !== 'number') return '<span class="muted-text">—</span>';
  const color = score >= 90 ? 'var(--success)' : score >= 75 ? 'var(--warning)' : 'var(--danger)';
  return `
    <span style="display:inline-flex;align-items:center;gap:8px;">
      <span class="health-bar-track" aria-hidden="true">
        <span class="health-bar-fill" style="width:${Math.max(4, Math.min(100, score))}%;background:${color};"></span>
      </span>
      <strong style="color:${color};font-size:13px;">${score}%</strong>
    </span>
  `;
}

export function renderCodeDiffViewer(diffText, filePath = 'src/styles/buttons.css') {
  const raw = String(diffText || '').trim();
  const lines = raw ? raw.split(/\r?\n/) : ['/* No patch diff generated yet — run AI Diagnosis to prepare a fix proposal. */'];
  const renderedLines = lines
    .map((line) => {
      const cls = line.startsWith('-') && !line.startsWith('---')
        ? 'del'
        : line.startsWith('+') && !line.startsWith('+++')
          ? 'add'
          : 'ctx';
      return `<div class="diff-line ${cls}">${esc(line)}</div>`;
    })
    .join('');

  return `
    <div class="code-diff-box">
      <div class="diff-header">
        <span>${esc(filePath)}</span>
        <span>Unified Diff</span>
      </div>
      <div class="diff-lines">${renderedLines}</div>
    </div>
  `;
}

export function renderAnalyticsCharts(sites, scans, state, icons) {
  const siteIdFilter = state.trendSiteId || 'all';
  const scoped = scans
    .filter((sc) => siteIdFilter === 'all' || sc.siteId === siteIdFilter)
    .slice(0, 7)
    .reverse();

  const checks = scoped.length ? scoped : [];
  const activeIdx = Math.min(Math.max(0, state.selectedTrendIdx ?? checks.length - 1), Math.max(0, checks.length - 1));
  const selected = checks[activeIdx] || null;

  const scannedSites = sites.filter((s) => s.lastScanAt !== null && typeof s.uptime === 'number');
  const m = state.metrics && siteIdFilter === 'all' ? state.metrics : null;

  const avgHealth = m && typeof m.averageHealth === 'number'
    ? m.averageHealth
    : (checks.length
        ? Math.round(checks.reduce((acc, s) => acc + (typeof s.healthScore === 'number' ? s.healthScore : 0), 0) / checks.length)
        : null);
  const avgMs = m && typeof m.averageLatency === 'number'
    ? m.averageLatency
    : (checks.length
        ? Math.round(checks.reduce((acc, s) => acc + (typeof s.responseMs === 'number' ? s.responseMs : 0), 0) / checks.length)
        : null);
  const avgUptime = m && typeof m.fleetUptime === 'number'
    ? Number(m.fleetUptime).toFixed(2)
    : (scannedSites.length
        ? (scannedSites.reduce((acc, s) => acc + Number(s.uptime), 0) / scannedSites.length).toFixed(2)
        : null);

  // Build SVG polyline for health & latency chart from actual recorded checks
  const W = 520;
  const H = 156;
  const padX = 28;
  const padY = 18;
  const plotW = W - padX * 2;
  const plotH = H - padY * 2;

  const buildPoint = (val, minV, maxV, i, total) => {
    const x = total <= 1 ? padX + plotW / 2 : padX + (i / (total - 1)) * plotW;
    const norm = (val - minV) / Math.max(1, maxV - minV);
    const y = padY + plotH - Math.max(0, Math.min(1, norm)) * plotH;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  };

  const healthPts = checks.map((c, i) => ({
    ...buildPoint(typeof c.healthScore === 'number' ? c.healthScore : 0, 50, 100, i, checks.length),
    c
  }));

  const maxMs = Math.max(400, ...checks.map((c) => (typeof c.responseMs === 'number' ? c.responseMs : 0)));
  const msPts = checks.map((c, i) => ({
    ...buildPoint(typeof c.responseMs === 'number' ? c.responseMs : 0, 0, maxMs, i, checks.length),
    c
  }));

  const healthLine = healthPts.map((p) => `${p.x},${p.y}`).join(' ');
  const healthArea = healthPts.length
    ? `M ${healthPts[0].x},${padY + plotH} L ${healthPts.map((p) => `${p.x},${p.y}`).join(' L ')} L ${healthPts[healthPts.length - 1].x},${padY + plotH} Z`
    : '';
  const msLine = msPts.map((p) => `${p.x},${p.y}`).join(' ');

  return `
    <section class="panel-card">
      <div class="panel-header">
        <div>
          <h2 class="panel-title">Telemetry, Health &amp; Latency Trends</h2>
          <div class="muted-text" style="font-size:12.5px;margin-top:2px;">
            ${checks.length ? `Showing last ${checks.length} recorded scan(s)` : 'Run your first scan to populate real telemetry charts'}
          </div>
        </div>
        <div class="toolbar">
          <label for="trend-site-filter" class="sr-only">Filter telemetry by site</label>
          <select id="trend-site-filter" class="form-select" style="min-height:34px;font-size:12.5px;width:auto;">
            <option value="all" ${siteIdFilter === 'all' ? 'selected' : ''}>All Monitored Websites</option>
            ${sites.map((s) => `<option value="${esc(s.id)}" ${siteIdFilter === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
          </select>
        </div>
      </div>

      ${
        checks.length === 0
          ? `<div class="empty-state" style="padding:28px;">
              <p class="muted-text" style="margin:0;">No recorded scan telemetry yet. Run a scan on any website to view uptime, response time, and issue trends.</p>
            </div>`
          : `
            <div class="cards-grid" style="gap:10px;margin-bottom:16px;">
              <div class="diag-box">
                <label>Average Health</label>
                <strong style="font-size:20px;">${avgHealth}%</strong>
              </div>
              <div class="diag-box">
                <label>Avg Latency</label>
                <strong style="font-size:20px;">${avgMs} ms</strong>
              </div>
              <div class="diag-box">
                <label>Fleet Uptime</label>
                <strong style="font-size:20px;color:var(--success);">${avgUptime ?? '—'}%</strong>
              </div>
            </div>

            <div style="overflow:hidden;">
              <svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Website health score and response latency chart">
                <defs>
                  <linearGradient id="spHealthGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#2563eb" stop-opacity="0.22" />
                    <stop offset="100%" stop-color="#2563eb" stop-opacity="0.01" />
                  </linearGradient>
                </defs>
                ${[100, 75, 50]
                  .map((v) => {
                    const y = padY + plotH - ((v - 50) / 50) * plotH;
                    return `<line class="chart-grid-line" x1="${padX}" y1="${y}" x2="${W - padX}" y2="${y}" />
                            <text class="chart-axis-text" x="0" y="${y + 4}">${v}%</text>`;
                  })
                  .join('')}
                ${healthArea ? `<path d="${healthArea}" fill="url(#spHealthGrad)" />` : ''}
                ${healthLine ? `<polyline fill="none" stroke="var(--primary)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${healthLine}" />` : ''}
                ${msLine ? `<polyline fill="none" stroke="var(--warning)" stroke-width="1.8" stroke-dasharray="4 3" points="${msLine}" />` : ''}
                ${healthPts
                  .map(
                    (p, idx) => `
                  <circle cx="${p.x}" cy="${p.y}" r="${idx === activeIdx ? 6 : 4}" fill="${idx === activeIdx ? 'var(--primary)' : 'var(--surface)'}" stroke="var(--primary)" stroke-width="2.5" style="cursor:pointer;" data-trend-idx="${idx}" />
                `
                  )
                  .join('')}
              </svg>
            </div>

            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px;font-size:12px;">
              <div style="display:flex;gap:14px;flex-wrap:wrap;color:var(--muted);">
                <span><span style="display:inline-block;width:10px;height:3px;background:var(--primary);vertical-align:middle;margin-right:5px;"></span>Health Score (%)</span>
                <span><span style="display:inline-block;width:10px;height:2px;border-top:2px dashed var(--warning);vertical-align:middle;margin-right:5px;"></span>Response Time (ms)</span>
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${checks
                  .map(
                    (c, idx) => `
                  <button type="button" class="btn btn-sm ${idx === activeIdx ? 'btn-primary' : 'btn-secondary'}" style="min-height:26px;padding:2px 8px;font-size:11.5px;" data-trend-idx="${idx}">
                    #${idx + 1} · ${c.healthScore}%
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>

            ${
              selected
                ? `<div class="diag-box" style="margin-top:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                    <div>
                      <strong>Check #${activeIdx + 1}: ${esc(selected.siteName)}</strong>
                      <div class="muted-text" style="font-size:12.5px;">
                        ${selected.pagesScanned} pages crawled · ${selected.responseMs} ms latency · ${selected.issuesFound} issue(s) found · ${esc(formatTime(selected.createdAt))}
                      </div>
                    </div>
                    <span class="tag-badge ${selected.healthScore >= 90 ? 'tag-success' : 'tag-warning'}">${selected.healthScore}% Health</span>
                  </div>`
                : ''
            }
          `
      }
    </section>
  `;
}
