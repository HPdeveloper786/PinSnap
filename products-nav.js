(() => {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Mobile nav toggle
  const toggle = document.getElementById('nav-toggle');
  const links = document.getElementById('nav-links');
  if (toggle && links) {
    toggle.addEventListener('click', () => {
      const open = links.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    links.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        links.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
      });
    });
  }

  // Scroll reveal
  const reveals = document.querySelectorAll('.reveal');
  if (reveals.length > 0) {
    const revealInView = () => {
      const vh = window.innerHeight || document.documentElement.clientHeight;
      reveals.forEach((el) => {
        if (el.classList.contains('is-visible')) return;
        const rect = el.getBoundingClientRect();
        if (rect.top <= vh + 40 && rect.bottom >= -40) {
          el.classList.add('is-visible');
        }
      });
    };

    if (reducedMotion || typeof IntersectionObserver !== 'function') {
      reveals.forEach((el) => el.classList.add('is-visible'));
    } else {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-visible');
              io.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.04, rootMargin: '0px 0px 40px 0px' }
      );
      reveals.forEach((el) => io.observe(el));
      revealInView();
      window.addEventListener('scroll', revealInView, { passive: true });
    }
  }

  // Interactive Marker.io-style 4-Step Tour Switcher
  const tourTabs = document.querySelectorAll('.tour-tab[data-tour]');
  const tourStage = document.getElementById('tour-stage');
  const tourBadge = document.getElementById('tour-badge');
  const tourTitle = document.getElementById('tour-title');
  const tourDesc = document.getElementById('tour-desc');
  const tourBullets = document.getElementById('tour-bullets');
  const tourVisual = document.getElementById('tour-visual');

  const tourSteps = [
    {
      badge: 'PinSnap \u2022 Visual Feedback',
      badgeClass: 'tour-badge pinsnap',
      title: 'Click any element to pin annotated feedback',
      desc: 'Skip messy cropped screenshots. Hover and click on live sites or localhost to capture an annotated screenshot with red arrows and PII blur.',
      bullets: [
        'Moveable pin boxes anywhere on screen',
        'Built-in arrow drawing & blur redaction tools',
        '5 free pins/day \u2014 unlimited in PinSnap Pro'
      ],
      visualHtml: `
        <div class="visual-card dark">
          <div class="visual-row">
            <strong>Pin #1 &bull; Checkout CTA Button</strong>
            <span style="font-size:11px;font-weight:700;background:rgba(250,204,21,0.16);color:#facc15;padding:3px 9px;border-radius:9999px;">Arrow &amp; Blur Active</span>
          </div>
          <p style="font-size:13px;color:#d4d4d8;">"Button shifts right on 1440px viewport \u2014 redacted customer email <span class="blur-demo">vip@client.com</span> before export."</p>
          <div class="visual-code">Selector: #checkout-cta
Viewport: 1440x900 (DPR 2)
Origin: https://staging.client-site.com</div>
        </div>`
    },
    {
      badge: 'PinSnap \u2022 Developer Context',
      badgeClass: 'tour-badge pinsnap',
      title: 'Auto-capture console & failed network logs',
      desc: 'Developers stop asking "what happened?" Every PinSnap report automatically attaches console errors and failed fetch/XHR requests.',
      bullets: [
        'Captures console.error & unhandled promise rejections',
        'Logs failed fetch() & XMLHttpRequest status + timing',
        'Works on localhost, staging & behind logins'
      ],
      visualHtml: `
        <div class="visual-card dark">
          <div class="visual-row">
            <strong>Runtime Diagnostic Capture</strong>
            <span style="font-size:11px;font-weight:700;background:rgba(56,189,248,0.16);color:#38bdf8;padding:3px 9px;border-radius:9999px;">MAIN World Hook</span>
          </div>
          <div class="visual-code">[network.fetch] POST 500 /api/cart/summary (412ms)
[console.error] Timed out waiting for checkout session
[window.error] Uncaught TypeError at app.js:184
[environment] Chrome 131 \u2022 Windows 11 \u2022 1440x900</div>
        </div>`
    },
    {
      badge: 'AuditSnap \u2022 Client Prospecting',
      badgeClass: 'tour-badge auditsnap',
      title: 'Run an 18-point SEO & site audit in 1 click',
      desc: 'Before pitching any prospect, open their website and generate an instant diagnostic score across SEO, performance, accessibility & social tags.',
      bullets: [
        'Checks titles, meta descriptions, H1 order & JSON-LD',
        'Flags blocking <head> scripts, TTFB & missing image alts',
        '1 free audit/day \u2014 unlimited in AuditSnap Pro'
      ],
      visualHtml: `
        <div class="visual-card">
          <div class="visual-row">
            <strong>brightsmile-dental.example.com</strong>
            <span style="font-size:12px;font-weight:800;background:#fee2e2;color:#dc2626;padding:3px 10px;border-radius:9999px;">61 / 100 (Grade D)</span>
          </div>
          <div class="visual-bars">
            <div class="v-bar-row"><div class="v-bar-head"><span>SEO</span><span>54/100</span></div><div class="v-track"><div class="v-fill" style="width:54%;background:#dc2626"></div></div></div>
            <div class="v-bar-row"><div class="v-bar-head"><span>Performance</span><span>78/100</span></div><div class="v-track"><div class="v-fill" style="width:78%"></div></div></div>
            <div class="v-bar-row"><div class="v-bar-head"><span>Accessibility</span><span>63/100</span></div><div class="v-track"><div class="v-fill" style="width:63%;background:#d97706"></div></div></div>
            <div class="v-bar-row"><div class="v-bar-head"><span>Social &amp; Trust</span><span>79/100</span></div><div class="v-track"><div class="v-fill" style="width:79%"></div></div></div>
          </div>
        </div>`
    },
    {
      badge: 'Website Monitoring \u2022 NEW',
      badgeClass: 'tour-badge monitoring',
      title: 'Website issues, found automatically after launch',
      desc: 'Run scheduled scans (Starter Free: up to 3 websites, 10 pages/scan) to flag low contrast, missing alt text, broken links & content quality issues right on the page.',
      bullets: [
        'Accessibility checks: low contrast & missing alt text',
        'Automatic broken 404 link & asset detection',
        'Assign issue cards straight to Design, Dev, or Content'
      ],
      visualHtml: `
        <div class="visual-card">
          <div class="visual-row">
            <strong>Scheduled Scan \u2022 8/10 Free Pages</strong>
            <span style="font-size:11px;font-weight:700;background:#eef2ff;color:#4338ca;padding:3px 9px;border-radius:9999px;">3 Issues Found</span>
          </div>
          <div class="visual-code" style="color:#e2e8f0">[Design] Low contrast 2.8:1 on .hero-sub (WCAG AA fail)
[Dev] Broken link /pricing-old returned HTTP 404
[Content] 4 hero product images missing alt text</div>
        </div>`
    },
    {
      badge: 'Both Pro Extensions \u2022 Client Delivery',
      badgeClass: 'tour-badge auditsnap',
      title: 'White-label reports, cold pitches & Slack sync',
      desc: 'Share 1 live link with clients with zero accounts needed. AuditSnap stamps your agency CTA; PinSnap fires Slack/Discord alerts on updates.',
      bullets: [
        'White-label HTML & PDF print reports with your agency CTA',
        'Auto-written Cold Email Pitch citing real site issues',
        'Two-way Open/Resolved sync & Slack/Discord webhooks'
      ],
      visualHtml: `
        <div class="visual-card">
          <div class="visual-row">
            <strong>Prepared by Apex Growth Studio</strong>
            <span style="font-size:11px;font-weight:700;background:#ecfdf5;color:#059669;padding:3px 9px;border-radius:9999px;">Live Share Link</span>
          </div>
          <div class="visual-code" style="color:#e2e8f0">Subject: Quick site audit (61/100 \u2014 3 quick wins)

Hi team \u2014 I spotted missing meta descriptions, 4 unlabelled images &amp; 2 blocking scripts...
[Slack Alert] Pin #2 marked Resolved on staging!</div>
        </div>`
    }
  ];

  if (tourTabs.length > 0 && tourStage && tourBadge && tourTitle && tourDesc && tourBullets && tourVisual) {
    tourTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const idx = Number(tab.getAttribute('data-tour'));
        const step = tourSteps[idx];
        if (!step) return;

        tourTabs.forEach((t) => {
          const active = t === tab;
          t.classList.toggle('is-active', active);
          t.setAttribute('aria-selected', String(active));
        });

        const applyStep = () => {
          tourBadge.textContent = step.badge;
          tourBadge.className = step.badgeClass;
          tourTitle.textContent = step.title;
          tourDesc.textContent = step.desc;
          tourBullets.innerHTML = step.bullets
            .map(
              (line) =>
                `<li><svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>${line.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</span></li>`
            )
            .join('');
          tourVisual.innerHTML = step.visualHtml;
        };

        if (reducedMotion) {
          applyStep();
          return;
        }

        tourStage.classList.add('is-switching');
        window.setTimeout(() => {
          applyStep();
          tourStage.classList.remove('is-switching');
        }, 100);
      });
    });
  }

  // Interactive & Live Website Monitoring Engine Controller (monitoring.html)
  const monitorQueue = document.getElementById('monitor-queue');
  const flaggedBody = document.getElementById('monitor-flagged-body');
  const monitorFilterBtns = document.querySelectorAll('.monitor-filter-btn[data-role]');
  const monitorToast = document.getElementById('monitor-toast');
  const cadenceBtns = document.querySelectorAll('.monitor-cadence-btn[data-cadence]');
  const scanForm = document.getElementById('monitor-scan-form');
  const urlInput = document.getElementById('monitor-url-input');
  const scanBtn = document.getElementById('monitor-scan-btn');
  const demoBtn = document.getElementById('monitor-demo-btn');
  const domainPill = document.getElementById('monitor-domain-pill');
  const quotaPill = document.getElementById('monitor-quota-pill');
  const pagesStrip = document.getElementById('monitor-pages-strip');
  const browserHeadPath = document.getElementById('monitor-browser-head-path');
  const browserHeadCount = document.getElementById('monitor-browser-head-count');

  let activeRoleFilter = 'all';
  let activeScanId = null;
  let activeSchedule = 'Daily at 06:00 UTC';

  const escapeHtml = (str) =>
    String(str ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');

  const syncMonitorView = () => {
    if (!monitorQueue) return;
    const cards = monitorQueue.querySelectorAll('.issue-card[data-issue-id]');
    const counts = { all: 0, Design: 0, Dev: 0, Content: 0 };

    cards.forEach((card) => {
      const role = card.getAttribute('data-role') || 'Dev';
      counts.all += 1;
      if (counts[role] !== undefined) counts[role] += 1;
      const show = activeRoleFilter === 'all' || activeRoleFilter === role;
      card.classList.toggle('is-hidden', !show);
    });

    monitorFilterBtns.forEach((btn) => {
      const role = btn.getAttribute('data-role');
      const baseLabel = btn.getAttribute('data-label') || role;
      const count = role === 'all' ? counts.all : (counts[role] ?? 0);
      btn.textContent = `${baseLabel} (${count})`;
      btn.classList.toggle('is-active', role === activeRoleFilter);
    });
  };

  const selectIssue = (issueId) => {
    if (!monitorQueue || !flaggedBody) return;
    monitorQueue.querySelectorAll('.issue-card[data-issue-id]').forEach((card) => {
      card.classList.toggle('is-selected', card.getAttribute('data-issue-id') === issueId);
    });
    flaggedBody.querySelectorAll('.monitor-flagged-block[data-target-issue]').forEach((block) => {
      block.classList.toggle('is-selected', block.getAttribute('data-target-issue') === issueId);
    });
  };

  const renderLiveScanResult = (scan) => {
    activeScanId = scan.scanId || null;
    if (domainPill) domainPill.textContent = scan.startUrl || scan.targetOrigin;
    if (quotaPill) quotaPill.textContent = `${scan.pagesScannedCount || 0} / ${scan.maxFreePages || 10} Free Pages Scanned`;
    if (browserHeadPath) {
      const firstPath = scan.pages?.[0]?.path || '/';
      browserHeadPath.textContent = `${firstPath} • Live Crawl`;
    }
    if (browserHeadCount) browserHeadCount.textContent = `${scan.issues?.length || 0} Auto-Flags`;

    if (pagesStrip && Array.isArray(scan.pages)) {
      pagesStrip.innerHTML =
        '<span style="font-size:12px;font-weight:700;color:#475569;">Crawled Pages:</span>' +
        scan.pages
          .map((p) => {
            const ok = Number(p.status) >= 200 && Number(p.status) < 400;
            return `<span class="monitor-page-pill"><span class="${ok ? 'code-ok' : 'code-err'}">${escapeHtml(p.status)}</span> ${escapeHtml(p.path)}</span>`;
          })
          .join('');
    }

    const issues = Array.isArray(scan.issues) ? scan.issues : [];

    if (flaggedBody) {
      if (issues.length === 0) {
        flaggedBody.innerHTML =
          '<div class="monitor-flagged-block is-selected"><div class="monitor-flagged-head"><span class="monitor-pin" style="background:#059669;">✓</span><span>All Checked Pages Passed</span></div><p style="font-size:12.5px;color:#475569;">No accessibility contrast, broken link, or content quality issues detected across the crawled pages.</p></div>';
      } else {
        flaggedBody.innerHTML = issues
          .slice(0, 6)
          .map((item, idx) => {
            const roleClass = (item.role || 'Dev').toLowerCase();
            return `
              <div class="monitor-flagged-block${idx === 0 ? ' is-selected' : ''}" data-target-issue="${escapeHtml(item.id)}">
                <div class="monitor-flagged-head">
                  <span class="monitor-pin ${escapeHtml(roleClass)}">${escapeHtml(item.id)}</span>
                  <span>${escapeHtml(item.badgeLabel)}</span>
                </div>
                <p style="font-size:12.5px;color:#475569;">${escapeHtml(item.title)}</p>
              </div>`;
          })
          .join('');
      }
    }

    if (monitorQueue) {
      if (issues.length === 0) {
        monitorQueue.innerHTML =
          '<article class="issue-card is-selected"><div class="issue-title">Clean scan! Zero issues found across crawled pages.</div><p style="font-size:13px;color:#475569;margin-top:6px;">Scheduled monitoring will keep checking this site automatically on your chosen cadence.</p></article>';
      } else {
        monitorQueue.innerHTML = issues
          .map((item, idx) => {
            const catClass =
              item.category === 'accessibility' ? 'a11y' : item.category === 'links' ? 'links' : 'content';
            return `
              <article class="issue-card${idx === 0 ? ' is-selected' : ''}" data-issue-id="${escapeHtml(item.id)}" data-role="${escapeHtml(item.role)}">
                <div class="issue-head">
                  <span class="issue-type-badge ${catClass}">${escapeHtml(item.badgeLabel)}</span>
                  <span style="font-size:12px;font-weight:700;color:#475569;">${escapeHtml(item.severity)}</span>
                </div>
                <div class="issue-title">${escapeHtml(item.title)}</div>
                <div class="issue-selector">${escapeHtml(item.selector)}</div>
                <div class="issue-footer">
                  <span style="font-size:12.5px;color:#475569;">Fix: ${escapeHtml(item.fix)}</span>
                  <label class="assign-group">
                    <span>Assign to:</span>
                    <select class="assign-select" data-issue-select="${escapeHtml(item.id)}" aria-label="Assign issue ${escapeHtml(item.id)}">
                      <option value="Design"${item.role === 'Design' ? ' selected' : ''}>Design</option>
                      <option value="Dev"${item.role === 'Dev' ? ' selected' : ''}>Dev</option>
                      <option value="Content"${item.role === 'Content' ? ' selected' : ''}>Content</option>
                    </select>
                  </label>
                </div>
              </article>`;
          })
          .join('');
      }
    }

    activeRoleFilter = 'all';
    syncMonitorView();
  };

  if (monitorQueue) {
    monitorFilterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeRoleFilter = btn.getAttribute('data-role') || 'all';
        syncMonitorView();
      });
    });

    if (flaggedBody) {
      flaggedBody.addEventListener('click', (event) => {
        const block = event.target.closest('.monitor-flagged-block[data-target-issue]');
        if (!block) return;
        const target = block.getAttribute('data-target-issue');
        if (!target) return;
        activeRoleFilter = 'all';
        syncMonitorView();
        selectIssue(target);
      });
    }

    monitorQueue.addEventListener('change', async (event) => {
      const sel = event.target.closest('.assign-select[data-issue-select]');
      if (!sel) return;
      const issueId = sel.getAttribute('data-issue-select');
      const nextRole = sel.value;
      const card = monitorQueue.querySelector(`.issue-card[data-issue-id="${issueId}"]`);
      const pin = flaggedBody?.querySelector(`.monitor-flagged-block[data-target-issue="${issueId}"] .monitor-pin`);
      if (card) card.setAttribute('data-role', nextRole);
      if (pin) pin.className = `monitor-pin ${nextRole.toLowerCase()}`;
      syncMonitorView();

      if (activeScanId) {
        try {
          await fetch('/api/monitor/issue', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scanId: activeScanId, issueId, role: nextRole })
          });
        } catch {
          // ignore network error on static hosting
        }
      }

      if (monitorToast) {
        monitorToast.textContent = `Issue #${issueId} assigned to ${nextRole} & queued for team alert.`;
      }
    });

    cadenceBtns.forEach((btn) => {
      btn.addEventListener('click', async () => {
        cadenceBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        activeSchedule = btn.getAttribute('data-cadence') || activeSchedule;
        if (activeScanId) {
          try {
            await fetch('/api/monitor/schedule', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ scanId: activeScanId, schedule: activeSchedule })
            });
          } catch {
            // static fallback
          }
        }
        if (monitorToast) {
          monitorToast.textContent = `Scheduled scan frequency set to: ${activeSchedule}. Starter Free covers up to 3 sites (10 pages/scan).`;
        }
      });
    });

    const isStaticHost = () => window.location.hostname.endsWith('github.io') || window.location.protocol === 'file:';
    const runLiveScan = async (targetUrl) => {
      if (!targetUrl) return;
      if (isStaticHost()) {
        if (monitorToast) {
          monitorToast.textContent = `Interactive preview active for ${targetUrl}. Launch Website Monitoring workspace to configure backend scans.`;
        }
        return;
      }
      if (scanBtn) {
        scanBtn.disabled = true;
        scanBtn.textContent = 'Scanning...';
      }
      if (monitorToast) {
        monitorToast.textContent = `Crawling up to 10 free pages on ${targetUrl}...`;
      }
      try {
        const res = await fetch('/api/monitor/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: targetUrl, schedule: activeSchedule, maxPages: 10 })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Scan failed');
        renderLiveScanResult(data);
        if (monitorToast) {
          monitorToast.textContent = `Live scan complete: checked ${data.pagesScannedCount}/10 pages and found ${data.issues.length} actionable issues.`;
        }
      } catch (err) {
        if (monitorToast) {
          monitorToast.textContent = `Scanner unavailable on static host (${err?.message || 'run local server on port 4174'}). Showing built-in sample issues.`;
        }
      } finally {
        if (scanBtn) {
          scanBtn.disabled = false;
          scanBtn.textContent = 'Run 10-Page Scan';
        }
      }
    };

    if (scanForm && urlInput) {
      scanForm.addEventListener('submit', (event) => {
        event.preventDefault();
        runLiveScan(urlInput.value.trim());
      });
    }

    if (demoBtn && urlInput) {
      demoBtn.addEventListener('click', () => {
        const demoUrl = `${window.location.origin}/sample-client-site.html`;
        urlInput.value = demoUrl;
        runLiveScan(demoUrl);
      });
    }

    syncMonitorView();
  }

  // Interactive Blog Category Filter (blog.html)
  const blogFilterBtns = document.querySelectorAll('.blog-filter-btn[data-category]');
  const blogCards = document.querySelectorAll('.blog-card[data-category]');
  if (blogFilterBtns.length > 0 && blogCards.length > 0) {
    blogFilterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const category = btn.getAttribute('data-category') || 'all';
        blogFilterBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        blogCards.forEach((card) => {
          const cardCat = card.getAttribute('data-category');
          const visible = category === 'all' || cardCat === category;
          card.classList.toggle('is-hidden', !visible);
        });
      });
    });
  }

  // Interactive Integrations Filter (products.html#integrations)
  const intFilterBtns = document.querySelectorAll('.int-filter-btn[data-int-cat]');
  const intCards = document.querySelectorAll('.eco-card[data-int-cat]');
  if (intFilterBtns.length > 0 && intCards.length > 0) {
    intFilterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = btn.getAttribute('data-int-cat') || 'all';
        intFilterBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        intCards.forEach((card) => {
          const cardCat = card.getAttribute('data-int-cat');
          card.classList.toggle('is-hidden', cat !== 'all' && cardCat !== cat);
        });
      });
    });
  }
})();
