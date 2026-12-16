'use strict';

// Menu, sticky header and parallax scrolling.
(() => {
  const topbar = document.getElementById('topbar');
  const menuButton = document.getElementById('menuButton');
  const nav = document.getElementById('mainNav');

  function setMenu(open) {
    nav.dataset.open = String(open);
    menuButton.setAttribute('aria-expanded', String(open));
  }
  menuButton.addEventListener('click', () => setMenu(nav.dataset.open !== 'true'));
  nav.addEventListener('click', event => {
    if (event.target.closest('a')) setMenu(false);
  });

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const scenes = [...document.querySelectorAll('[data-parallax]')].map(element => ({
    element,
    anchor: element.dataset.parallax,
    layers: [...element.querySelectorAll('[data-depth]')].map(layer => ({
      element: layer,
      depth: Number(layer.dataset.depth),
      sway: Number(layer.dataset.sway || 0),
      fade: 'fade' in layer.dataset
    }))
  }));

  // data-depth: share of the scroll a layer lags behind by. Negative moves ahead.
  // data-sway: pixels a layer shifts sideways as the mouse crosses the screen.
  let pointer = 0;
  let easedPointer = 0;
  let queued = false;

  function draw() {
    queued = false;
    topbar.dataset.scrolled = String(window.scrollY > 24);
    if (reducedMotion.matches) return;

    easedPointer += (pointer - easedPointer) * .09;
    scenes.forEach(scene => {
      const box = scene.element.getBoundingClientRect();
      if (box.bottom < -200 || box.top > window.innerHeight + 200) return;
      const travel = scene.anchor === 'top'
        ? -box.top
        : window.innerHeight / 2 - (box.top + box.height / 2);
      scene.layers.forEach(layer => {
        const x = -easedPointer * layer.sway;
        const y = travel * layer.depth;
        layer.element.style.transform = 'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0)';
        if (layer.fade) layer.element.style.opacity = String(Math.max(0, 1 - travel / (box.height * .62)));
      });
    });
    if (Math.abs(pointer - easedPointer) > .002) queue();
  }

  function queue() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(draw);
  }

  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', queue);
  window.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || window.scrollY > window.innerHeight) return;
    pointer = event.clientX / window.innerWidth * 2 - 1;
    queue();
  }, { passive: true });
  reducedMotion.addEventListener('change', () => {
    scenes.forEach(scene => scene.layers.forEach(layer => layer.element.removeAttribute('style')));
    queue();
  });
  queue();
})();
