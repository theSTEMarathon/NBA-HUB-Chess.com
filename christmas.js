// Christmas theme: shows only on 25 December 2026 (Sri Lanka time)
(function () {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(new Date());
  if (today !== "2026-12-25") return;

  const style = document.createElement("style");
  style.textContent = `
    body { border-top: 8px solid #c1121f; }
    h1, h2, h3 { text-shadow: 0 0 8px rgba(255, 215, 0, .6); }
    button { box-shadow: 0 0 0 2px #1b7f3b; }
    .xmas-banner {
      background: repeating-linear-gradient(45deg, #c1121f 0 24px, #146b32 24px 48px);
      color: #fff; text-align: center; padding: 12px;
      font-weight: bold; font-size: 1.1rem; text-shadow: 0 1px 3px #000;
    }
    .xmas-snow {
      position: fixed; top: -30px; z-index: 9999;
      pointer-events: none; color: #bfe3ff;
      animation: xmas-fall linear infinite;
    }
    @keyframes xmas-fall {
      to { transform: translateY(110vh) rotate(360deg); }
    }
    @media (prefers-reduced-motion: reduce) { .xmas-snow { display: none; } }
  `;
  document.head.appendChild(style);

  const banner = document.createElement("div");
  banner.className = "xmas-banner";
  banner.textContent = "🎄 Merry Christmas from NBA Hub! 🏀🎅";
  document.body.prepend(banner);

  for (let i = 0; i < 35; i++) {
    const flake = document.createElement("span");
    flake.className = "xmas-snow";
    flake.setAttribute("aria-hidden", "true");
    flake.textContent = i % 7 === 0 ? "🏀" : "❄";
    flake.style.left = Math.random() * 100 + "vw";
    flake.style.fontSize = 12 + Math.random() * 14 + "px";
    flake.style.animationDuration = 6 + Math.random() * 8 + "s";
    flake.style.animationDelay = -Math.random() * 14 + "s";
    document.body.appendChild(flake);
  }
})();
