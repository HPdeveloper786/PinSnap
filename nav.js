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

  // Interactive Hero Pin Inspector Demo
  const pinButtons = document.querySelectorAll('.mock-pin-btn[data-pin]');
  const mockCard = document.getElementById('mock-card');
  const mockTitle = document.getElementById('mock-card-title');
  const mockBadge = document.getElementById('mock-card-badge');
  const mockNote = document.getElementById('mock-card-note');
  const mockTrace = document.getElementById('mock-card-trace');

  const pinPresets = [
    {
      title: 'Pin #1 \u2022 Bug Report',
      badge: 'High Priority',
      badgeClass: 'tag-badge tag-bug',
      note: '"Button shifts right on 1440px viewport and triggers checkout 500 error."',
      trace: [
        'Selector: #checkout-cta',
        'Viewport: 1440x900 (DPR 2)',
        'Network: POST 500 /cart/summary (412ms)',
        'Console: Timed out loading summary'
      ].join('\n')
    },
    {
      title: 'Pin #2 \u2022 Client Review',
      badge: 'Resolved',
      badgeClass: 'tag-badge tag-resolved',
      note: '"Updated headline contrast ratio to 7.2:1 — approved for production launch."',
      trace: [
        'Selector: header.hero > h1.display',
        'Viewport: 1280x800 (DPR 1)',
        'Share Link: All-in-One Review #84F2',
        'Webhook: Slack #client-signoffs notified'
      ].join('\n')
    },
    {
      title: 'Pin #3 \u2022 Network & Console',
      badge: 'Auto-Captured',
      badgeClass: 'tag-badge tag-network',
      note: '"Background fetch failed when clicking Apply Coupon on staging."',
      trace: [
        'Selector: form.coupon-box button[type="submit"]',
        'Network: POST 500 /api/cart/coupon (389ms)',
        'Console: Uncaught Error: Invalid JSON payload',
        'Page Hook: Captured cleanly in MAIN world'
      ].join('\n')
    }
  ];

  if (pinButtons.length > 0 && mockCard && mockTitle && mockBadge && mockNote && mockTrace) {
    pinButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-pin'));
        const preset = pinPresets[idx];
        if (!preset) return;

        pinButtons.forEach((item) => {
          const isCurrent = item === btn;
          item.classList.toggle('is-active', isCurrent);
          item.setAttribute('aria-pressed', String(isCurrent));
        });

        const applyPreset = () => {
          mockTitle.textContent = preset.title;
          mockBadge.textContent = preset.badge;
          mockBadge.className = preset.badgeClass;
          mockNote.textContent = preset.note;
          mockTrace.textContent = preset.trace;
        };

        if (reducedMotion) {
          applyPreset();
          return;
        }

        mockCard.classList.add('is-switching');
        window.setTimeout(() => {
          applyPreset();
          mockCard.classList.remove('is-switching');
        }, 120);
      });
    });
  }

  // Interactive Pricing Switch (Monthly vs Lifetime display)
  const billMonthly = document.getElementById('bill-monthly');
  const billLifetime = document.getElementById('bill-lifetime');
  const proPriceDisplay = document.getElementById('pro-price-display');
  if (billMonthly && billLifetime && proPriceDisplay) {
    const proCfg = window.PINSNAP_SUITE_CONFIG?.pinsnap?.pro || { monthly: 15, lifetime: 49 };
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
    hero.addEventListener('mouseenter', (e) => {
      updateHeroPoint(e.clientX, e.clientY, false);
    });

    hero.addEventListener('mousemove', (e) => {
      updateHeroPoint(e.clientX, e.clientY, false);
    });

    hero.addEventListener('mouseleave', () => {
      hero.classList.remove('is-hovering');
      if (mockup) {
        mockup.style.transform = '';
      }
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
    hideTouchTimer = window.setTimeout(() => {
      hero.classList.remove('is-hovering');
    }, 1100);
  });

  hero.addEventListener(
    'touchmove',
    (e) => {
      const touch = e.touches && e.touches[0];
      if (!touch) return;
      updateHeroPoint(touch.clientX, touch.clientY, false);
      if (hideTouchTimer) window.clearTimeout(hideTouchTimer);
      hideTouchTimer = window.setTimeout(() => {
        hero.classList.remove('is-hovering');
      }, 900);
    },
    { passive: true }
  );
})();
