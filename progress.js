'use strict';

// Day streak and the yearly "Wrapped" recap. Everything here is read from this
// browser's saved data: finished games (written by script.js) and a small
// per-day activity log for puzzles and lessons (written here).
(() => {
  const GAMES_KEY = 'nbaChessTrainingGames';
  const ACTIVITY_KEY = 'nbaChessActivity';
  const START_RATING = 600;
  const LEVELS = { 800: 'Beginner', 1050: 'Easy', 1300: 'Casual', 1600: 'Club', 2000: 'Strong', 2400: 'Maximum' };
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const DAY_MS = 86400000;

  /* ---------- pure logic (also used by the tests) ---------- */

  function dayKey(date) {
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  }

  function keyToDate(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d, 12); // noon, so daylight saving shifts never change the date
  }

  function shiftKey(key, days) {
    const date = keyToDate(key);
    date.setDate(date.getDate() + days);
    return dayKey(date);
  }

  function validGames(records) {
    return (Array.isArray(records) ? records : []).filter(record =>
      record && ['win', 'draw', 'loss'].includes(record.result) &&
      typeof record.completedAt === 'string' && !Number.isNaN(Date.parse(record.completedAt)));
  }

  function validDays(activity) {
    const days = activity && typeof activity.days === 'object' && activity.days ? activity.days : {};
    const clean = {};
    Object.keys(days).forEach(key => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !days[key]) return;
      clean[key] = { p: Number(days[key].p) || 0, l: Number(days[key].l) || 0 };
    });
    return clean;
  }

  // Every local day with a finished game, a solved puzzle or a finished lesson.
  function activeDays(records, activity) {
    const days = new Set();
    validGames(records).forEach(record => days.add(dayKey(new Date(record.completedAt))));
    const logged = validDays(activity);
    Object.keys(logged).forEach(key => {
      if (logged[key].p > 0 || logged[key].l > 0) days.add(key);
    });
    return days;
  }

  function longestRun(days) {
    const sorted = [...days].sort();
    let best = 0;
    let run = 0;
    let previous = null;
    sorted.forEach(key => {
      run = previous && shiftKey(previous, 1) === key ? run + 1 : 1;
      best = Math.max(best, run);
      previous = key;
    });
    return best;
  }

  // A streak survives today if you were active yesterday, so it only breaks
  // once a whole day has passed with nothing done.
  function computeStreak(records, activity, now = new Date()) {
    const days = activeDays(records, activity);
    const today = dayKey(now);
    const doneToday = days.has(today);
    let cursor = doneToday ? today : shiftKey(today, -1);
    let current = 0;
    while (days.has(cursor)) {
      current += 1;
      cursor = shiftKey(cursor, -1);
    }
    return { current, longest: longestRun(days), doneToday, totalDays: days.size, days };
  }

  function levelName(rating) {
    if (LEVELS[rating]) return LEVELS[rating];
    const known = Object.keys(LEVELS).map(Number);
    const nearest = known.reduce((a, b) => (Math.abs(b - rating) < Math.abs(a - rating) ? b : a));
    return LEVELS[nearest];
  }

  function topEntry(counts) {
    let bestKey = null;
    Object.keys(counts).forEach(key => {
      if (bestKey === null || counts[key] > counts[bestKey]) bestKey = key;
    });
    return bestKey === null ? null : { key: bestKey, count: counts[bestKey] };
  }

  function computeWrapped(records, activity, year) {
    const all = validGames(records).slice().sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt));
    const logged = validDays(activity);

    // Replay every rated game in order so the rating journey matches the Progress panel.
    let rating = START_RATING;
    let startRating = START_RATING;
    let startSet = false;
    let peakRating = null;
    let endRating = START_RATING;
    let bestGain = null;
    const inYear = [];
    all.forEach(record => {
      const when = new Date(record.completedAt);
      const mine = when.getFullYear() === year;
      if (mine && !startSet) { startRating = rating; startSet = true; }
      if (record.rated) {
        const opponent = Number(record.opponentRating) || 800;
        const expected = 1 / (1 + Math.pow(10, (opponent - rating) / 400));
        const score = record.result === 'win' ? 1 : record.result === 'draw' ? 0.5 : 0;
        const before = rating;
        rating = Math.max(100, Math.round(rating + 32 * (score - expected)));
        if (mine) {
          if (peakRating === null || rating > peakRating) peakRating = rating;
          const gain = rating - before;
          if (!bestGain || gain > bestGain.gain) bestGain = { gain, level: levelName(opponent) };
        }
      }
      if (mine) { inYear.push(record); endRating = rating; }
    });

    const wins = inYear.filter(r => r.result === 'win').length;
    const draws = inYear.filter(r => r.result === 'draw').length;
    const losses = inYear.filter(r => r.result === 'loss').length;
    const rated = inYear.filter(r => r.rated).length;

    const levelCounts = {};
    const monthCounts = {};
    const weekdayCounts = {};
    let toughestWin = null;
    inYear.forEach(record => {
      const opponent = Number(record.opponentRating) || 800;
      const when = new Date(record.completedAt);
      levelCounts[opponent] = (levelCounts[opponent] || 0) + 1;
      monthCounts[when.getMonth()] = (monthCounts[when.getMonth()] || 0) + 1;
      weekdayCounts[when.getDay()] = (weekdayCounts[when.getDay()] || 0) + 1;
      if (record.result === 'win' && (toughestWin === null || opponent > toughestWin)) toughestWin = opponent;
    });
    const favoriteLevel = topEntry(levelCounts);
    const busiestMonth = topEntry(monthCounts);
    const busiestWeekday = topEntry(weekdayCounts);

    let puzzles = 0;
    let lessons = 0;
    const yearDays = new Set();
    inYear.forEach(record => yearDays.add(dayKey(new Date(record.completedAt))));
    Object.keys(logged).forEach(key => {
      if (Number(key.slice(0, 4)) !== year) return;
      puzzles += logged[key].p;
      lessons += logged[key].l;
      if (logged[key].p > 0 || logged[key].l > 0) yearDays.add(key);
    });

    const winRate = inYear.length ? Math.round(wins / inYear.length * 100) : 0;
    const wrapped = {
      year,
      hasData: inYear.length > 0 || puzzles > 0 || lessons > 0,
      games: inYear.length, wins, draws, losses, winRate, rated,
      startRating, endRating, peakRating, ratingChange: rated ? endRating - startRating : 0,
      bestGain,
      favoriteLevel: favoriteLevel ? { name: levelName(Number(favoriteLevel.key)), games: favoriteLevel.count } : null,
      toughestWin: toughestWin === null ? null : levelName(toughestWin),
      busiestMonth: busiestMonth ? { name: MONTHS[Number(busiestMonth.key)], games: busiestMonth.count } : null,
      busiestWeekday: busiestWeekday ? { name: WEEKDAYS[Number(busiestWeekday.key)], games: busiestWeekday.count } : null,
      puzzles, lessons,
      activeDays: yearDays.size,
      longestStreak: longestRun(yearDays)
    };
    wrapped.persona = persona(wrapped);
    return wrapped;
  }

  function persona(w) {
    if (!w.hasData) return { title: 'The Newcomer', line: 'Your first move is still ahead of you.' };
    if (w.longestStreak >= 14) return { title: 'The Marathon Runner', line: 'You showed up day after day. That habit is how ratings really grow.' };
    if (w.games >= 50) return { title: 'The Grinder', line: 'Dozens of games in one year. Experience is piling up fast.' };
    if (w.games >= 5 && w.winRate >= 60) return { title: 'The Closer', line: 'You turn winning positions into wins.' };
    if (w.puzzles + w.lessons > w.games && w.puzzles + w.lessons >= 5) return { title: 'The Student', line: 'You trained more than you played, and it shows.' };
    if (w.toughestWin && ['Strong', 'Maximum'].includes(w.toughestWin)) return { title: 'The Giant Slayer', line: 'You beat the engine on one of its top settings.' };
    return { title: 'The Rising Pawn', line: 'Every strong player started right where you are. Promotion is coming.' };
  }

  function summaryText(w) {
    if (!w.hasData) return 'My ' + w.year + ' on NBA HUB Chess Academy: just getting started.';
    const lines = ['My ' + w.year + ' on NBA HUB Chess Academy: ' + w.persona.title];
    lines.push(w.games + ' games (' + w.wins + 'W / ' + w.draws + 'D / ' + w.losses + 'L), ' + w.winRate + '% wins');
    if (w.rated) lines.push('Estimated rating ' + w.startRating + ' to ' + w.endRating + (w.peakRating ? ', peak ' + w.peakRating : ''));
    lines.push(w.puzzles + (w.puzzles === 1 ? ' puzzle' : ' puzzles') + ' solved, ' + w.lessons + (w.lessons === 1 ? ' lesson' : ' lessons') + ' finished');
    lines.push(w.activeDays + (w.activeDays === 1 ? ' active day' : ' active days') + ', longest streak ' + w.longestStreak);
    return lines.join('\n');
  }

  const api = { dayKey, shiftKey, activeDays, computeStreak, computeWrapped, summaryText, levelName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;
  window.NBAProgress = api;

  /* ---------- saved data ---------- */

  function readJson(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return value === null || value === undefined ? fallback : value;
    } catch (error) {
      console.error('Could not read ' + key + ':', error);
      return fallback;
    }
  }

  function logActivity(type) {
    const field = type === 'puzzle' ? 'p' : type === 'lesson' ? 'l' : null;
    if (!field) return;
    const activity = readJson(ACTIVITY_KEY, { days: {} });
    const days = validDays(activity);
    const key = dayKey(new Date());
    days[key] = days[key] || { p: 0, l: 0 };
    days[key][field] += 1;
    try {
      localStorage.setItem(ACTIVITY_KEY, JSON.stringify({ days }));
    } catch (error) {
      console.error('Could not save activity:', error);
    }
  }

  const $ = id => document.getElementById(id);
  const snapshot = () => computeStreak(readJson(GAMES_KEY, []), readJson(ACTIVITY_KEY, { days: {} }));

  /* ---------- streak display ---------- */

  function renderStreak() {
    const streak = snapshot();
    const word = streak.current === 1 ? 'day' : 'days';
    $('streakChipCount').textContent = String(streak.current);
    $('streakChip').dataset.active = String(streak.current > 0);
    $('streakChip').title = streak.current
      ? streak.current + ' ' + word + ' in a row' + (streak.doneToday ? '' : '. Play, solve a puzzle or finish a lesson today to keep it going.')
      : 'Finish a game, puzzle or lesson to start a streak.';
    $('streakChip').setAttribute('aria-label', 'Day streak: ' + streak.current + ' ' + word);

    $('streakCurrent').textContent = String(streak.current);
    $('streakLongest').textContent = String(streak.longest);
    $('streakTotal').textContent = String(streak.totalDays);
    $('streakNote').textContent = streak.doneToday
      ? 'Today is counted. Come back tomorrow to keep it going.'
      : streak.current > 0
        ? 'Do one thing today to keep your ' + streak.current + '-day streak alive: a game, a puzzle or a lesson.'
        : 'Finish a game, puzzle or lesson to start your streak.';

    const week = $('streakWeek');
    week.replaceChildren();
    const today = dayKey(new Date());
    for (let offset = 6; offset >= 0; offset -= 1) {
      const key = shiftKey(today, -offset);
      const dot = document.createElement('li');
      const date = keyToDate(key);
      dot.dataset.done = String(streak.days.has(key));
      dot.dataset.today = String(offset === 0);
      dot.textContent = WEEKDAYS[date.getDay()].slice(0, 1);
      dot.title = date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' }) + (streak.days.has(key) ? ': active' : ': no activity');
      week.append(dot);
    }
  }

  /* ---------- Wrapped ---------- */

  const dialog = $('wrappedDialog');
  let slides = [];
  let slideIndex = 0;
  let shownYear = new Date().getFullYear();

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function slide(kicker, big, detail, extra) {
    const node = el('section', 'wrapped-slide');
    node.append(el('p', 'wrapped-kicker', kicker), el('p', 'wrapped-big', big));
    if (detail) node.append(el('p', 'wrapped-detail', detail));
    if (extra) node.append(extra);
    return node;
  }

  function recordBar(w) {
    const bar = el('div', 'wrapped-record');
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', w.wins + ' wins, ' + w.draws + ' draws, ' + w.losses + ' losses');
    [['win', w.wins], ['draw', w.draws], ['loss', w.losses]].forEach(([kind, count]) => {
      if (!count) return;
      const part = el('span', '', count + (kind === 'win' ? 'W' : kind === 'draw' ? 'D' : 'L'));
      part.dataset.kind = kind;
      part.style.flexGrow = String(count);
      bar.append(part);
    });
    return bar;
  }

  function buildSlides(w) {
    if (!w.hasData) {
      return [slide(String(w.year), 'Your year starts with one move.',
        'Finish a game, solve a puzzle or complete a lesson and your ' + w.year + ' Wrapped fills in here.')];
    }
    const list = [];
    list.push(slide(w.year + ' Wrapped', 'Your year in chess', 'A look back at your ' + w.year + ' on NBA HUB Chess Academy. Tap Next to begin.'));

    if (w.games) {
      list.push(slide('Games played', String(w.games), w.winRate + '% of them were wins.', recordBar(w)));
    }
    if (w.rated) {
      const sign = w.ratingChange > 0 ? '+' : '';
      const detail = 'Estimated rating ' + w.startRating + ' to ' + w.endRating +
        (w.peakRating ? ', with a peak of ' + w.peakRating : '') + '.' +
        (w.bestGain && w.bestGain.gain > 0 ? ' Biggest jump: +' + w.bestGain.gain + ' against ' + w.bestGain.level + '.' : '');
      list.push(slide('Rating journey', sign + w.ratingChange, detail));
    }
    if (w.favoriteLevel) {
      const detail = w.favoriteLevel.games + (w.favoriteLevel.games === 1 ? ' game' : ' games') + ' against it.' +
        (w.toughestWin ? ' Toughest win: ' + w.toughestWin + '.' : '');
      list.push(slide('Favourite opponent', w.favoriteLevel.name, detail));
    }
    if (w.busiestMonth) {
      list.push(slide('When you played most', w.busiestMonth.name,
        (w.busiestWeekday ? w.busiestWeekday.name + 's were your busiest day. ' : '') + w.busiestMonth.games + ' games that month.'));
    }
    list.push(slide('Showing up', w.activeDays + (w.activeDays === 1 ? ' day' : ' days'),
      'You were active on ' + w.activeDays + ' days. Longest streak: ' + w.longestStreak + (w.longestStreak === 1 ? ' day.' : ' days.')));
    list.push(slide('Training', String(w.puzzles + w.lessons),
      w.puzzles + (w.puzzles === 1 ? ' puzzle' : ' puzzles') + ' solved and ' + w.lessons + (w.lessons === 1 ? ' lesson' : ' lessons') + ' finished.'));

    const finale = slide('Your ' + w.year + ' chess type', w.persona.title, w.persona.line);
    const copy = el('button', 'button button-primary', 'Copy my recap');
    copy.type = 'button';
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(summaryText(w));
        copy.textContent = 'Copied';
      } catch (error) {
        console.error('Could not copy:', error);
        copy.textContent = 'Copy failed';
      }
    });
    finale.append(copy);
    list.push(finale);
    return list;
  }

  function showSlide(index) {
    slideIndex = Math.max(0, Math.min(slides.length - 1, index));
    const stage = $('wrappedStage');
    stage.replaceChildren(slides[slideIndex]);
    $('wrappedPrev').disabled = slideIndex === 0;
    $('wrappedNext').disabled = slideIndex === slides.length - 1;
    $('wrappedStep').textContent = (slideIndex + 1) + ' of ' + slides.length;
    $('wrappedBars').querySelectorAll('span').forEach((bar, i) => { bar.dataset.done = String(i <= slideIndex); });
  }

  function openWrapped(year) {
    shownYear = year;
    const games = readJson(GAMES_KEY, []);
    const activity = readJson(ACTIVITY_KEY, { days: {} });
    const years = new Set([new Date().getFullYear()]);
    validGames(games).forEach(record => years.add(new Date(record.completedAt).getFullYear()));
    Object.keys(validDays(activity)).forEach(key => years.add(Number(key.slice(0, 4))));

    const select = $('wrappedYear');
    select.replaceChildren(...[...years].sort((a, b) => b - a).map(value => {
      const option = el('option', '', String(value));
      option.value = String(value);
      option.selected = value === year;
      return option;
    }));
    $('wrappedYearField').hidden = years.size < 2;
    $('wrappedTitle').textContent = year + ' Wrapped';

    slides = buildSlides(computeWrapped(games, activity, year));
    $('wrappedBars').replaceChildren(...slides.map(() => el('span')));
    showSlide(0);
    if (!dialog.open) dialog.showModal();
  }

  $('wrappedOpen').textContent = new Date().getFullYear() + ' Wrapped';
  $('wrappedOpen').addEventListener('click', () => openWrapped(new Date().getFullYear()));
  $('wrappedYear').addEventListener('change', event => openWrapped(Number(event.target.value)));
  $('wrappedPrev').addEventListener('click', () => showSlide(slideIndex - 1));
  $('wrappedNext').addEventListener('click', () => showSlide(slideIndex + 1));
  dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight') showSlide(slideIndex + 1);
    if (event.key === 'ArrowLeft') showSlide(slideIndex - 1);
  });
  $('streakChip').addEventListener('click', () => $('stats').scrollIntoView({ behavior: 'smooth', block: 'start' }));

  document.addEventListener('chess:activity', event => {
    logActivity(event.detail && event.detail.type);
    renderStreak();
    if (dialog.open) openWrapped(shownYear);
  });
  renderStreak();
})();
