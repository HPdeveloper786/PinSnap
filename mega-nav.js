(() => {
  const THEME_KEY = 'detectbug_theme_v1';
  const SUN_SVG = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>';
  const MOON_SVG = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';

  function getSavedTheme() {
    try {
      return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  }

  function applyGlobalTheme(theme) {
    const clean = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', clean);
    try { localStorage.setItem(THEME_KEY, clean); } catch {}
    document.querySelectorAll('[data-site-theme-toggle]').forEach((btn) => {
      btn.innerHTML = clean === 'light' ? SUN_SVG : MOON_SVG;
      const label = clean === 'light' ? 'Day mode (Click for Night mode)' : 'Night mode (Click for Day mode)';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
      btn.setAttribute('aria-pressed', String(clean === 'light'));
    });
    return clean;
  }

  applyGlobalTheme(getSavedTheme());

  const nav = document.getElementById('site-nav');
  if (!nav) return;

  // Inject synchronized Day/Night theme toggle buttons into desktop actions and mobile header
  const navActions = nav.querySelector('.site-nav-actions');
  const navToggle = document.getElementById('nav-toggle');
  const navInner = nav.querySelector('.site-nav-inner');
  if (navActions && !navActions.querySelector('[data-site-theme-toggle]')) {
    const deskBtn = document.createElement('button');
    deskBtn.type = 'button';
    deskBtn.className = 'site-theme-btn site-theme-desktop';
    deskBtn.setAttribute('data-site-theme-toggle', '1');
    navActions.insertBefore(deskBtn, navActions.firstChild);
  }
  if (navInner && navToggle && !navInner.querySelector('.site-theme-mobile')) {
    const mobBtn = document.createElement('button');
    mobBtn.type = 'button';
    mobBtn.className = 'site-theme-btn site-theme-mobile';
    mobBtn.setAttribute('data-site-theme-toggle', '1');
    const mobWrap = document.createElement('div');
    mobWrap.className = 'site-nav-mobile-right';
    navInner.insertBefore(mobWrap, navToggle);
    mobWrap.appendChild(mobBtn);
    mobWrap.appendChild(navToggle);
  }
  applyGlobalTheme(getSavedTheme());

  nav.querySelectorAll('[data-site-theme-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      applyGlobalTheme(next);
    });
  });

  window.addEventListener('storage', (ev) => {
    if (ev.key === THEME_KEY && (ev.newValue === 'light' || ev.newValue === 'dark')) {
      applyGlobalTheme(ev.newValue);
    }
  });

  const syncScroll = () => {
    nav.classList.toggle('is-scrolled', window.scrollY > 10);
  };
  syncScroll();
  window.addEventListener('scroll', syncScroll, { passive: true });

  const toggle = document.getElementById('nav-toggle');
  const menu = document.getElementById('site-nav-menu');
  const dropdown = document.getElementById('product-dropdown');
  const trigger = document.getElementById('product-trigger');
  const isMobile = () => window.matchMedia('(max-width: 920px)').matches;

  const setDropdown = (open) => {
    if (!dropdown || !trigger) return;
    dropdown.classList.toggle('is-open', open);
    trigger.setAttribute('aria-expanded', String(open));
  };

  const setMobileMenu = (open) => {
    if (!toggle || !menu) return;
    menu.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (!open) setDropdown(false);
  };

  if (toggle && menu) {
    toggle.addEventListener('click', () => {
      const next = !menu.classList.contains('is-open');
      setMobileMenu(next);
    });

    menu.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        setMobileMenu(false);
        setDropdown(false);
      });
    });
  }

  if (dropdown && trigger) {
    let closeTimer = null;
    let pinned = false;

    dropdown.addEventListener('mouseenter', () => {
      if (isMobile()) return;
      if (closeTimer) clearTimeout(closeTimer);
      setDropdown(true);
    });

    dropdown.addEventListener('mouseleave', () => {
      if (isMobile() || pinned) return;
      closeTimer = setTimeout(() => setDropdown(false), 140);
    });

    trigger.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (isMobile()) {
        setDropdown(!dropdown.classList.contains('is-open'));
        return;
      }
      if (!pinned) {
        pinned = true;
        setDropdown(true);
      } else {
        pinned = false;
        setDropdown(false);
      }
    });

    document.addEventListener('click', (event) => {
      if (!dropdown.contains(event.target)) {
        pinned = false;
        setDropdown(false);
      }
      if (isMobile() && menu && toggle && !nav.contains(event.target)) {
        setMobileMenu(false);
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        pinned = false;
        setDropdown(false);
        setMobileMenu(false);
      }
    });
  }

  if (['127.0.0.1', 'localhost'].includes(window.location.hostname) && window.location.port === '4174') {
    document.querySelectorAll('a[href^="website-monitoring/"]').forEach((a) => {
      a.href = 'http://127.0.0.1:4173/#/';
    });
  }

  // =========================================================
  // Premium Motion, Spotlight, Card Sheen & Mouse/Touch FX
  // =========================================================
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canHover = window.matchMedia('(hover: hover)').matches;

  // 1. Top reading / scroll progress bar
  const progressBar = document.createElement('div');
  progressBar.className = 'fx-scroll-progress';
  progressBar.setAttribute('aria-hidden', 'true');
  document.body.prepend(progressBar);

  let scrollTicking = false;
  const updateScrollProgress = () => {
    scrollTicking = false;
    const doc = document.documentElement;
    const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
    const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
    progressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
  };
  updateScrollProgress();
  window.addEventListener(
    'scroll',
    () => {
      if (!scrollTicking) {
        scrollTicking = true;
        requestAnimationFrame(updateScrollProgress);
      }
    },
    { passive: true }
  );

  if (reducedMotion) return;

  // 2. Hero, Article Hero & CTA Band Cursor Spotlight + Reticle + Tap Ripples
  const fxContainers = document.querySelectorAll('.hero, .article-hero, .cta-band');
  fxContainers.forEach((zone) => {
    if (zone.querySelector('.hero-fx')) return;

    const layer = document.createElement('div');
    layer.className = 'fx-hero-layer';
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML =
      '<div class="fx-hero-ambient"></div>' +
      '<div class="fx-hero-spotlight"></div>' +
      '<div class="fx-hero-grid"></div>' +
      '<div class="fx-reticle"></div>';
    zone.prepend(layer);

    let targetX = zone.clientWidth * 0.5;
    let targetY = zone.clientHeight * 0.35;
    let curX = targetX;
    let curY = targetY;
    let rafId = null;
    let hideTimer = null;

    const spawnRipple = (x, y) => {
      if (layer.querySelectorAll('.fx-ripple').length > 8) {
        layer.querySelector('.fx-ripple')?.remove();
      }
      const ripple = document.createElement('span');
      ripple.className = 'fx-ripple';
      ripple.style.left = `${x.toFixed(1)}px`;
      ripple.style.top = `${y.toFixed(1)}px`;
      ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
      layer.appendChild(ripple);
    };

    const tick = () => {
      curX += (targetX - curX) * 0.16;
      curY += (targetY - curY) * 0.16;
      zone.style.setProperty('--fx-rx', `${curX.toFixed(1)}px`);
      zone.style.setProperty('--fx-ry', `${curY.toFixed(1)}px`);

      if (Math.abs(targetX - curX) > 0.25 || Math.abs(targetY - curY) > 0.25) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };

    const setPoint = (clientX, clientY, withRipple) => {
      const rect = zone.getBoundingClientRect();
      targetX = clientX - rect.left;
      targetY = clientY - rect.top;
      zone.style.setProperty('--fx-mx', `${targetX.toFixed(1)}px`);
      zone.style.setProperty('--fx-my', `${targetY.toFixed(1)}px`);

      if (!zone.classList.contains('is-fx-active')) {
        curX = targetX;
        curY = targetY;
        zone.style.setProperty('--fx-rx', `${curX.toFixed(1)}px`);
        zone.style.setProperty('--fx-ry', `${curY.toFixed(1)}px`);
        zone.classList.add('is-fx-active');
      }

      if (withRipple) spawnRipple(targetX, targetY);
      if (!rafId) rafId = requestAnimationFrame(tick);
    };

    if (canHover) {
      zone.addEventListener('mousemove', (e) => setPoint(e.clientX, e.clientY, false));
      zone.addEventListener('mouseleave', () => {
        zone.classList.remove('is-fx-active');
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
      });
    }

    zone.addEventListener('pointerdown', (e) => {
      setPoint(e.clientX, e.clientY, true);
      if (!canHover || e.pointerType !== 'mouse') {
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(() => zone.classList.remove('is-fx-active'), 950);
      }
    });

    zone.addEventListener(
      'touchmove',
      (e) => {
        const touch = e.touches && e.touches[0];
        if (!touch) return;
        setPoint(touch.clientX, touch.clientY, false);
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(() => zone.classList.remove('is-fx-active'), 850);
      },
      { passive: true }
    );
  });

  if (canHover) {
    // 3. Bento & Feature Card Surface Spotlight
    const glowCards = document.querySelectorAll('.pillar-card, .eco-card, .tier-card, .blog-card, .issue-card, .card');
    glowCards.forEach((card) => {
      card.classList.add('fx-glow-card');
      card.addEventListener('mousemove', (e) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--card-x', `${(e.clientX - rect.left).toFixed(1)}px`);
        card.style.setProperty('--card-y', `${(e.clientY - rect.top).toFixed(1)}px`);
      });
    });

    // 4. Subtle 3D Perspective Tilt on Showcase Media Cards
    const tiltCards = document.querySelectorAll('.split-media, .monitor-browser-mock');
    tiltCards.forEach((el) => {
      el.addEventListener('mousemove', (e) => {
        const rect = el.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
        el.style.transform = `perspective(1100px) rotateX(${(-ny * 1.6).toFixed(2)}deg) rotateY(${(nx * 1.6).toFixed(2)}deg)`;
      });
      el.addEventListener('mouseleave', () => {
        el.style.transform = '';
      });
    });

    // 5. Subtle Magnetic Micro-Attraction on Primary CTA Buttons
    const magButtons = document.querySelectorAll('.btn-yellow, .btn-emerald, .btn-primary, .site-nav-cta');
    magButtons.forEach((btn) => {
      btn.addEventListener('mousemove', (e) => {
        const rect = btn.getBoundingClientRect();
        const dx = ((e.clientX - rect.left) / rect.width - 0.5) * 6;
        const dy = ((e.clientY - rect.top) / rect.height - 0.5) * 4;
        btn.style.transform = `translate3d(${dx.toFixed(1)}px, ${(dy - 1.5).toFixed(1)}px, 0)`;
      });
      btn.addEventListener('mouseleave', () => {
        btn.style.transform = '';
      });
    });
  }

  // GitHub Pages static fallback: upgrade website-monitoring subpaths cleanly to query routes without 404
  if (window.location.hostname.endsWith('.github.io')) {
    const rewriteStaticWmUrl = (rawHref) => {
      if (!rawHref) return null;
      if (/^(?:\.\/|\/)?website-monitoring\/?$/.test(rawHref)) {
        return new URL('website-monitoring/', window.location.href).href;
      }
      const m = rawHref.match(/^(?:\.\/|\/)?website-monitoring\/(login|signup|dashboard|sites|issues|autofix|scans|integrations|settings|verify-email|forgot-password|reset-password|pricing)(?:\?(.*))?$/);
      if (!m) return null;
      const dirUrl = new URL('website-monitoring/', window.location.href).href;
      const extra = m[2] ? `&${m[2]}` : '';
      return `${dirUrl}?route=${encodeURIComponent('/' + m[1])}${extra}`;
    };

    document.querySelectorAll('a[href]').forEach((a) => {
      const nextUrl = rewriteStaticWmUrl(a.getAttribute('href') || '');
      if (nextUrl) a.setAttribute('href', nextUrl);
    });

    document.addEventListener('click', (ev) => {
      const a = ev.target.closest('a[href]');
      if (!a || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      const nextUrl = rewriteStaticWmUrl(a.getAttribute('href') || '');
      if (nextUrl) {
        ev.preventDefault();
        window.location.href = nextUrl;
      }
    });
  }
})();
