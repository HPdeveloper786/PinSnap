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
})();
