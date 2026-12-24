// Snow that piles up. Shows only on 25 December 2026 (Sri Lanka time).
(function () {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(new Date());
  if (today !== "2026-12-25") return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999";
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");

  // Things snow can land on. Add your own class names here.
  const TARGETS = "h1, h2, h3, button, input, select, textarea, img, nav, summary, .community-post-card, .store-card";
  const STEP = 4;               // width of one snow column, in pixels
  const piles = new WeakMap();  // each element keeps its own snow
  const floor = { el: null };
  let surfaces = [];
  let W, H;

  function pileFor(key, width, max) {
    const n = Math.ceil(width / STEP);
    let p = piles.get(key);
    if (!p || p.h.length !== n) {
      p = { h: new Array(n).fill(0), max };
      piles.set(key, p);
    }
    return p;
  }

  function measure() {
    surfaces = [];
    document.querySelectorAll(TARGETS).forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 20 || r.height < 10 || r.bottom < 0 || r.top > H) return;
      surfaces.push({ x: r.left, y: r.top, w: r.width, pile: pileFor(el, r.width, 14) });
    });
    surfaces.push({ x: 0, y: H, w: W, pile: pileFor(floor, W, 60) });
  }

  function resize() {
    W = canvas.width = innerWidth;
    H = canvas.height = innerHeight;
    measure();
  }
  addEventListener("resize", resize);
  addEventListener("scroll", measure, { passive: true });
  setInterval(measure, 500);
  resize();

  const newFlake = (y) => ({
    x: Math.random() * W,
    y,
    r: 1.5 + Math.random() * 2.5,
    speed: 0.6 + Math.random() * 1.2,
    sway: Math.random() * 6.28,
  });
  const flakes = Array.from({ length: 180 }, () => newFlake(-Math.random() * H));

  function land(f, oldY) {
    for (const s of surfaces) {
      if (f.x < s.x || f.x >= s.x + s.w) continue;
      const h = s.pile.h;
      const i = Math.min(h.length - 1, Math.floor((f.x - s.x) / STEP));
      const top = s.y - h[i];
      if (oldY <= top && f.y >= top) {
        for (let d = -2; d <= 2; d++) {
          const j = i + d;
          if (j >= 0 && j < h.length) h[j] = Math.min(s.pile.max, h[j] + (3 - Math.abs(d)) * 0.5);
        }
        return true;
      }
    }
    return false;
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#eef6ff";
    ctx.shadowColor = "#6fa8dc";
    ctx.shadowBlur = 3;

    for (const s of surfaces) {
      const h = s.pile.h;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      h.forEach((v, i) => ctx.lineTo(s.x + i * STEP + STEP / 2, s.y - v));
      ctx.lineTo(s.x + s.w, s.y);
      ctx.fill();
    }

    flakes.forEach((f, k) => {
      const oldY = f.y;
      f.sway += 0.02;
      f.x += Math.sin(f.sway) * 0.4;
      f.y += f.speed;
      if (land(f, oldY) || f.y > H) {
        flakes[k] = newFlake(-10);
        return;
      }
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, 6.28);
      ctx.fill();
    });

    requestAnimationFrame(draw);
  }
  draw();
})();
