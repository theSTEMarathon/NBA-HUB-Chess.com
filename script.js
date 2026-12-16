```

### 2. Paste into `script.js`
```javascript
const PIECES = {
  w: { k: '♔\uFE0E', q: '♕\uFE0E', r: '♖\uFE0E', b: '♗\uFE0E', n: '♘\uFE0E', p: '♙\uFE0E' },
  b: { k: '♚\uFE0E', q: '♛\uFE0E', r: '♜\uFE0E', b: '♝\uFE0E', n: '♞\uFE0E', p: '♟\uFE0E' }
};

function getStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch (error) {
    return null;
  }
}

function setStorage(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (error) {
    return false;
  }
}

const lessons = [
  {
    name: 'Checkmate basics',
    tag: 'Today’s lesson',
    desc: 'Learn to finish the game with checkmate.',
    tip: 'Checkmate means the king is attacked and has no legal escape.'
  },
  {
    name: 'How every piece moves',
    tag: 'Basics',
    desc: 'Learn how pawns, knights, bishops, rooks, queens and kings move.',
    tip: 'Knights move in an L-shape and can jump over other pieces.'
  },
  {
    name: 'Control the centre',
    tag: 'Opening',
    desc: 'Learn why the four central squares matter.',
    tip: 'Try moving a centre pawn, then develop a knight toward the centre.'
  },
  {
    name: 'Develop your pieces',
    tag: 'Opening',
    desc: 'Bring your knights and bishops into the game.',
    tip: 'Avoid moving the same piece repeatedly while other pieces stay at home.'
  },
  {
    name: 'What is checkmate?',
    tag: 'Tactics',
    desc: 'Understand check, checkmate and stalemate.',
    tip: 'Checkmate means the king is attacked and has no legal escape.'
  },
  {
    name: 'Spot a hanging piece',
    tag: 'Safety',
    desc: 'Notice when a piece can be captured for free.',
    tip: 'Look at what your opponent attacks after every move.'
  },
  {
    name: 'The knight fork',
    tag: 'Tactics',
    desc: 'A knight can attack two targets at the same time.',
    tip: 'Look for a knight move that attacks multiple valuable pieces.'
  },
  {
    name: 'Castle your king',
    tag: 'Safety',
    desc: 'Learn castling and king safety.',
    tip: 'Castle when the squares are clear and the king is not moving through check.'
  },
  {
    name: 'The pin',
    tag: 'Tactics',
    desc: 'Use a pinned piece to win material.',
    tip: 'The knight on e6 is pinned to its king. Capture it with the rook for check.'
  },
  {
    name: 'The skewer',
    tag: 'Tactics',
    desc: 'Force the king to move and reveal the queen behind it.',
    tip: 'Move the bishop off the e-file with check, then the rook attacks the queen.'
  }
];

const $ = id => document.getElementById(id);

let game = typeof Chess === 'function' ? new Chess() : null;
let selected = null;
let legalTargets = [];
let flipped = false;
let lastMove = null;
let coach = 'levy';
let botTimer = null;
let puzzleMode = null;
let puzzleIndex = 0;
let lessonPage = 0;
const lessonsPerPage = 4;
let studyMode = null;
let resignedBy = null;
let currentGameTrackable = true;
let currentGameRated = false;
let currentGameRecorded = false;
let currentGameId = '';
let currentGameOpponentRating = 800;
let soundEnabled = getStorage('nbaChessSound') !== 'off';
let audioContext = null;
let stockfishWorker = null;
let engineReady = false;
let engineFailed = false;
let engineTask = null;
let queuedEngineTask = null;
let reganReview = null;
let reganReviewSequence = 0;
const today = new Date();
const dailyLessonKey = 'nbaDailyLessonCompleted-' +
  [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
const ratingStorageKey = 'nbaChessTrainingGames';
const startingRating = 600;
const botRatings = [800, 1050, 1300, 1600, 2000, 2400];
const stockfishSkillLevels = [0, 4, 8, 12, 16, 20];
const engineSkillLabels = ['Beginner', 'Easy', 'Casual', 'Club', 'Strong', 'Maximum'];

function getStockfishSkill() {
  const index = Math.max(0, Math.min(stockfishSkillLevels.length - 1, Number($('engineSkill').value) || 0));
  return stockfishSkillLevels[index];
}

function isRatedGameActive() {
  return currentGameTrackable && currentGameRated && !currentGameRecorded &&
    Boolean(game) && !game.game_over() && !resignedBy &&
    puzzleMode === null && studyMode === null;
}

function newGameId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

function readTrainingGames() {
  const saved = getStorage(ratingStorageKey);
  if (!saved) return [];
  try {
    const records = JSON.parse(saved);
    if (!Array.isArray(records)) throw new Error('Stored chess stats are not a list.');
    return records.filter(record =>
      record && typeof record.id === 'string' &&
      ['win', 'draw', 'loss'].includes(record.result)
    );
  } catch (error) {
    console.error('Could not read saved chess stats:', error);
    $('lastRatingResult').textContent = 'Saved stats could not be read. New games will still be tracked.';
    return [];
  }
}

function currentEstimatedRating(records = readTrainingGames()) {
  let rating = startingRating;
  records.forEach(record => {
    if (!record.rated) return;
    const opponentRating = Number(record.opponentRating) || botRatings[0];
    const expected = 1 / (1 + Math.pow(10, (opponentRating - rating) / 400));
    const score = record.result === 'win' ? 1 : record.result === 'draw' ? .5 : 0;
    rating = Math.max(100, Math.round(rating + 32 * (score - expected)));
  });
  return rating;
}

function renderTrainingStats() {
  const records = readTrainingGames();
  const rated = records.filter(record => record.rated);
  const wins = records.filter(record => record.result === 'win').length;
  const draws = records.filter(record => record.result === 'draw').length;
  const losses = records.filter(record => record.result === 'loss').length;
  const rating = currentEstimatedRating(records);
  const opponentRating = botRatings[Number($('engineSkill').value)] || botRatings[0];
  const gainChance = Math.round(
    100 / (1 + Math.pow(10, (opponentRating - rating) / 400))
  );

  $('playerRating').textContent = String(rating);
  $('totalGames').textContent = String(records.length);
  $('ratedGames').textContent = String(rated.length);
  $('ratingRecord').textContent = wins + ' / ' + draws + ' / ' + losses;
  $('ratingChance').textContent = gainChance + '%';
  $('ratingEstimateNote').textContent =
    'Rough estimate against a bot rated about ' + opponentRating +
    '. It assumes win/loss results and is not an official Elo rating.';
}

function saveTrainingGame(result) {
  if (currentGameRecorded || !currentGameTrackable) return;
  const records = readTrainingGames();
  const rated = currentGameRated;
  const opponentRating = currentGameOpponentRating;
  const ratingBefore = currentEstimatedRating(records);
  const score = result === 'win' ? 1 : result === 'draw' ? .5 : 0;
  const expected = 1 / (1 + Math.pow(10, (opponentRating - ratingBefore) / 400));
  const ratingDelta = rated
    ? Math.round(32 * (score - expected))
    : 0;

  records.push({
    id: currentGameId || newGameId(),
    result,
    rated,
    opponentRating,
    ratingDelta,
    completedAt: new Date().toISOString()
  });
  if (!setStorage(ratingStorageKey, JSON.stringify(records))) {
    $('lastRatingResult').textContent = 'Could not save stats in this browser.';
    return;
  }

  currentGameRecorded = true;
  renderTrainingStats();
  const outcome = result === 'win' ? 'Win' : result === 'draw' ? 'Draw' : 'Loss';
  if (rated) {
    const newRating = currentEstimatedRating(records);
    $('lastRatingResult').textContent =
      outcome + ' · estimated rating ' +
      (ratingDelta > 0 ? '+' : '') + ratingDelta + ' → ' + newRating + '.';
  } else {
    $('lastRatingResult').textContent =
      outcome + ' saved as practice; this game did not change your estimated rating.';
  }
}

function recordFinishedGame() {
  if (!game) return;
  if (resignedBy === 'w') {
    saveTrainingGame('loss');
  } else if (game.in_checkmate()) {
    saveTrainingGame(game.turn() === 'w' ? 'loss' : 'win');
  } else if (game.in_draw()) {
    saveTrainingGame('draw');
  }
}

function removeCurrentGameRecord() {
  if (!currentGameRecorded || !currentGameId) return;
  const records = readTrainingGames();
  const remaining = records.filter(record => record.id !== currentGameId);
  if (!setStorage(ratingStorageKey, JSON.stringify(remaining))) {
    $('lastRatingResult').textContent = 'Could not update saved stats after undo.';
    return;
  }
  currentGameRecorded = false;
  renderTrainingStats();
  $('lastRatingResult').textContent = 'The finished game was removed from your stats.';
}

const coachProfiles = {
  magnus: {
    name: 'Magnus-style',
    className: 'magnus',
    image: 'assets/magnus-carlsen.jpg',
    alt: 'Photo of Magnus Carlsen',
    message: 'Great chess grows from good plans. Improve your pieces before attacking.',
    voice: 'Great chess grows from good plans. Improve your pieces before attacking.'
  },
  hikaru: {
    name: 'Hikaru-style',
    className: 'hikaru',
    image: 'assets/hikaru-nakamura.jpg',
    alt: 'Photo of Hikaru Nakamura',
    message: 'Look for checks, captures and attacks. Fast pattern recognition wins games!',
    voice: 'Look for checks, captures and attacks. Fast pattern recognition wins games.'
  },
  levy: {
    name: 'Levy-style',
    className: 'levy',
    image: 'assets/levy-rozman.jpg',
    alt: 'Photo of Levy Rozman',
    message: 'Welcome! Pause for three seconds, explain the position, and look for a plan.',
    voice: 'Welcome. Pause for three seconds, explain the position, and look for a plan.'
  }
};

const puzzles = [
  {
    title: 'Mate in 1',
    theme: 'Checkmate',
    description: 'Find the strongest checkmate move.',
    fen: '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1',
    solution: { from: 'f7', to: 'g7' },
    success: 'Excellent! Qg7 is checkmate.',
    hint: 'Bring the queen closer to the king while your king protects her.'
  },
  {
    title: 'Win the rook',
    theme: 'Capture',
    description: 'Use a knight to capture the loose rook.',
    fen: '7k/5r2/8/4N3/8/8/8/K7 w - - 0 1',
    solution: { from: 'e5', to: 'f7' },
    success: 'Great capture! The knight wins the rook.',
    hint: 'A knight moves in an L-shape. Which knight jump reaches f7?'
  },
  {
    title: 'Knight fork',
    theme: 'Fork',
    description: 'Fork the rook and queen with one knight move.',
    fen: 'k4r1q/pp4p1/8/4N3/8/8/8/K7 w - - 0 1',
    solution: { from: 'e5', to: 'g6' },
    success: 'Fork found! The knight attacks both the rook and queen.',
    hint: 'Ne5-g6 attacks the rook on f8 and the queen on h8.'
  },
  {
    title: 'Pinned knight',
    theme: 'Pin',
    description: 'Capture the pinned knight with check.',
    fen: '4k3/8/4n3/8/8/8/8/K3R3 w - - 0 1',
    solution: { from: 'e1', to: 'e6' },
    success: 'Rxe6+ wins the pinned knight and checks the king.',
    hint: 'The knight on e6 cannot move without exposing its king. Take it with the rook.'
  },
  {
    title: 'Reveal the skewer',
    theme: 'Skewer',
    description: 'Uncover a rook check against the king and queen.',
    fen: '4q3/4k3/8/8/4B3/8/8/K3R3 w - - 0 1',
    checkMove: move => move.from === 'e4' && game.in_check(),
    success: 'Discovered check! The king must move, leaving the queen on e8 exposed.',
    hint: 'Move the bishop off the e-file (such as Bc6+ or Bd5+) to uncover your rook check.'
  }
];

const studyPositions = {
  'Checkmate basics': {
    fen: puzzles[0].fen,
    solution: { from: 'f7', to: 'g7' },
    hint: 'Move the queen to g7. Your king protects her there.'
  },
  'How every piece moves': {
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    hint: 'Select a white piece to see its legal moves, then try one.'
  },
  'Control the centre': {
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    hint: 'Try a central pawn move such as e4 or d4.'
  },
  'Develop your pieces': {
    fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
    hint: 'Develop a knight or bishop toward the centre.'
  },
  'What is checkmate?': {
    fen: puzzles[0].fen,
    solution: { from: 'f7', to: 'g7' },
    hint: 'Move the queen to g7. The black king has no legal escape.'
  },
  'Spot a hanging piece': {
    fen: puzzles[1].fen,
    solution: { from: 'e5', to: 'f7' },
    hint: 'The knight can capture the undefended rook on f7.'
  },
  'The knight fork': {
    fen: puzzles[2].fen,
    solution: puzzles[2].solution,
    hint: 'Move the knight to g6 to attack the rook on f8 and queen on h8.'
  },
  'Castle your king': {
    fen: 'r3k2r/ppp2ppp/2n1bn2/3pp3/4P3/2N1BN2/PPP2PPP/R3K2R w KQkq - 0 1',
    solution: { from: 'e1', to: 'g1' },
    hint: 'Castle kingside: move the king from e1 to g1.'
  },
  'The pin': {
    fen: puzzles[3].fen,
    solution: puzzles[3].solution,
    hint: puzzles[3].hint
  },
  'The skewer': {
    fen: puzzles[4].fen,
    checkMove: puzzles[4].checkMove,
    hint: puzzles[4].hint
  }
};

function updateSoundButton() {
  $('soundToggle').textContent =
    soundEnabled ? '🔊 Sound effects: on' : '🔇 Sound effects: off';
  $('soundToggle').setAttribute('aria-pressed', String(soundEnabled));
}

function playSound(kind) {
  if (!soundEnabled) return;

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    $('coachTip').textContent = 'Sound effects are not supported by this browser.';
    return;
  }

  if (!audioContext) audioContext = new AudioContextClass();
  if (audioContext.state === 'suspended') {
    audioContext.resume().then(
      () => playSound(kind),
      () => {
        $('coachTip').textContent = 'Your browser blocked audio. Click the sound button to try again.';
      }
    );
    return;
  }

  const patterns = {
    move: [[520, 0, .07, 'triangle', .045]],
    capture: [[260, 0, .11, 'triangle', .07], [660, .035, .06, 'sine', .035]],
    check: [[740, 0, .1, 'sine', .055], [920, .11, .13, 'sine', .05]],
    mate: [[523, 0, .16, 'sine', .055], [659, .13, .16, 'sine', .055], [784, .26, .28, 'sine', .06]],
    solve: [[660, 0, .12, 'sine', .05], [880, .12, .2, 'sine', .055]],
    error: [[190, 0, .12, 'square', .025]],
    ui: [[420, 0, .045, 'sine', .025]]
  };
  const notes = patterns[kind] || patterns.move;
  const now = audioContext.currentTime;

  notes.forEach(([frequency, offset, duration, wave, volume]) => {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const start = now + offset;
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + .012);
    gain.gain.exponentialRampToValueAtTime(.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(start);
    oscillator.stop(start + duration);
  });
}

function updateEngineControls() {
  const ratingLock = isRatedGameActive();
  const hasGame = Boolean(game);
  $('startAnalysis').disabled =
    !hasGame || !engineReady || Boolean(engineTask && engineTask.type === 'play') ||
    Boolean(queuedEngineTask) || Boolean(reganReview) || ratingLock;
  $('stopAnalysis').disabled =
    !engineTask || engineTask.type !== 'analysis';
  $('reviewGame').disabled =
    !hasGame || !engineReady || Boolean(reganReview) ||
    Boolean(engineTask && engineTask.type === 'play') ||
    Boolean(queuedEngineTask) || ratingLock;
  $('stopReview').disabled = !reganReview;
  $('hint').disabled =
    !hasGame || game.game_over() || Boolean(resignedBy) || game.turn() !== 'w' ||
    Boolean(reganReview) || ratingLock;
  $('resign').disabled = !hasGame || Boolean(game.game_over() || resignedBy);
  $('engineSkill').disabled = ratingLock;
  document.querySelectorAll('.level-button').forEach(button => {
    button.disabled = ratingLock;
  });
}

function updateRatingMode() {
  const active = isRatedGameActive();
  $('enginePanel').dataset.ratingLock = String(active);
  $('board').closest('.play-card').dataset.ratingLock = String(active);
  $('ratingModeStatus').textContent = currentGameRated
    ? active
      ? 'Rated game active: Stockfish hints, analysis, and review are off until the game ends.'
      : 'This game is complete. The checkbox applies when you start a new game.'
    : currentGameTrackable
      ? 'Practice mode: Stockfish hints and analysis are available; this game will not change your rating.'
      : 'Study/puzzle mode: this board will not change your rating.';

  if (active) {
    $('engineStatus').textContent = engineFailed
      ? 'Fallback opponent active — analysis is hidden.'
      : engineReady
        ? 'Rated game — Stockfish analysis is hidden.'
        : 'Loading Stockfish for the opponent…';
    $('engineLine').textContent = 'Rated games hide Stockfish evaluations and suggestions.';
    $('positionOutcome').textContent = 'Position estimate: hidden during rated practice.';
  } else if (currentGameRated && currentGameRecorded) {
    $('engineStatus').textContent = engineFailed
      ? 'Rated game complete (fallback mode).'
      : engineReady
        ? 'Rated game complete.'
        : 'Loading Stockfish…';
    $('engineLine').textContent = 'Analysis of this finished game will not change its recorded rating.';
    $('positionOutcome').textContent = 'Position estimate: hidden during the rated game.';
  } else {
    $('engineStatus').textContent = engineFailed
      ? 'Stockfish unavailable (using fallback bot)'
      : engineReady
        ? 'Stockfish 16 ready'
        : 'Loading Stockfish…';
    if (currentGameTrackable && !currentGameRated) {
      $('engineLine').textContent = 'Play a move, ask for a hint, or analyze this position.';
    }
  }
  updateEngineControls();
}

function resetPositionEvaluation(message) {
  $('engineScore').textContent = 'Eval: --';
  $('evalFill').style.height = '50%';
  $('positionOutcome').textContent = message;
  $('positionOutcome').dataset.state = 'unknown';
}

function showEngineScore(task, type, value) {
  if (isRatedGameActive()) return;
  const numeric = Number(value);
  const whiteScore = task.turn === 'w' ? numeric : -numeric;
  const display = type === 'mate'
    ? 'M' + (whiteScore > 0 ? '+' : '') + whiteScore
    : (whiteScore > 0 ? '+' : '') + (whiteScore / 100).toFixed(2);
  const advantage = type === 'mate'
    ? (whiteScore > 0 ? 1000 : -1000)
    : whiteScore / 100;
  const whiteShare = 100 / (1 + Math.exp(-advantage / 2.5));

  $('engineScore').textContent = 'Eval: ' + display;
  $('evalFill').style.height = whiteShare + '%';

  const scoreForWhite = type === 'mate'
    ? (whiteScore > 0 ? 10000 : -10000)
    : whiteScore;
  const outcome = scoreForWhite >= 300
    ? 'winning'
    : scoreForWhite >= 100
      ? 'ahead'
      : scoreForWhite <= -300
        ? 'losing'
        : scoreForWhite <= -100
          ? 'behind'
          : 'equal';
  const outcomeLabels = {
    winning: 'You are likely winning',
    ahead: 'You are ahead',
    equal: 'The position is roughly equal',
    behind: 'You are behind',
    losing: 'You are likely losing'
  };
  $('positionOutcome').textContent =
    'Position estimate: ' + outcomeLabels[outcome] +
    (type === 'mate'
      ? ' — forced mate detected'
      : ' — based on Stockfish evaluation, not a guaranteed result');
  $('positionOutcome').dataset.state = outcome;
}

function sanLineFromUci(fen, uciLine) {
  if (!game || !uciLine) return '';
  const position = new Chess(fen);
  const sans = [];

  for (const token of uciLine.trim().split(/\s+/).slice(0, 5)) {
    const match = token.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/);
    if (!match) break;

    const move = position.move({
      from: match[1],
      to: match[2],
      promotion: match[3] || 'q'
    });
    if (!move) break;
    sans.push(move.san);
  }

  return sans.join(' ');
}

function scoreAsWhiteCentipawns(score, turn) {
  let value = Number(score.value);
  if (score.type === 'mate') {
    if (value === 0) {
      value = -10000;
    } else {
      value = Math.sign(value) * (10000 - Math.min(Math.abs(value), 100) * 100);
    }
  }
  return turn === 'w' ? value : -value;
}

function resumeBotIfNeeded() {
  if (!game || game.game_over() || resignedBy || game.turn() !== 'b' ||
      puzzleMode !== null ||
      (studyMode && (studyMode.solution || studyMode.checkMove) && !studyMode.complete) || botTimer) {
    return;
  }

  botTimer = setTimeout(() => {
    botTimer = null;
    botMove();
  }, 450);
}

function startReganReview() {
  if (!game) return;
  const history = game.history({ verbose: true });
  const replay = new Chess();
  const positions = [];

  history.forEach(move => {
    const before = replay.fen();
    const played = replay.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion
    });
    if (!played) {
      throw new Error('Could not replay move ' + move.san + ' for review.');
    }

    if (move.color === 'w') {
      positions.push({
        before,
        after: replay.fen(),
        san: move.san
      });
    }
  });

  if (!positions.length) {
    $('reganStatus').textContent = 'Play at least one move as White before requesting a review.';
    $('reganSummary').textContent = 'No review yet.';
    return;
  }

  if (botTimer) {
    clearTimeout(botTimer);
    botTimer = null;
  }
  cancelEngineTasks();
  reganReview = {
    id: ++reganReviewSequence,
    positions,
    index: 0,
    losses: [],
    bestScore: null
  };
  $('reganSummary').textContent = 'Reviewing ' + positions.length + ' White move(s)…';
  updateEngineControls();
  startReganReviewSearch('best');
}

function recordReviewMoveLoss(playedScore) {
  if (!reganReview) return;
  const current = reganReview.positions[reganReview.index];
  reganReview.losses.push({
    san: current.san,
    centipawns: Math.max(0, reganReview.bestScore - playedScore)
  });
  reganReview.index += 1;

  if (reganReview.index < reganReview.positions.length) {
    reganReview.bestScore = null;
    startReganReviewSearch('best');
    return;
  }

  const average = reganReview.losses.reduce(
    (total, move) => total + move.centipawns,
    0
  ) / reganReview.losses.length;
  const largeErrors = reganReview.losses.filter(
    move => move.centipawns >= 100
  ).length;
  $('reganStatus').textContent = 'Review complete.';
  $('engineStatus').textContent = engineReady ? 'Stockfish 16 ready' : 'Stockfish unavailable';
  $('reganSummary').textContent =
    reganReview.losses.length + ' White move(s) · average loss ' +
    Math.round(average) + ' cp · large errors (100+ cp): ' + largeErrors;
  reganReview = null;
  updateEngineControls();
  resumeBotIfNeeded();
}

function startReganReviewSearch(stage) {
  if (!reganReview) return;
  const current = reganReview.positions[reganReview.index];

  if (stage === 'played') {
    const afterPos = new Chess(current.after);
    if (afterPos.in_checkmate()) {
      recordReviewMoveLoss(10000);
      return;
    }
    if (afterPos.in_draw()) {
      recordReviewMoveLoss(0);
      return;
    }
  }

  const task = {
    type: 'review',
    fen: stage === 'best' ? current.before : current.after,
    depth: 10,
    reviewId: reganReview.id,
    reviewStage: stage
  };

  $('reganStatus').textContent =
    'Analyzing move ' + (reganReview.index + 1) + ' of ' +
    reganReview.positions.length + '…';
  if (engineTask) {
    queuedEngineTask = task;
    updateEngineControls();
  } else {
    startEngineTask(task);
  }
}

function finishReganReviewSearch(task) {
  if (!reganReview || reganReview.id !== task.reviewId) return;

  if (!task.latestScore) {
    $('engineStatus').textContent = 'Stockfish 16 ready';
    $('reganStatus').textContent =
      'Review stopped: Stockfish did not return an evaluation for this position.';
    $('reganSummary').textContent = 'No complete review was produced.';
    reganReview = null;
    updateEngineControls();
    resumeBotIfNeeded();
    return;
  }

  if (task.reviewStage === 'best') {
    reganReview.bestScore = scoreAsWhiteCentipawns(task.latestScore, task.turn);
    startReganReviewSearch('played');
    return;
  }

  const playedScore = scoreAsWhiteCentipawns(task.latestScore, task.turn);
  recordReviewMoveLoss(playedScore);
}

function startEngineTask(task) {
  if (!game || !engineReady || !stockfishWorker) {
    queuedEngineTask = task;
    return;
  }

  if (game.fen() !== task.fen && task.type !== 'review') {
    if (task.type === 'play' && game.turn() === 'b' && puzzleMode === null) {
      task.fen = game.fen();
    } else {
      return;
    }
  }

  engineTask = { ...task, turn: task.fen.split(' ')[1], cancelled: false };
  updateEngineControls();
  stockfishWorker.postMessage('setoption name Skill Level value ' + getStockfishSkill());
  stockfishWorker.postMessage('position fen ' + task.fen);
  stockfishWorker.postMessage('go depth ' + task.depth);

  $('engineStatus').textContent =
    task.type === 'play' ? 'Stockfish is choosing a move…' :
      task.type === 'review' ? 'Reviewing game…' :
        task.type === 'evaluation' ? 'Checking position…' : 'Analyzing…';
  if (task.type === 'hint') {
    $('engineLine').textContent = 'Stockfish is looking for a useful move…';
  }
}

function fallbackBotMove() {
  if (!game || game.game_over() || resignedBy || game.turn() !== 'b' ||
      puzzleMode !== null ||
      (studyMode && (studyMode.solution || studyMode.checkMove) && !studyMode.complete)) return;

  const moves = game.moves({ verbose: true });
  if (!moves.length) return;

  const pieceValue = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const scored = moves.map(move => {
    const test = new Chess(game.fen());
    test.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
    let score = Math.random() * 0.4;
    if (test.in_checkmate()) score += 1000;
    else if (test.in_check()) score += 1.2;
    if (move.captured) score += (pieceValue[move.captured] || 1) * 3;
    if (['d4', 'd5', 'e4', 'e5'].includes(move.to)) score += 0.5;
    return { move, score };
  });
  scored.sort((a, b) => b.score - a.score);

  const chosen = scored[0].move;
  const done = game.move({
    from: chosen.from,
    to: chosen.to,
    promotion: chosen.promotion || 'q'
  });
  if (!done) return;

  lastMove = [done.from, done.to];
  selected = null;
  legalTargets = [];
  playSound(game.in_checkmate() ? 'mate' : game.in_check() ? 'check' : done.captured ? 'capture' : 'move');
  animateMove(done.from, done.to);
  render();
  if (game.game_over() && puzzleMode === null && studyMode === null) {
    recordFinishedGame();
    updateRatingMode();
  }
}

function requestEngine(type) {
  if (!game) return;
  if (isRatedGameActive() && type !== 'play') {
    updateRatingMode();
    return;
  }
  if (engineFailed) {
    if (type === 'play') fallbackBotMove();
    return;
  }

  const depth = type === 'play'
    ? 7 + Number($('engineSkill').value)
    : type === 'hint' ? 12 : type === 'evaluation' ? 8 : 15;
  const task = { type, fen: game.fen(), depth };

  if (!stockfishWorker) {
    queuedEngineTask = task;
    initializeStockfish();
    return;
  }
  if (!engineReady || engineTask) {
    queuedEngineTask = task;
    updateEngineControls();
    if (engineTask && engineTask.type !== 'play' && !engineTask.cancelled) {
      engineTask.cancelled = true;
      stockfishWorker.postMessage('stop');
    }
    return;
  }

  startEngineTask(task);
}

function applyEngineBestMove(task, uciMove) {
  if (!uciMove || uciMove === '(none)' || uciMove === '0000') {
    $('engineStatus').textContent = 'No engine move is available in this position.';
    return;
  }

  const match = uciMove.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/);
  if (!match) {
    $('engineStatus').textContent = 'Stockfish returned an unreadable move.';
    return;
  }

  const legalMove = game.moves({ verbose: true }).find(move =>
    move.from === match[1] &&
    move.to === match[2] &&
    (!match[3] || move.promotion === match[3])
  );
  if (!legalMove) {
    $('engineStatus').textContent = 'Stockfish move was not legal in the current position.';
    return;
  }

  const done = game.move({
    from: legalMove.from,
    to: legalMove.to,
    promotion: match[3] || 'q'
  });
  if (!done) {
    $('engineStatus').textContent = 'Stockfish move could not be applied.';
    return;
  }

  lastMove = [done.from, done.to];
  selected = null;
  legalTargets = [];
  playSound(game.in_checkmate() ? 'mate' : game.in_check() ? 'check' : done.captured ? 'capture' : 'move');
  animateMove(done.from, done.to);
  render();
  if (game.game_over() && puzzleMode === null && studyMode === null) {
    recordFinishedGame();
    updateRatingMode();
  }
}

function handleEngineMessage(message) {
  const line = String(message).trim();

  if (line === 'uciok') {
    stockfishWorker.postMessage('setoption name Threads value 1');
    stockfishWorker.postMessage('setoption name Hash value 16');
    stockfishWorker.postMessage('setoption name Skill Level value ' + getStockfishSkill());
    stockfishWorker.postMessage('isready');
    return;
  }

  if (line === 'readyok') {
    engineReady = true;
    engineFailed = false;
    $('engineStatus').textContent = isRatedGameActive()
      ? 'Rated game — Stockfish analysis is hidden.'
      : 'Stockfish 16 ready';
    updateEngineControls();
    if (queuedEngineTask) {
      const task = queuedEngineTask;
      queuedEngineTask = null;
      startEngineTask(task);
    } else if (!isRatedGameActive()) {
      requestEngine('evaluation');
    }
    return;
  }

  if (line.startsWith('info ') && engineTask && !engineTask.cancelled) {
    const score = line.match(/\bscore (cp|mate) (-?\d+)/);
    if (score) {
      if (engineTask.type === 'review') {
        engineTask.latestScore = {
          type: score[1],
          value: Number(score[2])
        };
      } else {
        showEngineScore(engineTask, score[1], score[2]);
      }
    }

    const pv = line.match(/\bpv (.+)$/);
    if (pv) {
      engineTask.pv = pv[1];
      const san = sanLineFromUci(engineTask.fen, pv[1]);
      if (san && engineTask.type !== 'play' && !isRatedGameActive()) {
        $('engineLine').textContent = 'Best line: ' + san;
      }
    }
    return;
  }

  if (!line.startsWith('bestmove ')) return;

  const task = engineTask;
  engineTask = null;
  updateEngineControls();
  if (task && task.cancelled) {
    $('engineStatus').textContent = isRatedGameActive()
      ? 'Rated game — Stockfish analysis is hidden.'
      : 'Stockfish 16 ready';
  }
  if (task && !task.cancelled && task.type === 'review') {
    finishReganReviewSearch(task);
  } else if (task && !task.cancelled && game && game.fen() === task.fen) {
    const bestMove = line.split(/\s+/)[1];
    if (task.type === 'play' && puzzleMode === null && game.turn() === 'b') {
      applyEngineBestMove(task, bestMove);
      if (game.game_over()) {
        $('engineStatus').textContent = isRatedGameActive()
          ? 'Rated game complete.'
          : 'Stockfish 16 ready';
      } else if (!isRatedGameActive()) {
        requestEngine('evaluation');
      }
    } else if (task.type === 'hint') {
      const san = sanLineFromUci(task.fen, bestMove);
      const pvSan = task.pv ? sanLineFromUci(task.fen, task.pv) : '';
      $('engineLine').textContent = san
        ? 'Stockfish suggests ' + san + (pvSan ? ' (line: ' + pvSan + ')' : '.')
        : 'No hint is available in this position.';
      $('engineStatus').textContent = 'Hint ready';
      $('coachTip').textContent = san
        ? 'Stockfish hint: try ' + san + '.'
        : 'Stockfish has no legal move to suggest.';
    } else if (task.type === 'analysis') {
      $('engineStatus').textContent = 'Analysis complete';
    } else if (task.type === 'evaluation') {
      $('engineStatus').textContent = isRatedGameActive()
        ? 'Rated game — Stockfish analysis is hidden.'
        : 'Stockfish 16 ready';
    }
  }

  if (queuedEngineTask) {
    const nextTask = queuedEngineTask;
    queuedEngineTask = null;
    startEngineTask(nextTask);
  }
}

function initializeStockfish() {
  if (stockfishWorker || engineFailed) return;

  if (typeof Worker === 'undefined') {
    engineFailed = true;
    $('engineStatus').textContent = 'Web Workers are not supported (using fallback bot).';
    updateEngineControls();
    return;
  }

  try {
    stockfishWorker = new Worker('engine/stockfish-nnue-16-single.js');
    stockfishWorker.addEventListener('message', event => handleEngineMessage(event.data));
    stockfishWorker.addEventListener('error', () => {
      engineReady = false;
      engineFailed = true;
      stockfishWorker = null;
      const hadPlayTask =
        (engineTask && engineTask.type === 'play') ||
        (queuedEngineTask && queuedEngineTask.type === 'play');
      engineTask = null;
      queuedEngineTask = null;
      $('engineStatus').textContent = 'Stockfish failed to load (using fallback bot).';
      $('engineLine').textContent = 'You can still play against the built-in fallback opponent.';
      updateEngineControls();
      if (hadPlayTask) fallbackBotMove();
    });
    stockfishWorker.postMessage('uci');
  } catch (error) {
    engineFailed = true;
    $('engineStatus').textContent = 'Could not start Stockfish (using fallback bot).';
    $('engineLine').textContent = 'You can still play against the built-in fallback opponent.';
    updateEngineControls();
  }
}

function cancelEngineTasks() {
  queuedEngineTask = null;
  if (reganReview) {
    reganReview = null;
    $('reganStatus').textContent = 'Review cancelled because the position changed.';
    $('reganSummary').textContent = 'No complete review was produced.';
  }
  if (engineTask && !engineTask.cancelled && stockfishWorker) {
    engineTask.cancelled = true;
    stockfishWorker.postMessage('stop');
  }
  updateEngineControls();
}

function findKingSquare(color) {
  const rows = game.board();
  for (let rankIndex = 0; rankIndex < rows.length; rankIndex += 1) {
    for (let fileIndex = 0; fileIndex < rows[rankIndex].length; fileIndex += 1) {
      const piece = rows[rankIndex][fileIndex];
      if (piece && piece.type === 'k' && piece.color === color) {
        return 'abcdefgh'[fileIndex] + (8 - rankIndex);
      }
    }
  }
  return null;
}

function render() {
  const board = $('board');
  board.innerHTML = '';
  const evalBar = $('evalBar');
  if (evalBar) evalBar.classList.toggle('flipped', flipped);

  if (!game) {
    $('turn').textContent = 'ERROR';
    $('status').textContent = 'Could not load chess.min.js. Check that chess.min.js is in the same folder.';
    $('moves').textContent = 'Chess library missing';
    updateEngineControls();
    return;
  }

  const checkmate = game.in_checkmate();
  const checkedColor = game.in_check() ? game.turn() : null;
  const winnerColor = checkmate
    ? game.turn() === 'w' ? 'b' : 'w'
    : resignedBy ? resignedBy === 'w' ? 'b' : 'w' : null;
  const checkedSquare = checkedColor ? findKingSquare(checkedColor) : null;
  const winningSquare = winnerColor ? findKingSquare(winnerColor) : null;

  const files = flipped
    ? ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a']
    : ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

  const ranks = flipped
    ? [1, 2, 3, 4, 5, 6, 7, 8]
    : [8, 7, 6, 5, 4, 3, 2, 1];

  for (const r of ranks) {
    for (const f of files) {
      const square = f + r;
      const piece = game.get(square);
      const el = document.createElement('button');
      el.type = 'button';

      const dark = (
        files.indexOf(f) + ranks.indexOf(r)
      ) % 2 === 1;

      el.className =
        'sq ' +
        (dark ? 'dark' : 'light') +
        (selected === square ? ' selected' : '') +
        ((lastMove || []).includes(square) ? ' last' : '') +
        (square === checkedSquare ? checkmate ? ' mated-king' : ' checked-king' : '') +
        (square === winningSquare ? ' winning-king' : '');
      el.dataset.square = square;

      if (piece) {
        const span = document.createElement('span');
        span.className =
          'piece ' + (piece.color === 'w' ? 'white' : 'black');
        span.textContent = PIECES[piece.color][piece.type];
        el.append(span);
      }

      if (square === checkedSquare) {
        const marker = document.createElement('span');
        marker.className = checkmate ? 'mate-marker' : 'check-marker';
        marker.setAttribute('role', 'img');
        marker.setAttribute('aria-label', checkmate ? 'Checkmate' : 'King in check');
        if (checkmate) {
          const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          icon.setAttribute('class', 'mate-icon');
          icon.setAttribute('viewBox', '0 0 32 32');
          icon.setAttribute('aria-hidden', 'true');
          const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          circle.setAttribute('cx', '16');
          circle.setAttribute('cy', '16');
          circle.setAttribute('r', '14');
          const mark = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          mark.setAttribute('d', 'M9 23V9l7 9 7-9v14');
          icon.append(circle, mark);
          marker.append(icon);
        } else {
          marker.textContent = '!';
        }
        el.append(marker);
      }

      if (square === winningSquare) {
        const crown = document.createElement('span');
        crown.className = 'crown-marker';
        crown.setAttribute('role', 'img');
        crown.setAttribute('aria-label', 'Winning king');
        crown.textContent = '👑';
        el.append(crown);
      }

      if (legalTargets.includes(square)) {
        const marker = document.createElement('i');
        marker.className = game.get(square) ? 'ring' : 'dot';
        el.append(marker);
      }

      if ((!flipped && f === 'a') || (flipped && f === 'h')) {
        const c = document.createElement('span');
        c.className = 'coord';
        c.textContent = r;
        el.append(c);
      }

      if ((!flipped && r === 1) || (flipped && r === 8)) {
        const c = document.createElement('span');
        c.className = 'coord';
        c.style.left = 'auto';
        c.style.top = 'auto';
        c.style.right = '4px';
        c.style.bottom = '2px';
        c.textContent = f;
        el.append(c);
      }

      el.onclick = () => tap(square);
      board.append(el);
    }
  }

  $('turn').textContent = game.game_over() || resignedBy
    ? 'GAME OVER'
    : game.turn() === 'w'
      ? 'YOUR MOVE'
      : 'STOCKFISH THINKING';

  $('status').textContent =
    resignedBy === 'w'
      ? 'You resigned. Stockfish wins.'
      : checkmate
        ? game.turn() === 'w' ? 'Checkmate — Stockfish wins!' : 'Checkmate — you win!'
        : game.in_draw()
          ? 'Draw game.'
          : checkedColor
            ? checkedColor === 'w'
              ? 'Check! Your king is attacked.'
              : 'Check! Stockfish’s king is in check.'
            : game.turn() === 'w'
              ? 'Your move. Check for threats!'
              : 'Stockfish is thinking...';

  $('moves').textContent = game.history().length
    ? game.history().join(' · ')
    : 'No moves yet';

  $('undo').disabled = game.history().length === 0 && !resignedBy;
  updateEngineControls();
}

function animateMove(from, to) {
  const fromSquare = $('board').querySelector(`[data-square="${from}"]`);
  const toSquare = $('board').querySelector(`[data-square="${to}"]`);
  const sourcePiece = fromSquare && fromSquare.querySelector('.piece');

  if (!sourcePiece || !toSquare) return;

  const sourceRect = fromSquare.getBoundingClientRect();
  const targetRect = toSquare.getBoundingClientRect();
  const flyingPiece = sourcePiece.cloneNode(true);

  flyingPiece.className = 'piece flying-piece';
  flyingPiece.style.left = sourceRect.left + 'px';
  flyingPiece.style.top = sourceRect.top + 'px';
  flyingPiece.style.width = sourceRect.width + 'px';
  flyingPiece.style.height = sourceRect.height + 'px';
  flyingPiece.style.fontSize =
    getComputedStyle(sourcePiece).fontSize;
  document.body.append(flyingPiece);

  requestAnimationFrame(() => {
    flyingPiece.style.transform =
      `translate(${targetRect.left - sourceRect.left}px, ${targetRect.top - sourceRect.top}px)`;
  });

  flyingPiece.addEventListener('transitionend', () => flyingPiece.remove(), {
    once: true
  });
  setTimeout(() => flyingPiece.remove(), 350);
}

function matchesPuzzleOrStudy(target, move) {
  if (typeof target.checkMove === 'function') {
    return target.checkMove(move);
  }
  return Boolean(
    target.solution &&
    move.from === target.solution.from &&
    move.to === target.solution.to
  );
}

function tap(square) {
  if (!game || game.game_over() || resignedBy || game.turn() !== 'w' ||
      (studyMode && (studyMode.solution || studyMode.checkMove) && studyMode.complete)) return;

  const piece = game.get(square);

  if (selected && legalTargets.includes(square)) {
    const move = game.move({
      from: selected,
      to: square,
      promotion: 'q'
    });

    if (move) {
      cancelEngineTasks();

      if (studyMode && (studyMode.solution || studyMode.checkMove) && !studyMode.complete) {
        if (matchesPuzzleOrStudy(studyMode, move)) {
          lastMove = [move.from, move.to];
          selected = null;
          legalTargets = [];
          studyMode.complete = true;
          animateMove(move.from, move.to);
          render();
          playSound(game.in_checkmate() ? 'mate' : 'solve');
          $('status').textContent = game.in_checkmate()
            ? 'Study complete — checkmate!'
            : 'Study complete — ' + studyMode.lesson.name + '.';
          $('coachTip').textContent = 'Correct! ' + studyMode.hint;
        } else {
          playSound('error');
          game.undo();
          selected = null;
          legalTargets = [];
          lastMove = null;
          render();
          $('status').textContent = 'Try that study move again.';
          $('coachTip').textContent = studyMode.hint;
        }
        return;
      }

      if (puzzleMode === 'daily') {
        if (game.in_checkmate()) {
          lastMove = [move.from, move.to];
          selected = null;
          legalTargets = [];
          puzzleMode = 'daily-complete';
          animateMove(move.from, move.to);
          render();
          playSound('mate');
          setStorage(dailyLessonKey, 'true');
          updateDailyLesson();
          $('status').textContent = 'Daily lesson complete! You found checkmate.';
          $('coachTip').textContent = 'Brilliant! Qg7 is checkmate.';
          $('coachMessage').textContent = 'Brilliant! You found checkmate. A king with no safe escape loses the game.';
        } else {
          playSound('error');
          game.undo();
          selected = null;
          legalTargets = [];
          lastMove = null;
          render();
          $('status').textContent = 'Not quite. Find a move that attacks the king and leaves no escape.';
          $('coachTip').textContent = 'Try Qg7#. The white king protects the queen on g7.';
        }
        return;
      }

      if (puzzleMode === 'daily-complete') return;

      if (puzzleMode === 'active') {
        const puzzle = puzzles[puzzleIndex];
        if (matchesPuzzleOrStudy(puzzle, move)) {
          lastMove = [move.from, move.to];
          selected = null;
          legalTargets = [];
          puzzleMode = 'complete';
          animateMove(move.from, move.to);
          render();
          playSound('solve');
          $('status').textContent = puzzle.success;
          $('coachTip').textContent = 'Puzzle solved: ' + puzzle.success;
          setStorage('nbaPuzzleSolved-' + puzzleIndex, 'true');
          $('puzzleCard').classList.add('solved');
          $('startPuzzle').textContent = 'Next puzzle';
        } else {
          playSound('error');
          game.undo();
          puzzleMode = 'active';
          selected = null;
          legalTargets = [];
          lastMove = null;
          render();
          $('status').textContent = 'Not quite. ' + puzzle.hint;
          $('coachTip').textContent = 'Try again: ' + puzzle.hint;
        }
        return;
      }

      lastMove = [move.from, move.to];
      selected = null;
      legalTargets = [];
      animateMove(move.from, move.to);
      render();

      playSound(
        game.in_checkmate() ? 'mate' :
          game.in_check() ? 'check' :
            move.captured ? 'capture' : 'move'
      );

      if (game.game_over()) {
        recordFinishedGame();
        updateRatingMode();
      } else {
        botTimer = setTimeout(() => {
          botTimer = null;
          botMove();
        }, 450);
      }
      return;
    }
  }

  if (piece && piece.color === 'w') {
    selected = square;
    legalTargets = game.moves({
      square,
      verbose: true
    }).map(move => move.to);
  } else {
    selected = null;
    legalTargets = [];
  }

  render();
}

function botMove() {
  if (!game || game.game_over() || resignedBy || game.turn() !== 'b' ||
      puzzleMode !== null ||
      (studyMode && (studyMode.solution || studyMode.checkMove) && !studyMode.complete)) return;
  requestEngine('play');
}

function hint() {
  const hints = {
    magnus: 'Improve your least active piece. A good move often makes your whole position better.',
    hikaru: 'Look for checks, captures and attacks. Scan forcing moves first!',
    levy: 'Pause for three seconds! What is your opponent attacking?'
  };

  if (!game) return;

  if (reganReview) {
    $('coachTip').textContent = 'Finish or stop the game review before requesting another engine hint.';
    return;
  }

  if (isRatedGameActive()) {
    $('coachTip').textContent = 'Hints are disabled during a rated game. Start an unrated game to use Stockfish for study.';
    return;
  }

  if (puzzleMode === 'active' || puzzleMode === 'daily') {
    const tip = puzzleMode === 'daily'
      ? 'Try Qg7#. The white king protects the queen on g7.'
      : puzzles[puzzleIndex].hint;
    $('coachTip').textContent = 'Puzzle hint: ' + tip;
    $('engineLine').textContent = tip;
    return;
  }

  if (game.game_over() || game.turn() !== 'w') return;

  if (engineFailed) {
    const legal = game.moves({ verbose: true });
    const sample = legal.find(m => m.captured) || legal[0];
    $('coachTip').textContent = sample
      ? hints[coach] + ' Suggested move: ' + sample.san + '.'
      : hints[coach];
    return;
  }

  $('engineLine').textContent = 'Stockfish will show its best line and evaluation here.';
  $('coachTip').textContent = hints[coach] + ' Stockfish is checking the position…';
  requestEngine('hint');
}

$('hint').onclick = () => {
  playSound('ui');
  hint();
};

$('startAnalysis').onclick = () => requestEngine('analysis');

$('stopAnalysis').onclick = () => {
  if (engineTask && engineTask.type === 'analysis' && stockfishWorker) {
    engineTask.cancelled = true;
    stockfishWorker.postMessage('stop');
    $('engineStatus').textContent = 'Stopping analysis…';
  }
};

$('reviewGame').onclick = () => {
  playSound('ui');
  try {
    startReganReview();
  } catch (error) {
    $('reganStatus').textContent = 'Review failed: ' + error.message;
    $('reganSummary').textContent = 'No complete review was produced.';
  }
};

$('stopReview').onclick = () => {
  if (!reganReview) return;
  cancelEngineTasks();
  $('reganStatus').textContent = 'Review stopped.';
  updateEngineControls();
  resumeBotIfNeeded();
};

function setEngineSkill(value) {
  const skill = Math.max(0, Math.min(engineSkillLabels.length - 1, Number(value)));
  $('engineSkill').value = skill;
  $('skillValue').textContent = engineSkillLabels[skill];
  document.querySelectorAll('.level-button').forEach(button => {
    const active = Number(button.dataset.skill) === skill;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  if (game && game.history().length === 0 && !resignedBy && currentGameTrackable) {
    currentGameOpponentRating = botRatings[skill] || botRatings[0];
  }
  if (engineReady && stockfishWorker && !engineTask) {
    stockfishWorker.postMessage('setoption name Skill Level value ' + getStockfishSkill());
  }
  renderTrainingStats();
}

$('engineSkill').addEventListener('input', event => {
  setEngineSkill(event.target.value);
});

document.querySelectorAll('.level-button').forEach(button => {
  button.onclick = () => {
    playSound('ui');
    setEngineSkill(button.dataset.skill);
  };
});

$('engineSkill').addEventListener('change', event => {
  setEngineSkill(event.target.value);
});

$('countRating').addEventListener('change', () => {
  const enabled = $('countRating').checked;
  setStorage('nbaChessRatingMode', enabled ? 'on' : 'off');
  if (game && game.history().length === 0 && !resignedBy && currentGameTrackable && !currentGameRecorded) {
    currentGameRated = enabled;
    updateRatingMode();
    if (!enabled) {
      resetPositionEvaluation('Position estimate: checking with Stockfish…');
      requestEngine('evaluation');
    } else {
      cancelEngineTasks();
      resetPositionEvaluation('Position estimate: hidden during rated practice.');
    }
  } else {
    updateRatingMode();
  }
});

$('resign').onclick = () => {
  if (!game || game.game_over() || resignedBy) return;
  playSound('ui');
  if (botTimer) {
    clearTimeout(botTimer);
    botTimer = null;
  }
  cancelEngineTasks();
  puzzleMode = null;
  studyMode = null;
  resignedBy = 'w';
  recordFinishedGame();
  render();
  updateRatingMode();
};

$('soundToggle').onclick = () => {
  soundEnabled = !soundEnabled;
  setStorage('nbaChessSound', soundEnabled ? 'on' : 'off');
  updateSoundButton();
  if (soundEnabled) playSound('ui');
};

$('newGame').onclick = () => {
  if (!game) return;
  playSound('ui');
  cancelEngineTasks();
  if (botTimer) {
    clearTimeout(botTimer);
    botTimer = null;
  }
  puzzleMode = null;
  studyMode = null;
  resignedBy = null;
  currentGameTrackable = true;
  currentGameRated = $('countRating').checked;
  currentGameRecorded = false;
  currentGameId = newGameId();
  currentGameOpponentRating = botRatings[Number($('engineSkill').value)] || botRatings[0];
  game.reset();
  selected = null;
  legalTargets = [];
  lastMove = null;
  $('puzzleCard').classList.remove('solved');
  render();
  renderPuzzleCard();
  $('coachTip').textContent = 'New game! Try controlling the centre.';
  updateRatingMode();
  if (currentGameRated) {
    resetPositionEvaluation('Position estimate: hidden during rated practice.');
  } else {
    resetPositionEvaluation('Position estimate: checking with Stockfish…');
    requestEngine('evaluation');
  }
};

$('undo').onclick = () => {
  if (!game) return;
  if (game.history().length || resignedBy) {
    playSound('ui');
    removeCurrentGameRecord();
    cancelEngineTasks();
    resignedBy = null;
    if (botTimer) {
      clearTimeout(botTimer);
      botTimer = null;
    }

    if (puzzleMode === 'active' || puzzleMode === 'complete') {
      puzzleMode = 'active';
      game.load(puzzles[puzzleIndex].fen);
      $('puzzleCard').classList.remove('solved');
      renderPuzzleCard();
      $('status').textContent = puzzles[puzzleIndex].title + ' — try again.';
    } else if (puzzleMode === 'daily' || puzzleMode === 'daily-complete') {
      puzzleMode = 'daily';
      game.load(puzzles[0].fen);
      $('status').textContent = 'Daily lesson: find checkmate. One move is enough.';
    } else if (studyMode) {
      const setup = studyPositions[studyMode.lesson.name];
      if (setup) {
        game.load(setup.fen);
        studyMode.complete = false;
      }
    } else {
      if (game.history().length) game.undo();

      if (game.turn() === 'b' && game.history().length) {
        game.undo();
      }
    }

    selected = null;
    legalTargets = [];
    lastMove = null;
    render();
    updateRatingMode();
    if (puzzleMode === null && !resignedBy && !isRatedGameActive()) {
      resetPositionEvaluation('Position estimate: checking with Stockfish…');
      requestEngine('evaluation');
    }
  }
};

$('flip').onclick = () => {
  playSound('ui');
  flipped = !flipped;
  $('board').classList.add('flipping');
  render();
  setTimeout(() => $('board').classList.remove('flipping'), 220);
};

document.querySelectorAll('.coachPick').forEach(button => {
  button.onclick = () => {
    playSound('ui');
    coach = button.dataset.coach;
    const profile = coachProfiles[coach];

    document.querySelectorAll('.coachPick').forEach(item => {
      item.textContent = 'Select';
    });

    button.textContent = 'Selected ✓';
    $('coachName').textContent = profile.name;
    $('coachMessage').textContent = profile.message;

    const portrait = $('coachPortrait');
    portrait.className = 'coach-portrait ' + profile.className;
    portrait.src = profile.image;
    portrait.alt = profile.alt;
    portrait.classList.add('talking');
    setTimeout(() => portrait.classList.remove('talking'), 1200);
    hint();
  };
});

function showLessons(query = $('lessonSearch').value) {
  $('lessonList').innerHTML = '';

  const found = lessons.filter(lesson =>
    (
      lesson.name + ' ' +
      lesson.tag + ' ' +
      lesson.desc
    ).toLowerCase().includes(query.toLowerCase())
  );

  const pageCount = Math.max(1, Math.ceil(found.length / lessonsPerPage));
  lessonPage = Math.min(lessonPage, pageCount - 1);
  $('lessonPageLabel').textContent =
    'Page ' + (lessonPage + 1) + ' of ' + pageCount;
  $('previousLessons').disabled = lessonPage === 0;
  $('nextLessons').disabled = lessonPage >= pageCount - 1;

  if (!found.length) {
    $('lessonList').innerHTML =
      '<p class="lesson-empty">No lessons found.</p>';
    return;
  }

  const pageLessons = found.slice(
    lessonPage * lessonsPerPage,
    (lessonPage + 1) * lessonsPerPage
  );
  pageLessons.forEach(lesson => {
    const el = document.createElement('div');
    el.className = 'lesson';

    const title = document.createElement('strong');
    title.textContent = lesson.name;

    const tag = document.createElement('small');
    tag.textContent = lesson.tag;

    const desc = document.createElement('div');
    desc.className = 'mini';
    desc.style.marginTop = '5px';
    desc.textContent = lesson.desc;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button button-small button-green';
    button.textContent = 'Study this';

    button.onclick = () => {
      playSound('ui');
      startLessonStudy(lesson);
    };

    el.append(title, tag, desc, button);
    $('lessonList').append(el);
  });
}

function startLessonAt(index) {
  const lessonIndex = (index + lessons.length) % lessons.length;
  $('lessonSearch').value = '';
  lessonPage = Math.floor(lessonIndex / lessonsPerPage);
  showLessons('');
  startLessonStudy(lessons[lessonIndex]);
}

function stepLesson(direction) {
  const currentIndex = studyMode
    ? lessons.findIndex(lesson => lesson.name === studyMode.lesson.name)
    : direction < 0 ? 0 : -1;
  startLessonAt(currentIndex + direction);
}

function startLessonStudy(lesson) {
  if (!game) return;
  const setup = studyPositions[lesson.name];
  if (!setup || !game.load(setup.fen)) {
    $('status').textContent = 'Could not load the board for this lesson.';
    $('coachTip').textContent = 'Please choose another lesson or start a new game.';
    return;
  }

  cancelEngineTasks();
  if (botTimer) {
    clearTimeout(botTimer);
    botTimer = null;
  }
  puzzleMode = null;
  currentGameTrackable = false;
  currentGameRated = false;
  currentGameRecorded = false;
  currentGameId = newGameId();
  resignedBy = null;
  studyMode = {
    lesson,
    solution: setup.solution || null,
    checkMove: setup.checkMove || null,
    hint: setup.hint,
    complete: false
  };
  updateRatingMode();
  selected = null;
  legalTargets = [];
  lastMove = null;
  render();
  const hasObjective = Boolean(setup.solution || setup.checkMove);
  $('status').textContent = hasObjective
    ? lesson.name + ' — find the best move.'
    : lesson.name + ' — try the position on the board.';
  $('coachTip').textContent = 'Lesson: ' + setup.hint;
  $('coachMessage').textContent = setup.hint;
  resetPositionEvaluation(hasObjective
    ? 'Position estimate: solve the study to reveal it.'
    : 'Position estimate: checking with Stockfish…');
  if (!hasObjective) requestEngine('evaluation');
  $('board').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

$('lessonSearch').addEventListener('input', event => {
  lessonPage = 0;
  showLessons(event.target.value);
});

$('previousLessons').onclick = () => {
  lessonPage = Math.max(0, lessonPage - 1);
  showLessons();
};

$('nextLessons').onclick = () => {
  lessonPage += 1;
  showLessons();
};

$('quickNextLesson').onclick = () => stepLesson(1);
$('quickNextPuzzle').onclick = () => loadPuzzle(puzzleIndex + 1);

$('coachSearch').addEventListener('input', event => {
  const query = event.target.value.toLowerCase();

  document.querySelectorAll('.coach').forEach(item => {
    item.classList.toggle(
      'hide',
      !item.dataset.search.includes(query)
    );
  });
});

$('speakCoach').onclick = () => {
  const profile = coachProfiles[coach];
  $('coachMessage').textContent = profile.message;

  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    $('coachMessage').textContent = 'Spoken narration is not supported by this browser. You can still read this coach tip.';
    return;
  }

  window.speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance(profile.voice);
  speech.lang = 'en-US';
  speech.rate = .96;
  speech.onend = () => $('coachPortrait').classList.remove('talking');
  speech.onerror = () => $('coachPortrait').classList.remove('talking');
  window.speechSynthesis.speak(speech);

  const portrait = $('coachPortrait');
  portrait.classList.remove('talking');
  void portrait.offsetWidth;
  portrait.classList.add('talking');
};

function renderPuzzleCard() {
  const puzzle = puzzles[puzzleIndex];
  $('puzzleTag').textContent =
    'PUZZLE ' + (puzzleIndex + 1) + ' · ' + (puzzle.theme || 'TACTICS');
  $('puzzleTitle').textContent = puzzle.title;
  $('puzzleDescription').textContent = puzzle.description;
  $('startPuzzle').textContent =
    puzzleMode === 'complete'
      ? 'Next puzzle'
      : getStorage('nbaPuzzleSolved-' + puzzleIndex) === 'true'
      ? 'Play again'
      : 'Start puzzle';

  const dots = $('puzzleDots');
  dots.innerHTML = '';
  puzzles.forEach((_, index) => {
    const dot = document.createElement('span');
    dot.classList.toggle('active', index === puzzleIndex);
    if (getStorage('nbaPuzzleSolved-' + index) === 'true') {
      dot.classList.add('solved');
    }
    dot.setAttribute('aria-label', 'Puzzle ' + (index + 1));
    dots.append(dot);
  });
  $('puzzlePosition').textContent =
    (puzzleIndex + 1) + ' / ' + puzzles.length + ' · endless rotation';
}

function updateDailyLesson() {
  const completed = getStorage(dailyLessonKey) === 'true';
  $('lessonCount').textContent = completed ? 'Complete' : '1/1';
  $('dailyLesson').querySelector('.progress span').style.width =
    completed ? '100%' : '0%';
  $('startDailyLesson').textContent =
    completed ? 'Review checkmate lesson' : 'Start checkmate lesson';
}

function loadPuzzle(index) {
  if (!game) return;
  playSound('ui');
  cancelEngineTasks();
  if (botTimer) {
    clearTimeout(botTimer);
    botTimer = null;
  }

  puzzleIndex = (index + puzzles.length) % puzzles.length;
  const puzzle = puzzles[puzzleIndex];
  puzzleMode = 'active';
  currentGameTrackable = false;
  currentGameRated = false;
  currentGameRecorded = false;
  currentGameId = newGameId();
  studyMode = null;
  resignedBy = null;
  flipped = false;
  selected = null;
  legalTargets = [];
  lastMove = null;
  game.load(puzzle.fen);
  resetPositionEvaluation('Position estimate: paused during puzzle.');
  render();
  updateRatingMode();
  $('status').textContent = puzzle.title + ' — find the best move.';
  $('coachTip').textContent = puzzle.hint;
  $('puzzleCard').classList.remove('solved');
  renderPuzzleCard();
  $('board').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

$('startPuzzle').onclick = () => {
  loadPuzzle(puzzleMode === 'complete' ? puzzleIndex + 1 : puzzleIndex);
};

$('previousPuzzle').onclick = () => loadPuzzle(puzzleIndex - 1);
$('nextPuzzle').onclick = () => loadPuzzle(puzzleIndex + 1);

$('startDailyLesson').onclick = () => {
  if (!game) return;
  playSound('ui');
  cancelEngineTasks();
  if (botTimer) {
    clearTimeout(botTimer);
    botTimer = null;
  }

  puzzleMode = 'daily';
  currentGameTrackable = false;
  currentGameRated = false;
  currentGameRecorded = false;
  currentGameId = newGameId();
  studyMode = null;
  resignedBy = null;
  puzzleIndex = 0;
  flipped = false;
  selected = null;
  legalTargets = [];
  lastMove = null;
  game.load(puzzles[0].fen);
  updateRatingMode();
  resetPositionEvaluation('Position estimate: paused during daily lesson.');
  render();
  $('status').textContent =
    'Daily lesson: find checkmate. One move is enough.';
  $('coachTip').textContent =
    'Checkmate: the king is attacked and cannot escape.';
  updateDailyLesson();
  $('board').scrollIntoView({ behavior: 'smooth', block: 'center' });
};

showLessons();
renderPuzzleCard();
updateDailyLesson();
updateSoundButton();
$('countRating').checked = getStorage('nbaChessRatingMode') !== 'off';
currentGameId = newGameId();
currentGameRated = $('countRating').checked;
currentGameOpponentRating = botRatings[Number($('engineSkill').value)] || botRatings[0];
renderTrainingStats();
updateRatingMode();
render();
updateEngineControls();
if (game) initializeStockfish();
```




