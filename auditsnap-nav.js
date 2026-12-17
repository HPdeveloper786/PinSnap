(() => {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canHover = window.matchMedia('(hover: hover)').matches;

  // Mobile navigation toggle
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

  // Sticky navbar elevation on scroll
  const nav = document.getElementById('site-nav') || document.querySelector('.nav');
  if (nav) {
    const syncNavScroll = () => {
      nav.classList.toggle('is-scrolled', window.scrollY > 12);
    };
    syncNavScroll();
    window.addEventListener('scroll', syncNavScroll, { passive: true });
  }

  // Scroll-triggered reveal animations (accessible + mobile scroll fallback)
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
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-visible');
              observer.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.04, rootMargin: '0px 0px 40px 0px' }
      );
      reveals.forEach((el) => observer.observe(el));
      revealInView();
      window.addEventListener('scroll', revealInView, { passive: true });
    }
  }

  // Interactive Hero Sample Audit Switcher
  const sampleBtns = document.querySelectorAll('.audit-sample-btn[data-sample]');
  const mockCard = document.getElementById('mock-card');
  const mockTitle = document.getElementById('mock-card-title');
  const mockBadge = document.getElementById('mock-card-badge');
  const mockFindings = document.getElementById('mock-findings');
  const mockPitchText = document.getElementById('mock-pitch-text');

  const samples = [
    {
      title: 'brightsmile-dental.example.com',
      badge: 'Score 61/100 (Grade D)',
      badgeClass: 'tag-badge tag-grade-low',
      findings: [
        'Critical: Missing <meta name="description"> — Google truncates snippet CTR.',
        'Critical: 4 of 6 images missing descriptive alt attributes.',
        'Warning: 2 render-blocking scripts in <head> slow mobile FCP.'
      ],
      pitch:
        'Subject: Quick site audit for brightsmile-dental.example.com (scored 61/100 — 3 quick wins)\n\nHi team, I ran a quick technical & SEO audit and spotted 3 high-impact fixes...'
    },
    {
      title: 'urbanroast-coffee.shop',
      badge: 'Score 74/100 (Grade C)',
      badgeClass: 'tag-badge tag-grade-mid',
      findings: [
        'Warning: No Schema.org JSON-LD Product/LocalBusiness markup found.',
        'Warning: 3 blocking scripts in <head> delay mobile store paint.',
        'Warning: Missing og:image & og:description for social link previews.'
      ],
      pitch:
        'Subject: Quick site audit for urbanroast-coffee.shop (scored 74/100 — 3 quick wins)\n\nHi team, adding Product JSON-LD and deferring 3 head scripts can lift mobile speed & CTR...'
    },
    {
      title: 'apex-analytics.io',
      badge: 'Score 93/100 (Grade A+)',
      badgeClass: 'tag-badge tag-grade-high',
      findings: [
        'Passed: Title, Meta Description, single <h1>, Canonical & JSON-LD active.',
        'Passed: Zero render-blocking head scripts & fast 180ms server TTFB.',
        'Warning: Heavy DOM size (1,620 nodes) — lazy-render offscreen tables.'
      ],
      pitch:
        'Subject: Quick site audit for apex-analytics.io (scored 93/100 — 1 speed polish)\n\nHi team, strong SEO foundations overall! Trimming offscreen DOM nodes will keep INP snappy...'
    }
  ];

  if (sampleBtns.length > 0 && mockCard && mockTitle && mockBadge && mockFindings && mockPitchText) {
    sampleBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-sample'));
        const item = samples[idx];
        if (!item) return;

        sampleBtns.forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });

        const applySample = () => {
          mockTitle.textContent = item.title;
          mockBadge.textContent = item.badge;
          mockBadge.className = item.badgeClass;
          mockFindings.innerHTML = '';
          item.findings.forEach((line) => {
            const li = document.createElement('li');
            const colon = line.indexOf(':');
            if (colon > 0) {
              const strong = document.createElement('strong');
              strong.textContent = line.slice(0, colon + 1);
              li.append(strong, document.createTextNode(line.slice(colon + 1)));
            } else {
              li.textContent = line;
            }
            mockFindings.appendChild(li);
          });
          mockPitchText.textContent = item.pitch;
        };

        if (reducedMotion) {
          applySample();
          return;
        }

        mockCard.classList.add('is-switching');
        window.setTimeout(() => {
          applySample();
          mockCard.classList.remove('is-switching');
        }, 110);
      });
    });
  }

  // Monthly vs Lifetime Switch
  const billMonthly = document.getElementById('bill-monthly');
  const billLifetime = document.getElementById('bill-lifetime');
  const proPriceDisplay = document.getElementById('pro-price-display');
  if (billMonthly && billLifetime && proPriceDisplay) {
    const proCfg = window.PINSNAP_SUITE_CONFIG?.auditsnap?.pro || { monthly: 19, lifetime: 59 };
    const setBilling = (mode) => {
      const isLifetime = mode === 'lifetime';
      billMonthly.classList.toggle('is-active', !isLifetime);
      billLifetime.classList.toggle('is-active', isLifetime);
      billMonthly.setAttribute('aria-pressed', String(!isLifetime));
      billLifetime.setAttribute('aria-pressed', String(isLifetime));

      proPriceDisplay.innerHTML = isLifetime
        ? `$${proCfg.lifetime} <span>lifetime license (or $${proCfg.monthly}/mo)</span>`
        : `$${proCfg.monthly} <span>/ month (or $${proCfg.lifetime} lifetime)</span>`;
    };

    billMonthly.addEventListener('click', () => setBilling('monthly'));
    billLifetime.addEventListener('click', () => setBilling('lifetime'));
  }

  // Interactive Hero Animation (desktop hover + mobile touch ripples/spotlight)
  const hero = document.getElementById('hero');
  const trails = document.getElementById('hero-trails');
  const mockup = hero?.querySelector('.mockup');

  if (!hero || !trails || reducedMotion) return;

  let targetX = 0;
  let targetY = 0;
  let curX = 0;
  let curY = 0;
  let rafId = null;
  let lastTrailAt = 0;
  let hideTouchTimer = null;

  function spawnTrail(x, y) {
    if (trails.childElementCount > 14) {
      trails.firstElementChild?.remove();
    }
    const dot = document.createElement('span');
    dot.className = 'hero-trail-pin';
    dot.style.left = `${x}px`;
    dot.style.top = `${y}px`;
    dot.addEventListener('animationend', () => dot.remove(), { once: true });
    trails.appendChild(dot);
  }

  function tick() {
    curX += (targetX - curX) * 0.16;
    curY += (targetY - curY) * 0.16;
    hero.style.setProperty('--rx', `${curX.toFixed(1)}px`);
    hero.style.setProperty('--ry', `${curY.toFixed(1)}px`);

    if (Math.abs(targetX - curX) > 0.2 || Math.abs(targetY - curY) > 0.2) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  }

  function updateHeroPoint(clientX, clientY, spawnNow) {
    const rect = hero.getBoundingClientRect();
    targetX = clientX - rect.left;
    targetY = clientY - rect.top;

    hero.style.setProperty('--mx', `${targetX.toFixed(1)}px`);
    hero.style.setProperty('--my', `${targetY.toFixed(1)}px`);
    if (!hero.classList.contains('is-hovering')) {
      curX = targetX;
      curY = targetY;
      hero.style.setProperty('--rx', `${curX.toFixed(1)}px`);
      hero.style.setProperty('--ry', `${curY.toFixed(1)}px`);
      hero.classList.add('is-hovering');
    }

    if (mockup && canHover) {
      const nx = (targetX / rect.width - 0.5) * 2;
      const ny = (targetY / rect.height - 0.5) * 2;
      mockup.style.transform = `perspective(1200px) rotateX(${(-ny * 1.4).toFixed(2)}deg) rotateY(${(nx * 1.4).toFixed(2)}deg)`;
    }

    const now = performance.now();
    if (spawnNow || now - lastTrailAt > 95) {
      lastTrailAt = now;
      spawnTrail(targetX, targetY);
    }

    if (!rafId) {
      rafId = requestAnimationFrame(tick);
    }
  }

  if (canHover) {
    hero.addEventListener('mouseenter', (e) => updateHeroPoint(e.clientX, e.clientY, false));
    hero.addEventListener('mousemove', (e) => updateHeroPoint(e.clientX, e.clientY, false));
    hero.addEventListener('mouseleave', () => {
      hero.classList.remove('is-hovering');
      if (mockup) mockup.style.transform = '';
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    });
  }

  hero.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && canHover) return;
    updateHeroPoint(e.clientX, e.clientY, true);
    if (hideTouchTimer) window.clearTimeout(hideTouchTimer);
    hideTouchTimer = window.setTimeout(() => hero.classList.remove('is-hovering'), 1100);
  });

  hero.addEventListener(
    'touchmove',
    (e) => {
      const touch = e.touches && e.touches[0];
      if (!touch) return;
      updateHeroPoint(touch.clientX, touch.clientY, false);
      if (hideTouchTimer) window.clearTimeout(hideTouchTimer);
      hideTouchTimer = window.setTimeout(() => hero.classList.remove('is-hovering'), 900);
    },
    { passive: true }
  );
})();
