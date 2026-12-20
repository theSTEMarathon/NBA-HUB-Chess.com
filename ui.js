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
    kind: element.dataset.parallax,
    layers: [...element.querySelectorAll('[data-depth], [data-zoom], [data-rise]')].map(layer => ({
      element: layer,
      depth: Number(layer.dataset.depth || 0),
      zoom: Number(layer.dataset.zoom || 0),
      slide: Number(layer.dataset.slide || 0),
      rise: Number(layer.dataset.rise || 0),
      sway: Number(layer.dataset.sway || 0),
      fade: Number(layer.dataset.fade || 0)
    }))
  }));

  // How each layer moves, set on the element in index.html:
  //   data-depth  share of the scroll it lags behind by; negative moves ahead
  //   data-zoom   how much it grows while the pinned hero plays; near things grow most
  //   data-slide  pixels it travels in from the side before its section is centred
  //   data-rise   pixels it moves down (or up, if negative) as its section passes
  //   data-sway   pixels it shifts as the mouse crosses the screen
  //   data-fade   how fast it fades while the pinned hero plays
  let pointer = 0;
  let easedPointer = 0;
  let queued = false;

  function draw() {
    queued = false;
    topbar.dataset.scrolled = String(window.scrollY > 24);
    if (reducedMotion.matches) return;

    const screen = window.innerHeight;
    const narrow = Math.min(1, window.innerWidth / 1100);
    easedPointer += (pointer - easedPointer) * .09;
    scenes.forEach(scene => {
      const box = scene.element.getBoundingClientRect();
      if (box.bottom < -200 || box.top > screen + 200) return;

      let travel;   // pixels scrolled past the point where the layers are at rest
      let progress; // 0 to 1 through the pinned hero, or -1 to 1 as a section passes
      if (scene.kind === 'track') {
        const pinned = box.height - scene.element.firstElementChild.offsetHeight;
        travel = Math.max(0, -box.top - pinned);
        progress = pinned > 0 ? Math.min(1, Math.max(0, -box.top / pinned)) : 0;
      } else {
        travel = screen / 2 - (box.top + box.height / 2);
        progress = Math.min(1, Math.max(-1, travel / screen));
      }

      scene.layers.forEach(layer => {
        // Pieces slide in until their section is centred, then keep drifting slowly.
        const slide = layer.slide * narrow * (progress < 0 ? -progress : -progress * .25);
        const x = slide - easedPointer * layer.sway;
        const y = travel * layer.depth + layer.rise * progress;
        const scale = 1 + layer.zoom * progress;
        layer.element.style.transform =
          'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0) scale(' + scale.toFixed(4) + ')';
        if (layer.fade) {
          const opacity = Math.max(0, 1 - progress * layer.fade);
          layer.element.style.opacity = String(opacity);
          layer.element.style.visibility = opacity ? '' : 'hidden';
        }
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
    if (event.pointerType !== 'mouse') return;
    pointer = event.clientX / window.innerWidth * 2 - 1;
    queue();
  }, { passive: true });
  reducedMotion.addEventListener('change', () => {
    scenes.forEach(scene => scene.layers.forEach(layer => layer.element.removeAttribute('style')));
    queue();
  });
  queue();
})();

// Board style: saved in this browser and shared with the highlight reel.
(() => {
  const styles = document.querySelectorAll('input[name="boardStyle"]');
  const current = document.documentElement.dataset.board || 'court';
  styles.forEach(input => {
    input.checked = input.value === current;
    input.addEventListener('change', () => {
      document.documentElement.dataset.board = input.value;
      try {
        localStorage.setItem('nbaChessBoard', input.value);
      } catch (error) {
        console.error('Could not save the board style:', error);
      }
    });
  });
})();
