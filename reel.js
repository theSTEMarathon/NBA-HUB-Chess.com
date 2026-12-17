// The highlight reel: a full-screen, animated recap of someone's games.
//
// Every scene is a function of time, so pausing, skipping and replaying all
// work the same way. A scene has:
//   html(stats)      its markup; classes such as "up" and "slam" animate in with CSS
//   ball(t, stage)   where the basketball is at time t: { x, y, r, spin }
//   tick(t, scene)   anything else that moves, such as counters and charts
import { onAccount } from './firebase-auth.js';
import { pieceNames, playMove, readGames, sample, startPosition, summarize } from './reel-stats.js';

const $ = id => document.getElementById(id);
const DAY = 24 * 60 * 60 * 1000;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const colors = { night: '#06192b', court: '#11406a', chalk: '#f2efe6', ball: '#f5883d', maple: '#e3b77c', dim: '#a9bfd2' };

/* ---------- maths ---------- */

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const mix = (a, b, amount) => a + (b - a) * amount;
const span = (t, from, to) => clamp((t - from) / (to - from));
const easeOut = t => 1 - (1 - t) ** 3;
const easeInOut = t => (t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const overshoot = t => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

// Height of a dropped ball, from 1 down to 0, with bounces that die away.
function bounce(t) {
  if (t >= 1) return 0;
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return 1 - n * t * t;
  if (t < 2 / d) return 1 - (n * (t -= 1.5 / d) * t + .75);
  if (t < 2.5 / d) return 1 - (n * (t -= 2.25 / d) * t + .9375);
  return 1 - (n * (t -= 2.625 / d) * t + .984375);
}

// A steady dribble between 0 and 1. Beats are seconds per bounce.
const dribble = (t, beat) => Math.abs(Math.sin(Math.PI * t / beat)) ** .8;

function blend(from, to, amount) {
  const parse = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
  const end = parse(to);
  return 'rgb(' + parse(from).map((value, index) => Math.round(mix(value, end[index], amount))).join(',') + ')';
}

/* ---------- markup helpers ---------- */

const escape = text => String(text).replace(/[&<>"']/g, char => '&#' + char.charCodeAt(0) + ';');
const up = (text, delay, className = '') =>
  '<span class="line ' + className + '"><span class="up" style="--d:' + delay + 's">' + text + '</span></span>';
const count = (value, word) => value + ' ' + word + (value === 1 ? '' : 's');

/* ---------- scenes ---------- */

let playerName = '';

const intro = {
  id: 'intro',
  theme: 'night',
  html(stats) {
    const line = stats.sample
      ? 'Finish a game and this becomes yours. Until then, here is a sample.'
      : count(stats.games, 'game') + ', ' + count(stats.wins, 'win') + ', one reel.';
    return `
      <img class="intro-floor" src="versus-floor.webp" alt="">
      <div class="intro-copy">
        <h2>${up(stats.sample ? 'A sample' : playerName ? escape(playerName) + '’s' : 'Your', .1)}${up('highlight reel', .22)}</h2>
        <p class="rise" style="--d:.6s">${line}</p>
      </div>
      <div class="intro-controls rise" style="--d:.8s">
        <div class="periods" role="group" aria-label="Which games to include" ${stats.sample ? 'hidden' : ''}>
          ${[['all', 'All time'], ['30', 'Last 30 days'], ['7', 'Last 7 days']].map(([value, label]) =>
            `<button type="button" data-period="${value}" aria-pressed="${value === period}">${label}</button>`).join('')}
        </div>
        <button class="button button-primary button-large" type="button" data-play>${stats.sample ? 'Play the sample' : 'Play my reel'}</button>
      </div>`;
  },
  ball(t, { w, h, unit }) {
    const r = unit * (w > h ? .1 : .13);
    const floor = h * .8 - r;
    const y = t < 1.5 ? floor - bounce(t / 1.5) * (h * .8) : floor - dribble(t - 1.5, .8) * h * .05;
    return { x: w / 2, y, r, spin: t * .5 };
  }
};

const played = {
  id: 'games',
  theme: 'maple',
  seconds: 6,
  say: stats => 'You finished ' + count(stats.games, 'game') + '.',
  html: stats => `
    <div class="planks" aria-hidden="true"></div>
    <div class="copy left">
      <p class="lead">${up('You finished', .5)}</p>
      <strong class="giant" data-count="${stats.games}">0</strong>
      <p class="lead">${up(stats.games === 1 ? 'game' : 'games', 1.3)}</p>
      ${stats.moves ? `<p class="body rise" style="--d:2.4s">That took ${count(stats.moves, 'move')} and ${count(stats.captures, 'captured piece')}.</p>` : ''}
    </div>`,
  tick(t, { root }) {
    const number = root.querySelector('[data-count]');
    number.textContent = Math.round(Number(number.dataset.count) * easeOut(span(t, .7, 2.4)));
  },
  ball(t, { w, h, unit }) {
    const r = unit * .12;
    const along = easeOut(span(t, .2, 3.4));
    const height = t < 3.4 ? dribble(t, .62) * (1 - along * .55) : dribble(t - 3.1, .62) * .3;
    return { x: mix(-r, w - r * 1.9, along), y: h * .9 - r - height * h * .46, r, spin: along * 2.2 + t * .15 };
  }
};

const record = {
  id: 'record',
  theme: 'court',
  seconds: 6.5,
  say: stats => stats.wins + ' wins, ' + stats.draws + ' draws and ' + stats.losses + ' losses.',
  html: stats => `
    ${courtLines}
    <div class="copy top">
      <h2>${up(stats.wins ? 'You won ' + stats.wins : 'No wins yet.', .4)}${up(stats.wins ? 'of ' + count(stats.games, 'game') + '.' : 'The next reel could change that.', .55, stats.wins ? '' : 'small')}</h2>
      ${stats.bestRun > 1 ? `<p class="body rise" style="--d:2.6s">Best run: ${stats.bestRun} wins in a row.</p>` : ''}
    </div>
    <div class="bars">
      ${[['wins', 'Wins'], ['draws', 'Draws'], ['losses', 'Losses']].map(([key, label]) => `
        <div class="bar" data-key="${key}"><b>0</b><i></i><span>${label}</span></div>`).join('')}
    </div>`,
  tick(t, { root, stats, stage }) {
    const most = Math.max(1, stats.wins, stats.draws, stats.losses);
    const tallest = stage.h * .36;
    ['wins', 'draws', 'losses'].forEach((key, index) => {
      const grown = span(t, .7 + index * .18, 1.9 + index * .18);
      const bar = root.querySelector('[data-key="' + key + '"]');
      bar.querySelector('i').style.height = Math.max(4, stats[key] / most * tallest * overshoot(grown)) + 'px';
      bar.querySelector('b').textContent = Math.round(stats[key] * easeOut(grown));
    });
  },
  ball(t, { w, h, unit }, { root, stats }) {
    const r = unit * .075;
    const key = ['wins', 'draws', 'losses'].reduce((best, name) => (stats[name] > stats[best] ? name : best), 'wins');
    const box = place(root, root.querySelector('[data-key="' + key + '"] b'));
    const rest = box.y - r * .98;
    return { x: box.x + box.w / 2, y: rest - bounce(span(t, 1.5, 3.1)) * (rest + r * 2), r, spin: t * .35 };
  }
};

const rating = {
  id: 'rating',
  theme: 'night',
  seconds: 6.5,
  show: stats => stats.ratings.length > 2,
  say: stats => 'Your rating went from ' + stats.ratings[0] + ' to ' + stats.ratings.at(-1) + '.',
  html(stats) {
    const change = stats.ratings.at(-1) - stats.ratings[0];
    return `
      <canvas class="fill"></canvas>
      <div class="copy top">
        <h2>${up(change > 0 ? 'Your rating climbed' : change < 0 ? 'Your rating slipped' : 'Your rating held', .4)}${up(change ? count(Math.abs(change), 'point') + '.' : 'steady.', .55)}</h2>
        <p class="body rise" style="--d:3.4s">You peaked at ${Math.max(...stats.ratings)}.</p>
      </div>`;
  },
  chart({ w, h, unit }, ratings) {
    const left = w * .12;
    const right = w * .86;
    const top = h * .48;
    const bottom = h * .82;
    const low = Math.min(...ratings);
    const range = Math.max(40, Math.max(...ratings) - low);
    return {
      bottom: h * .9,
      points: ratings.map((value, index) => ({
        x: mix(left, right, index / (ratings.length - 1)),
        y: mix(bottom, top, (value - low) / range),
        value
      })),
      size: clamp(unit * .035, 16, 30)
    };
  },
  head(t, points) {
    const at = easeInOut(span(t, .9, 3.5)) * (points.length - 1);
    const index = Math.min(points.length - 2, Math.floor(at));
    return { index, x: mix(points[index].x, points[index + 1].x, at - index), y: mix(points[index].y, points[index + 1].y, at - index) };
  },
  tick(t, { root, stats, stage }) {
    const draw = paint(root.querySelector('canvas'), stage);
    const { points, bottom, size } = this.chart(stage, stats.ratings);
    const head = this.head(t, points);
    const trace = () => {
      draw.beginPath();
      draw.moveTo(points[0].x, points[0].y);
      points.slice(1, head.index + 1).forEach(point => draw.lineTo(point.x, point.y));
      draw.lineTo(head.x, head.y);
    };
    trace();
    draw.lineTo(head.x, bottom);
    draw.lineTo(points[0].x, bottom);
    const glow = draw.createLinearGradient(0, stage.h * .45, 0, bottom);
    glow.addColorStop(0, 'rgba(245,136,61,.42)');
    glow.addColorStop(1, 'rgba(245,136,61,0)');
    draw.fillStyle = glow;
    draw.fill();
    trace();
    draw.strokeStyle = colors.ball;
    draw.lineWidth = size * .28;
    draw.lineJoin = draw.lineCap = 'round';
    draw.stroke();

    draw.font = '800 ' + size * 1.5 + 'px "Big Shoulders"';
    draw.textAlign = 'center';
    const label = (point, alpha, below) => {
      draw.globalAlpha = alpha;
      draw.fillStyle = colors.chalk;
      draw.fillText(point.value, point.x, point.y + (below ? size * 2.3 : -size * 2.4));
      draw.globalAlpha = 1;
    };
    label(points[0], span(t, .9, 1.3), true);
    label(points.at(-1), span(t, 3.4, 3.8), points.at(-1).value < stats.ratings.at(-2));
  },
  ball(t, stage, { stats }) {
    const { points } = this.chart(stage, stats.ratings);
    const head = this.head(t, points);
    return { x: head.x, y: head.y, r: stage.unit * .04, spin: t * .9 };
  }
};

// Where the top of each piece is in its picture, as a share of the height.
const crownOf = { p: .419, b: .236, r: .466, q: .179, k: .05, n: .318 };

const mvp = {
  id: 'mvp',
  theme: 'ball',
  seconds: 6,
  show: stats => Boolean(stats.mvp),
  say: stats => 'Your most valuable piece was the ' + pieceNames[stats.mvp.type] + '.',
  html(stats) {
    const name = pieceNames[stats.mvp.type];
    return `
      <div class="ribbon" aria-hidden="true"><span>${(name + ' ').repeat(8)}</span></div>
      <div class="ribbon reverse" aria-hidden="true"><span>${(name + ' ').repeat(8)}</span></div>
      <img class="mvp-piece" src="piece-${stats.mvp.type}.webp" alt="">
      <div class="copy corner">
        <h2>${up('Your MVP is', .9, 'small')}${up('the ' + name + '.', 1.05)}</h2>
        <p class="body rise" style="--d:1.8s">It made ${stats.mvp.count} of your ${count(stats.moves, 'move')}.</p>
      </div>`;
  },
  ball(t, { h, unit }, { root, stats }) {
    const box = place(root, root.querySelector('.mvp-piece'), true);
    const r = unit * .07;
    const rest = box.y + box.h * crownOf[stats.mvp.type] - r * .96;
    const lean = stats.mvp.type === 'n' ? box.w * .02 : 0;
    return { x: box.x + box.w / 2 + lean, y: rest - bounce(span(t, 1.1, 2.7)) * h * .5 - (t > 2.7 ? dribble(t - 2.7, .7) * r * .5 : 0), r, spin: t * .6 };
  }
};

const squares = {
  id: 'squares',
  theme: 'deep',
  seconds: 6.5,
  show: stats => Boolean(stats.square),
  say: stats => 'Your favourite square was ' + stats.square.name + '.',
  html: stats => `
    <canvas class="fill"></canvas>
    <div class="copy top">
      <h2>${up('You own ' + stats.square.name + '.', .4)}</h2>
      <p class="body rise" style="--d:1s">You landed there ${stats.square.count === 1 ? 'once' : stats.square.count + ' times'}, more than anywhere else. Taller squares are ones you use more.</p>
    </div>`,
  view({ w, h }) {
    const tile = Math.min(w / 8.8, h / 8.2);
    return { tile, slope: tile * .56, x: w / 2, y: h * (w > h ? .43 : .48), tall: h * .17 };
  },
  point(view, x, y, z) {
    return { x: view.x + (x - y) * view.tile / 2, y: view.y + (x + y) * view.slope / 2 - z };
  },
  rise(t, x, y) {
    const delay = .5 + Math.hypot(x - 3.5, y - 3.5) * .09;
    return overshoot(span(t, delay, delay + 1));
  },
  tick(t, { root, stats, stage }) {
    const draw = paint(root.querySelector('canvas'), stage);
    const view = this.view(stage);
    const face = (corners, color) => {
      draw.beginPath();
      corners.forEach((corner, index) => (index ? draw.lineTo(corner.x, corner.y) : draw.moveTo(corner.x, corner.y)));
      draw.closePath();
      draw.fillStyle = color;
      draw.fill();
    };
    // Back to front, so nearer columns cover the ones behind.
    for (let sum = 0; sum <= 14; sum += 1) {
      for (let x = Math.max(0, sum - 7); x <= Math.min(7, sum); x += 1) {
        const y = sum - x;
        const share = (stats.squares['abcdefgh'[x] + (8 - y)] || 0) / stats.square.count;
        const z = view.tile * .16 + share * view.tall * this.rise(t, x, y);
        const at = (dx, dy, dz) => this.point(view, x + dx, y + dy, dz);
        const color = share ? blend('#fbe0bd', colors.ball, share) : (x + y) % 2 ? '#3f709b' : '#6d97ba';
        face([at(0, 1, z), at(1, 1, z), at(1, 1, 0), at(0, 1, 0)], share ? blend('#cf9a66', '#b8551a', share) : '#274b6b');
        face([at(1, 0, z), at(1, 1, z), at(1, 1, 0), at(1, 0, 0)], share ? blend('#9c6c41', '#7d370d', share) : '#1b3852');
        face([at(0, 0, z), at(1, 0, z), at(1, 1, z), at(0, 1, z)], color);
      }
    }
  },
  ball(t, stage, { stats }) {
    const view = this.view(stage);
    const x = 'abcdefgh'.indexOf(stats.square.name[0]);
    const y = 8 - Number(stats.square.name[1]);
    const r = view.tile * .34;
    const rest = this.point(view, x + .5, y + .5, view.tile * .16 + view.tall * this.rise(t, x, y)).y - r * .8;
    return { x: this.point(view, x + .5, y + .5, 0).x, y: rest - bounce(span(t, 1.3, 2.9)) * stage.h * .5, r, spin: t * .5 };
  }
};

const opening = {
  id: 'opening',
  theme: 'chalk',
  seconds: 6,
  show: stats => Boolean(stats.opening),
  say: stats => 'Your favourite first move was ' + stats.opening.label + '.',
  html(stats) {
    const { label, count: times, of, side, name } = stats.opening;
    const word = [...(name || 'Tip-off')].map(letter => `<i>${letter === ' ' ? '&nbsp;' : escape(letter)}</i>`).join('');
    return `
      <div class="copy left">
        <p class="lead">${up('You like to open with', .4)}</p>
        <strong class="giant slam" style="--d:.9s">${label}</strong>
        <p class="body rise" style="--d:1.6s">You played it in ${times} of ${count(of, 'game')} as ${side === 'w' ? 'White' : 'Black'}.</p>
      </div>
      <p class="hop" aria-label="${escape(name || 'Tip-off')}"><span aria-hidden="true">${word}</span></p>`;
  },
  // The letters jump over the ball as it rolls underneath them.
  tick(t, { root, stage }) {
    const ball = this.ball(t, stage);
    root.querySelectorAll('.hop i').forEach(letter => {
      letter.middle ??= place(root, letter).x + place(root, letter).w / 2;
      const near = clamp(1 - Math.abs(letter.middle - ball.x) / (ball.r * 2.1));
      letter.style.transform = 'translateY(' + -Math.sin(near * Math.PI / 2) * ball.r * 2.05 + 'px) rotate(' + near * -7 + 'deg)';
    });
  },
  ball(t, { w, h, unit }) {
    const r = unit * .07;
    const x = mix(-r * 2, w + r * 2, span(t, 1.8, 5.2));
    return { x, y: h * .93 - r, r, spin: x / (2 * Math.PI * r) };
  }
};

const replay = {
  id: 'replay',
  theme: 'night',
  seconds: 8.5,
  show: stats => Boolean(stats.replay),
  say: stats => (stats.replay.mate ? 'Your best checkmate, in ' : 'Your longest battle, ') + stats.replay.length + ' moves against ' + stats.replay.opponent + '.',
  START: 1.6,
  STEP: .42,
  html(stats) {
    const game = stats.replay;
    const light = [...Array(64)].map((_, index) => `<i class="${(index + Math.floor(index / 8)) % 2 ? 'dark' : 'light'}"></i>`).join('');
    return `
      <div class="copy side">
        <h2>${up(game.mate ? 'Your best' : 'Your longest', .4)}${up(game.mate ? 'checkmate.' : 'battle.', .55)}</h2>
        <p class="body rise" style="--d:1s">${count(game.length, 'move')} against ${escape(game.opponent)}.</p>
      </div>
      <div class="replay-board rise" style="--d:.5s"><div class="replay-squares">${light}</div><div class="replay-pieces"></div></div>
      ${game.mate ? '<strong class="stamp">Checkmate</strong>' : ''}`;
  },
  setup(scene) {
    const { moves, side } = scene.stats.replay;
    const board = startPosition();
    const shown = moves.slice(-10);
    moves.slice(0, -10).forEach(move => playMove(board, move));
    const layer = scene.root.querySelector('.replay-pieces');
    const spot = square => {
      const x = 'abcdefgh'.indexOf(square[0]);
      const y = 8 - Number(square[1]);
      return side === 'b' ? { x: 7 - x, y: 7 - y } : { x, y };
    };
    const actors = {};
    Object.entries(board).forEach(([square, piece]) => {
      const actor = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      actor.setAttribute('viewBox', '0 0 40 40');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', '#' + piece);
      actor.append(use);
      layer.append(actor);
      actors[square] = { actor, use, steps: [{ t: -1, ...spot(square) }], gone: Infinity };
    });
    const everyone = Object.values(actors);
    shown.forEach((move, index) => {
      const t = this.START + index * this.STEP;
      const done = playMove(board, move);
      const taken = actors[done.to] || (done.captured ? actors[done.to[0] + done.from[1]] : null);
      if (taken) taken.gone = t + .2;
      [[done.from, done.to], ...(done.rook ? [[done.rook.from, done.rook.to]] : [])].forEach(([from, to]) => {
        const moving = actors[from];
        delete actors[from];
        moving.steps.push({ t, ...spot(to) });
        actors[to] = moving;
      });
      if (move[4]) actors[done.to].promote = { t: t + .2, piece: board[done.to] };
    });
    scene.everyone = everyone;
    scene.end = this.START + (shown.length - 1) * this.STEP + .25;
    const lost = Object.entries(board).find(([, piece]) => piece === (side === 'w' ? 'bk' : 'wk'));
    scene.king = spot(lost[0]);
  },
  tick(t, scene) {
    scene.everyone.forEach(item => {
      let place = item.steps[0];
      item.steps.slice(1).forEach(step => {
        const amount = easeInOut(span(t, step.t, step.t + .25));
        place = { x: mix(place.x, step.x, amount), y: mix(place.y, step.y, amount) };
      });
      item.actor.style.transform = 'translate(' + place.x * 100 + '%,' + place.y * 100 + '%)';
      item.actor.style.opacity = t >= item.gone ? 0 : 1;
      if (item.promote && t >= item.promote.t) item.use.setAttribute('href', '#' + item.promote.piece);
    });
    const stamp = scene.root.querySelector('.stamp');
    if (!stamp) return;
    const hit = span(t, scene.end + .45, scene.end + .7);
    stamp.style.opacity = hit;
    stamp.style.transform = 'translate(-50%,-50%) rotate(-7deg) scale(' + mix(2.6, 1, easeOut(hit)) + ')';
    const shake = t > scene.end + .4 ? Math.exp(-(t - scene.end - .4) * 7) : 0;
    scene.root.style.translate = Math.sin(t * 90) * shake * 14 + 'px ' + Math.cos(t * 77) * shake * 10 + 'px';
  },
  // Waits in the corner, slams the beaten king, then bounces away.
  ball(t, { w, h, unit }, scene) {
    const r = unit * .06;
    const home = { x: w - r * 1.8, y: h - r * 1.8 };
    if (!scene.stats.replay.mate) return { ...home, r, spin: t * .4 };
    const box = place(scene.root, scene.root.querySelector('.replay-board'), true);
    const king = { x: box.x + (scene.king.x + .5) * box.w / 8, y: box.y + (scene.king.y + .5) * box.h / 8 };
    const go = span(t, scene.end - .25, scene.end + .4);
    const back = span(t, scene.end + .4, scene.end + 1.5);
    const along = back > 0 ? 1 - easeOut(back) : go;
    const lift = (back > 0 ? Math.sin(back * Math.PI) * .25 : Math.sin(go * Math.PI) * .5) * h;
    return { x: mix(home.x, king.x, along), y: mix(home.y, king.y, along) - lift, r: r * (1 + Math.sin(go * Math.PI) * .6), spin: t * .4 + go * 2 };
  }
};

const style = {
  id: 'style',
  theme: 'maple',
  seconds: 6,
  show: stats => Boolean(stats.style),
  say: stats => 'Your playing style: ' + stats.style.name + '. ' + stats.style.why,
  html: stats => `
    <div class="tape tape-one" aria-hidden="true"><span>${(stats.style.name + ' ').repeat(10)}</span></div>
    <div class="tape tape-two" aria-hidden="true"><span>${(stats.style.name + ' ').repeat(10)}</span></div>
    <div class="copy center">
      <p class="lead">${up('You play like', .5)}</p>
      <strong class="title slam" style="--d:1.1s">${stats.style.name}</strong>
      <p class="body rise" style="--d:1.9s">${stats.style.why}</p>
    </div>`,
  ball(t, { w, h, unit }) {
    const r = unit * .1;
    const rest = h * .2;
    return { x: w / 2, y: rest - bounce(span(t, .2, 1.6)) * (rest + r * 2) + Math.sin(t * 2) * r * .08, r, spin: t * 1.4 };
  }
};

const finale = {
  id: 'finale',
  theme: 'night',
  say: () => 'That is your reel. You can save it as a picture.',
  html: stats => `
    ${courtLines}
    <div class="card-wrap"><canvas class="card" width="1080" height="1920" role="img" aria-label="Summary card"></canvas></div>
    <div class="copy finale-copy">
      <h2>${up('That’s your', .2)}${up(stats.sample ? 'sample.' : 'reel.', .32)}</h2>
      <p class="body rise" style="--d:.6s">${stats.sample ? 'Play a game to start filling your own.' : 'It updates after every game, so come back any time.'}</p>
      <div class="button-row rise" style="--d:.8s">
        <button class="button button-primary button-large" type="button" data-share>${canShare() ? 'Share picture' : 'Save picture'}</button>
        <button class="button button-large" type="button" data-again>Watch again</button>
      </div>
      <p class="body" data-share-note role="status"></p>
    </div>`,
  setup(scene) {
    drawCard(scene.root.querySelector('.card'), scene.stats);
  },
  tick(t, { root }) {
    const turn = reducedMotion.matches ? 0 : 1;
    root.querySelector('.card').style.transform =
      'rotateY(' + (mix(-70, 0, easeOut(span(t, .1, 1.3))) + Math.sin(t * .9) * 9) * turn + 'deg) rotateX(' + Math.cos(t * .7) * 4 * turn + 'deg)';
  },
  ball(t, { w, h, unit }, { root }) {
    const box = place(root, root.querySelector('.card-wrap'));
    const r = unit * .085;
    const rest = Math.min(h - r * 1.2, box.y + box.h - r * .5);
    return { x: Math.min(w - r * 1.1, box.x + box.w), y: rest - bounce(span(t, .5, 2)) * h * .8, r, spin: t * .5 };
  }
};

const scenes = [intro, played, record, rating, mvp, squares, opening, replay, style, finale];

const courtLines = `
  <svg class="court" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path pathLength="1" d="M800 0V900"/><circle pathLength="1" cx="800" cy="450" r="170"/>
    <path pathLength="1" d="M0 250H330V650H0"/><path pathLength="1" d="M330 330A120 120 0 0 1 330 570"/><path pathLength="1" d="M0 60H120A420 420 0 0 1 120 840H0"/>
    <path pathLength="1" d="M1600 250H1270V650H1600"/><path pathLength="1" d="M1270 330A120 120 0 0 0 1270 570"/><path pathLength="1" d="M1600 60H1480A420 420 0 0 0 1480 840H1600"/>
  </svg>`;

/* ---------- drawing helpers ---------- */

// Position inside the scene. "still" ignores movement from CSS animations.
function place(root, element, still = false) {
  if (still) {
    let x = 0;
    let y = 0;
    for (let node = element; node && node !== root; node = node.offsetParent) {
      x += node.offsetLeft;
      y += node.offsetTop;
    }
    return { x, y, w: element.offsetWidth, h: element.offsetHeight };
  }
  const box = element.getBoundingClientRect();
  const frame = $('reel').getBoundingClientRect();
  return { x: box.left - frame.left, y: box.top - frame.top, w: box.width, h: box.height };
}

function paint(canvas, { w, h }) {
  const density = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * density) || canvas.height !== Math.round(h * density)) {
    canvas.width = Math.round(w * density);
    canvas.height = Math.round(h * density);
  }
  const draw = canvas.getContext('2d');
  draw.setTransform(density, 0, 0, density, 0, 0);
  draw.clearRect(0, 0, w, h);
  return draw;
}

const loadImage = src => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('Could not load ' + src));
  image.src = src;
});

async function drawCard(canvas, stats) {
  const draw = canvas.getContext('2d');
  const piece = stats.mvp ? stats.mvp.type : 'p';
  try {
    const [pieceImage, ballImage] = await Promise.all([
      loadImage('piece-' + piece + '.webp'),
      loadImage('ball-spin.webp'),
      document.fonts.load('800 100px "Big Shoulders"'),
      document.fonts.load('600 40px "Figtree"')
    ]);
    const sky = draw.createLinearGradient(0, 0, 0, 1920);
    sky.addColorStop(0, '#f5883d');
    sky.addColorStop(1, '#d9601a');
    draw.fillStyle = sky;
    draw.fillRect(0, 0, 1080, 1920);
    draw.strokeStyle = 'rgba(255,255,255,.28)';
    draw.lineWidth = 8;
    draw.beginPath();
    draw.arc(540, 600, 380, 0, Math.PI * 2);
    draw.moveTo(0, 600);
    draw.lineTo(1080, 600);
    draw.stroke();

    // Letters fit the width whatever the name is.
    const fit = (text, x, y, size, width, color) => {
      draw.fillStyle = color;
      draw.font = '800 ' + size + 'px "Big Shoulders"';
      const wide = draw.measureText(text).width;
      if (wide > width) draw.font = '800 ' + Math.floor(size * width / wide) + 'px "Big Shoulders"';
      draw.fillText(text, x, y);
    };
    draw.textAlign = 'center';
    fit(stats.sample ? 'Sample highlight reel' : (playerName ? playerName + '’s' : 'My') + ' highlight reel', 540, 150, 118, 960, colors.night);

    const height = 980;
    const width = height * 560 / 900;
    const topOfPiece = 130 + height * crownOf[piece];
    const size = 190;
    draw.drawImage(pieceImage, 540 - width / 2, 190, width, height);
    draw.drawImage(ballImage, 0, 0, 256, 256, 540 - size / 2, topOfPiece + 60 - size * .97, size, size);

    draw.fillStyle = colors.night;
    draw.fillRect(0, 1130, 1080, 790);
    const facts = [
      [String(stats.games), stats.games === 1 ? 'game' : 'games'],
      [String(stats.wins), stats.wins === 1 ? 'win' : 'wins'],
      stats.ratings.length > 1 ? [String(stats.ratings.at(-1)), 'estimated rating'] : [String(stats.bestRun), 'best winning run'],
      stats.mvp ? [pieceNames[stats.mvp.type].replace(/^./, letter => letter.toUpperCase()), 'most used piece'] : null,
      stats.square ? [stats.square.name, 'favourite square'] : null,
      stats.opening ? [stats.opening.label, 'first move'] : null
    ].filter(Boolean);
    draw.textAlign = 'left';
    facts.forEach(([value, label], index) => {
      const x = 80 + (index % 3) * 320;
      const y = 1300 + Math.floor(index / 3) * 220;
      fit(value, x, y, 130, 290, colors.chalk);
      draw.font = '500 34px "Figtree"';
      draw.fillStyle = colors.dim;
      draw.fillText(label, x, y + 50);
    });
    if (stats.style) fit(stats.style.name, 80, 1760, 120, 920, colors.ball);
    draw.font = '600 34px "Figtree"';
    draw.fillStyle = colors.dim;
    draw.fillText('NBA HUB Chess Academy', 80, 1850);
  } catch (error) {
    console.error('Could not draw the summary card:', error);
  }
}

/* ---------- the ball ---------- */

const ballElement = $('reelBall');
const FRAMES = 48;

function setFrame(element, spin) {
  const frame = ((Math.floor(spin * FRAMES) % FRAMES) + FRAMES) % FRAMES;
  element.style.backgroundPosition = (frame % 8) / 7 * 100 + '% ' + Math.floor(frame / 8) / 5 * 100 + '%';
}

function moveBall({ x, y, r, spin }) {
  ballElement.style.transform = 'translate3d(' + (x - r) + 'px,' + (y - r) + 'px,0) scale(' + r / 100 + ')';
  setFrame(ballElement, spin);
}

/* ---------- playing ---------- */

const dialog = $('reel');
const ENTER = .75; // seconds for one scene to wipe over the last
let period = 'all';
let stats = null;
let line = [];
let index = 0;
let scene = null;   // { definition, root, stats, stage, ... }
let leaving = null;
let clock = 0;
let lastFrame = 0;
let paused = false;
let pose = null;    // where the ball is now
let origin = null;  // where it was when this scene began
let frameRequest = 0;

const size = () => {
  const w = dialog.clientWidth;
  const h = dialog.clientHeight;
  return { w, h, unit: Math.min(w, h * 1.1, 1100) };
};

function loadStats() {
  const games = readGames();
  if (!games.length) {
    stats = { ...sample(), sample: true };
  } else {
    const since = period === 'all' ? 0 : Date.now() - Number(period) * DAY;
    stats = summarize(games, { since, ratings: window.chessTable.ratingHistory() });
  }
  stats.name = playerName;
  line = stats.games
    ? scenes.filter(item => !item.show || item.show(stats))
    : [intro];
}

function show(next) {
  index = next;
  if (leaving) leaving.root.remove();
  leaving = scene;
  const definition = line[index];
  const root = document.createElement('section');
  root.className = 'scene theme-' + definition.theme + ' scene-' + definition.id;
  root.innerHTML = definition.html(stats);
  $('reelStage').append(root);
  scene = { definition, root, stats, stage: size() };
  if (definition.setup) definition.setup(scene);
  if (definition === intro && !stats.games) {
    root.querySelector('p').textContent = 'No finished games in this period. Try a longer one.';
    root.querySelector('[data-play]').disabled = true;
  }
  clock = 0;
  origin = pose;
  setPaused(false);

  $('reelBars').replaceChildren(...line.slice(1).map((item, position) => {
    const bar = document.createElement('i');
    bar.style.setProperty('--fill', position < index - 1 ? 1 : 0);
    return bar;
  }));
  $('reelBars').hidden = index === 0;
  $('reelPause').hidden = !definition.seconds || reducedMotion.matches;
  // The last scene has buttons of its own, so nothing may lie over them.
  $('reelBack').hidden = index === 0 || definition === finale;
  $('reelNext').hidden = index === 0 || index === line.length - 1;
  $('reelSay').textContent = definition.say ? definition.say(stats) : '';
  if (leaving) leaving.root.inert = true;
  // Keep the keyboard working after the pressed button has gone.
  if (!dialog.contains(document.activeElement) || (leaving && leaving.root.contains(document.activeElement))) dialog.focus();
  draw();
}

function draw() {
  const { definition, root } = scene;
  // With reduced motion every scene is shown as it ends up.
  const t = reducedMotion.matches ? 100 : clock;
  scene.stage = size();
  if (definition.tick) definition.tick(t, scene);
  const target = definition.ball(t, scene.stage, scene);
  const enter = reducedMotion.matches || !origin ? 1 : easeInOut(span(clock, 0, ENTER));
  pose = enter < 1
    ? {
      x: mix(origin.x, target.x, enter),
      y: mix(origin.y, target.y, enter) - Math.sin(enter * Math.PI) * scene.stage.h * .06,
      r: mix(origin.r, target.r, enter),
      spin: target.spin + (1 - enter) * .8
    }
    : target;
  moveBall(pose);

  // The new scene opens out from wherever the ball was.
  if (enter < 1) {
    const reach = Math.hypot(scene.stage.w, scene.stage.h) * easeInOut(span(clock, 0, ENTER));
    root.style.clipPath = 'circle(' + reach + 'px at ' + origin.x + 'px ' + origin.y + 'px)';
  } else {
    root.style.clipPath = '';
    if (leaving) {
      leaving.root.remove();
      leaving = null;
    }
  }
  const bar = $('reelBars').children[index - 1];
  if (bar) bar.style.setProperty('--fill', definition.seconds && !reducedMotion.matches ? clamp(clock / definition.seconds) : 1);
}

function loop(now) {
  frameRequest = requestAnimationFrame(loop);
  // A long gap means the tab was hidden, so carry on from where it stopped.
  const passed = Math.min(.1, (now - lastFrame) / 1000);
  lastFrame = now;
  if (paused || reducedMotion.matches) return;
  clock += passed;
  if (scene.definition.seconds && clock >= scene.definition.seconds && index < line.length - 1) show(index + 1);
  else draw();
}

function setPaused(value) {
  paused = value;
  dialog.dataset.paused = String(value);
  $('reelPause').setAttribute('aria-label', value ? 'Play' : 'Pause');
}

function step(by) {
  const next = index + by;
  if (next >= 0 && next < line.length) show(next);
}

export function openReel() {
  ballElement.style.backgroundImage = 'url("ball-spin.webp")';
  ['p', 'n', 'b', 'r', 'q', 'k'].forEach(type => { new Image().src = 'piece-' + type + '.webp'; });
  loadStats();
  dialog.showModal();
  document.documentElement.style.overflow = 'hidden';
  scene = null;
  leaving = null;
  pose = null;
  $('reelStage').replaceChildren();
  show(0);
  lastFrame = performance.now();
  cancelAnimationFrame(frameRequest);
  frameRequest = requestAnimationFrame(loop);
}

dialog.addEventListener('close', () => {
  if (dialog.open) return; // already opened again
  cancelAnimationFrame(frameRequest);
  document.documentElement.style.overflow = '';
  $('reelStage').replaceChildren();
});

/* ---------- sharing ---------- */

function canShare() {
  return typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [new File([''], 'reel.png', { type: 'image/png' })] }) &&
    window.matchMedia('(pointer: coarse)').matches;
}

async function shareCard() {
  const note = scene.root.querySelector('[data-share-note]');
  const blob = await new Promise(resolve => scene.root.querySelector('.card').toBlob(resolve, 'image/png'));
  const file = new File([blob], 'chess-highlight-reel.png', { type: 'image/png' });
  if (canShare()) {
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      if (error.name !== 'AbortError') note.textContent = 'Could not share the picture. Take a screenshot instead.';
    }
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  note.textContent = 'Saved to your downloads.';
}

/* ---------- controls ---------- */

dialog.addEventListener('click', event => {
  const pressed = event.target.closest('button');
  if (!pressed) return;
  if (pressed.matches('[data-play]')) step(1);
  else if (pressed.matches('[data-again]')) show(1);
  else if (pressed.matches('[data-share]')) shareCard();
  else if (pressed.matches('[data-period]')) {
    period = pressed.dataset.period;
    loadStats();
    pose = null; // swap straight over, with no wipe
    show(0);
    dialog.querySelector('[data-period="' + period + '"]').focus();
  }
});
$('reelClose').addEventListener('click', () => dialog.close());
$('reelPause').addEventListener('click', () => setPaused(!paused));
$('reelBack').addEventListener('click', () => step(-1));
$('reelNext').addEventListener('click', () => step(1));
dialog.addEventListener('keydown', event => {
  if (event.key === 'ArrowRight' && index > 0) step(1);
  else if (event.key === 'ArrowLeft') step(-1);
  else if (event.key === ' ' && event.target.tagName !== 'BUTTON' && scene.definition.seconds) setPaused(!paused);
  else return;
  event.preventDefault();
});
window.addEventListener('resize', () => {
  if (!dialog.open) return;
  scene.root.querySelectorAll('.hop i').forEach(letter => { delete letter.middle; });
  draw();
});
document.querySelectorAll('[data-open-reel]').forEach(button => button.addEventListener('click', openReel));
onAccount(account => { playerName = account.name; });

/* ---------- banner on the page ---------- */

// The ball rolls across the banner as the page scrolls.
const banner = $('highlights');
const bannerBall = $('bannerBall');
function rollBanner() {
  const box = banner.getBoundingClientRect();
  if (box.bottom < 0 || box.top > window.innerHeight) return;
  if (!bannerBall.style.backgroundImage) bannerBall.style.backgroundImage = 'url("ball-spin.webp")';
  const progress = reducedMotion.matches ? .6 : clamp((window.innerHeight - box.top) / (window.innerHeight + box.height));
  const wide = bannerBall.offsetWidth;
  const x = mix(banner.clientWidth * .42, banner.clientWidth - wide * .62, progress);
  bannerBall.style.transform = 'translate3d(' + x + 'px,0,0)';
  setFrame(bannerBall, x / (Math.PI * wide));
}
window.addEventListener('scroll', () => requestAnimationFrame(rollBanner), { passive: true });
window.addEventListener('resize', rollBanner);
rollBanner();
