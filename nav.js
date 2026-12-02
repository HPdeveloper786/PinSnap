(() => {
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

  // Interactive Hero Mouse Animation (starts on hover inside .hero)
  const hero = document.getElementById('hero');
  const trails = document.getElementById('hero-trails');
  const mockup = hero?.querySelector('.mockup');
  const canHover = window.matchMedia('(hover: hover)').matches;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (!hero || !trails || !canHover || reducedMotion) return;

  let targetX = 0;
  let targetY = 0;
  let curX = 0;
  let curY = 0;
  let rafId = null;
  let lastTrailAt = 0;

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

  hero.addEventListener('mouseenter', (e) => {
    const rect = hero.getBoundingClientRect();
    targetX = e.clientX - rect.left;
    targetY = e.clientY - rect.top;
    curX = targetX;
    curY = targetY;
    hero.style.setProperty('--mx', `${targetX}px`);
    hero.style.setProperty('--my', `${targetY}px`);
    hero.style.setProperty('--rx', `${curX}px`);
    hero.style.setProperty('--ry', `${curY}px`);
    hero.classList.add('is-hovering');
  });

  hero.addEventListener('mousemove', (e) => {
    const rect = hero.getBoundingClientRect();
    targetX = e.clientX - rect.left;
    targetY = e.clientY - rect.top;

    hero.style.setProperty('--mx', `${targetX.toFixed(1)}px`);
    hero.style.setProperty('--my', `${targetY.toFixed(1)}px`);
    if (!hero.classList.contains('is-hovering')) {
      hero.classList.add('is-hovering');
    }

    if (mockup) {
      const nx = (targetX / rect.width - 0.5) * 2;
      const ny = (targetY / rect.height - 0.5) * 2;
      mockup.style.transform = `perspective(1200px) rotateX(${(-ny * 1.4).toFixed(2)}deg) rotateY(${(nx * 1.4).toFixed(2)}deg)`;
    }

    const now = performance.now();
    if (now - lastTrailAt > 95) {
      lastTrailAt = now;
      spawnTrail(targetX, targetY);
    }

    if (!rafId) {
      rafId = requestAnimationFrame(tick);
    }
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
})();
