
const SVG_NS = 'http://www.w3.org/2000/svg';

// Piece drawings live in the hidden <svg> at the top of index.html.
function pieceElement(piece) {
  const icon = document.createElementNS(SVG_NS, 'svg');
  icon.setAttribute('viewBox', '0 0 40 40');
  icon.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', '#' + piece.color + piece.type);
  icon.append(use);
  return icon;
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

let game = new Chess();
let selected = null;
let legalTargets = [];
let flipped = false;
let lastMove = null;
let arrivingSquare = null;
let coach = 'levy';
let botTimer = null;
let puzzleMode = null;
let puzzleIndex = 0;
let lessonPage = 0;
const lessonsPerPage = 4;
let studyMode = null;
let resignedBy = null;
// A game between two people, or null when playing Stockfish. See chessTable below.
let match = null;
let currentGameTrackable = true;
let currentGameRated = false;
let currentGameRecorded = false;
let currentGameId = '';
let currentGameOpponentRating = 800;
let soundEnabled = localStorage.getItem('nbaChessSound') !== 'off';
let audioContext = null;
let stockfishWorker = null;
let engineReady = false;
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

function isRatedGameActive() {
  return currentGameTrackable && currentGameRated && !currentGameRecorded && !game.game_over() &&
    !resignedBy && puzzleMode === null && studyMode === null;
}

function newGameId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

function readTrainingGames() {
  const saved = localStorage.getItem(ratingStorageKey);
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

// The rating after each rated game, oldest first, beginning with the starting rating.
function ratingHistory(records = readTrainingGames()) {
  let rating = startingRating;
  const history = [{ rating, at: null }];
  records.forEach(record => {
    if (!record.rated) return;
    const opponentRating = Number(record.opponentRating) || botRatings[0];
    const expected = 1 / (1 + Math.pow(10, (opponentRating - rating) / 400));
    const score = record.result === 'win' ? 1 : record.result === 'draw' ? .5 : 0;
    rating = Math.max(100, Math.round(rating + 32 * (score - expected)));
    history.push({ rating, at: record.completedAt });
  });
  return history;
}

function currentEstimatedRating(records = readTrainingGames()) {
  return ratingHistory(records).pop().rating;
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
    moves: chessTable.moves,
    mate: game.in_checkmate(),
    completedAt: new Date().toISOString()
  });
  try {
    localStorage.setItem(ratingStorageKey, JSON.stringify(records));
  } catch (error) {
    console.error('Could not save chess stats:', error);
    $('lastRatingResult').textContent = 'Could not save stats in this browser.';
    return;
  }

  currentGameRecorded = true;
  renderTrainingStats();
  const outcome = result === 'win' ? 'Win' : result === 'draw' ? 'Draw' : 'Loss';
  if (rated) {
    const newRating = currentEstimatedRating(records);
    $('lastRatingResult').textContent =
      outcome + '. Estimated rating ' +
      (ratingDelta > 0 ? '+' : '') + ratingDelta + ', now ' + newRating + '.';
  } else {
    $('lastRatingResult').textContent =
      outcome + ' saved as practice; this game did not change your estimated rating.';
  }
}

function recordFinishedGame() {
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
  try {
    localStorage.setItem(ratingStorageKey, JSON.stringify(remaining));
  } catch (error) {
    console.error('Could not update chess stats after undo:', error);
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
    image: 'magnus-carlsen.webp',
    alt: 'Photo of Magnus Carlsen',
    message: 'Great chess grows from good plans. Improve your pieces before attacking.',
    voice: 'Great chess grows from good plans. Improve your pieces before attacking.'
  },
  hikaru: {
    name: 'Hikaru-style',
    className: 'hikaru',
    image: 'hikaru-nakamura.webp',
    alt: 'Photo of Hikaru Nakamura',
    message: 'Look for checks, captures and attacks. Fast pattern recognition wins games!',
    voice: 'Look for checks, captures and attacks. Fast pattern recognition wins games.'
  },
  levy: {
    name: 'Levy-style',
    className: 'levy',
    image: 'levy-rozman.webp',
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
    fen: 'k4r1q/pp3ppp/8/4N3/8/8/8/K7 w - - 0 1',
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
    solution: { from: 'e4', to: 'd5' },
    success: 'Bd5+ reveals the rook skewer. The king must move, leaving the queen exposed.',
    hint: 'Move the bishop off the e-file with check to uncover your rook.'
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
    fen: 'k4r1q/pp3ppp/8/4N3/8/8/8/K7 w - - 0 1',
    solution: { from: 'e5', to: 'g6' },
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
    solution: puzzles[4].solution,
    hint: puzzles[4].hint
  }
};

const $ = id => document.getElementById(id);

function updateSoundButton() {
  $('soundToggle').textContent =
    soundEnabled ? 'Sound on' : 'Sound off';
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
  const ratingLock = isRatedGameActive() || Boolean(match && !match.over);
  $('startAnalysis').disabled =
    !engineReady || Boolean(engineTask && engineTask.type === 'play') ||
    Boolean(queuedEngineTask) || Boolean(reganReview) || ratingLock;
  $('stopAnalysis').disabled =
    !engineTask || engineTask.type !== 'analysis';
  $('reviewGame').disabled =
    !engineReady || Boolean(reganReview) ||
    Boolean(engineTask && engineTask.type === 'play') ||
    Boolean(queuedEngineTask) || ratingLock;
  $('stopReview').disabled = !reganReview;
  $('hint').disabled =
    game.game_over() || Boolean(resignedBy) || game.turn() !== 'w' ||
    Boolean(reganReview) || ratingLock || Boolean(match);
  $('resign').disabled = match
    ? Boolean(match.over) || !match.sides.length
    : Boolean(game.game_over() || resignedBy);
  // Strength stays open until the first move of a rated game.
  const strengthLock = ratingLock && game.history().length > 0;
  $('engineSkill').disabled = strengthLock;
  document.querySelectorAll('.level-button').forEach(button => {
    button.disabled = strengthLock;
  });
  $('countRating').disabled = strengthLock;
}

function updateRatingMode() {
  const active = isRatedGameActive();
  $('enginePanel').dataset.ratingLock = String(active);
  $('board').closest('.play-card').dataset.ratingLock = String(active);
  $('ratingModeStatus').textContent = currentGameRated
    ? active
      ? 'Rated game active: Stockfish hints, analysis, and review are off until the game ends.'
      : 'This game is complete or unrated. The checkbox applies when you start a new game.'
    : 'Practice mode: Stockfish hints and analysis are available; this game will not change your rating.';
  if (active) {
    $('engineStatus').textContent = engineReady
      ? 'Rated game — Stockfish analysis is hidden.'
      : 'Loading Stockfish for the opponent…';
    $('engineLine').textContent = 'Rated games hide Stockfish evaluations and suggestions.';
    $('positionOutcome').textContent = 'Position estimate: hidden during rated practice.';
  } else if (currentGameRated && currentGameRecorded) {
    $('engineStatus').textContent = engineReady
      ? 'Rated game complete.'
      : 'Loading Stockfish…';
    $('engineLine').textContent = 'Analysis of this finished game will not change its recorded rating.';
    $('positionOutcome').textContent = 'Position estimate: hidden during the rated game.';
  } else if (currentGameTrackable && !currentGameRated) {
    $('engineStatus').textContent = engineReady
      ? 'Stockfish 16 ready'
      : 'Loading Stockfish…';
    $('engineLine').textContent = 'Play a move, ask for a hint, or analyze this position.';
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
    value = Math.sign(value || 1) * (10000 - Math.min(Math.abs(value), 100) * 100);
  }
  return turn === 'w' ? value : -value;
}

function resumeBotIfNeeded() {
  if (match || game.game_over() || resignedBy || game.turn() !== 'b' ||
      puzzleMode !== null ||
      (studyMode && studyMode.solution && !studyMode.complete) || botTimer) {
    return;
  }

  botTimer = setTimeout(() => {
    botTimer = null;
    botMove();
  }, 450);
}

function startReganReview() {
  const history = game.history({ verbose: true });
  const replay = new Chess();
  const positions = [];
  const reviewColor = match && match.sides.length === 1 ? match.sides[0] : 'w';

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

    if (move.color === reviewColor) {
      positions.push({
        before,
        after: replay.fen(),
        san: move.san
      });
    }
  });

  if (!positions.length) {
    $('reganStatus').textContent = 'Play at least one move before requesting a review.';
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
    bestScore: null,
    sign: reviewColor === 'w' ? 1 : -1
  };
  $('reganSummary').textContent = 'Reviewing ' + positions.length + ' of your moves…';
  updateEngineControls();
  startReganReviewSearch('best');
}

function startReganReviewSearch(stage) {
  if (!reganReview) return;
  const current = reganReview.positions[reganReview.index];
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

  const current = reganReview.positions[reganReview.index];
  const playedScore = scoreAsWhiteCentipawns(task.latestScore, task.turn);
  reganReview.losses.push({
    san: current.san,
    // Capped so that one missed checkmate does not swamp the average.
    centipawns: Math.min(1000, Math.max(0, (reganReview.bestScore - playedScore) * reganReview.sign))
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
  $('engineStatus').textContent = 'Stockfish 16 ready';
  $('reganSummary').textContent =
    reganReview.losses.length + ' of your moves checked. Average loss: ' +
    Math.round(average) + ' centipawns. Big mistakes: ' + largeErrors + '.';
  reganReview = null;
  updateEngineControls();
  resumeBotIfNeeded();
}

function startEngineTask(task) {
  if (!engineReady || !stockfishWorker) {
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
  stockfishWorker.postMessage('setoption name Skill Level value ' + $('engineSkill').value);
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

function requestEngine(type) {
  if (match) return;
  if (isRatedGameActive() && type !== 'play') {
    updateRatingMode();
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
    if (engineTask && engineTask.type !== 'play') {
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
    stockfishWorker.postMessage('setoption name Skill Level value ' + $('engineSkill').value);
    stockfishWorker.postMessage('isready');
    return;
  }

  if (line === 'readyok') {
    engineReady = true;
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
      if (san && engineTask.type !== 'play') {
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
    $('engineStatus').textContent = 'Stockfish 16 ready';
  }
  if (task && !task.cancelled && task.type === 'review') {
    finishReganReviewSearch(task);
  } else if (task && !task.cancelled && game.fen() === task.fen) {
    const bestMove = line.split(/\s+/)[1];
    if (task.type === 'play' && puzzleMode === null && game.turn() === 'b') {
      applyEngineBestMove(task, bestMove);
      if (game.game_over()) {
        $('engineStatus').textContent = 'Stockfish 16 ready';
      } else {
        requestEngine('evaluation');
      }
    } else if (task.type === 'hint') {
      const san = sanLineFromUci(task.fen, bestMove);
      $('engineLine').textContent = san
        ? 'Stockfish suggests ' + san + '. Follow the line above to see why.'
        : 'No hint is available in this position.';
      $('engineStatus').textContent = 'Hint ready';
      $('coachTip').textContent = san
        ? 'Stockfish hint: try ' + san + '.'
        : 'Stockfish has no legal move to suggest.';
    } else if (task.type === 'analysis') {
      $('engineStatus').textContent = 'Analysis complete';
    } else if (task.type === 'evaluation') {
      $('engineStatus').textContent = 'Stockfish 16 ready';
    }
  }

  if (queuedEngineTask) {
    const nextTask = queuedEngineTask;
    queuedEngineTask = null;
    startEngineTask(nextTask);
  }
}

function initializeStockfish() {
  if (stockfishWorker || typeof Worker === 'undefined') {
    if (typeof Worker === 'undefined') {
      $('engineStatus').textContent = 'Web Workers are not supported by this browser.';
    }
    return;
  }

  try {
    stockfishWorker = new Worker('stockfish-nnue-16-single.js');
    stockfishWorker.addEventListener('message', event => handleEngineMessage(event.data));
    stockfishWorker.addEventListener('error', () => {
      engineReady = false;
      $('engineStatus').textContent = 'Stockfish failed to load. Check the engine files and reload.';
      $('engineLine').textContent = 'The chessboard still works, but engine play and analysis are unavailable.';
      updateEngineControls();
    });
    stockfishWorker.postMessage('uci');
  } catch (error) {
    $('engineStatus').textContent = 'Could not start Stockfish: ' + error.message;
    $('engineLine').textContent = 'Check that you opened this page through a local web server.';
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
  if (engineTask && stockfishWorker) {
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
  const checkmate = game.in_checkmate();
  const checkedColor = game.in_check() ? game.turn() : null;
  const winnerColor = checkmate
    ? game.turn() === 'w' ? 'b' : 'w'
    : match ? match.over && match.over.winner
    : resignedBy ? resignedBy === 'w' ? 'b' : 'w' : null;
  const checkedSquare = checkedColor ? findKingSquare(checkedColor) : null;
  const winningSquare = winnerColor ? findKingSquare(winnerColor) : null;

  const files = flipped
    ? ['h','g','f','e','d','c','b','a']
    : ['a','b','c','d','e','f','g','h'];

  const ranks = flipped
    ? [1,2,3,4,5,6,7,8]
    : [8,7,6,5,4,3,2,1];

  for (const r of ranks) {
    for (const f of files) {
      const square = f + r;
      const piece = game.get(square);
      const el = document.createElement('button');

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
        if (square === arrivingSquare) span.classList.add('arriving');
        span.append(pieceElement(piece));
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
        const crownIcon = document.createElementNS(SVG_NS, 'svg');
        crownIcon.setAttribute('viewBox', '0 0 24 24');
        const crownPath = document.createElementNS(SVG_NS, 'path');
        crownPath.setAttribute('d', 'M4 18h16l1.5-10-5 3.5L12 5l-4.5 6.5-5-3.5z');
        crownIcon.append(crownPath);
        crown.append(crownIcon);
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
    ? 'Game over'
    : game.turn() === 'w'
      ? 'Your move'
      : 'Stockfish to move';

  $('status').textContent =
    resignedBy === 'w'
      ? 'You resigned. Stockfish wins.'
      : checkmate
        ? game.turn() === 'w' ? 'Checkmate — Stockfish wins!' : 'Checkmate — you win!'
      : game.in_draw()
        ? 'Draw game.'
        : checkedColor
          ? 'Check! Your king is attacked.'
          : game.turn() === 'w'
            ? 'Check for threats before you move.'
            : 'Stockfish is choosing a reply.';

  if (match) {
    renderMatchStatus(checkedColor);
  } else if (waitingForFriend()) {
    const searching = $('play').dataset.searching === 'true';
    const random = $('play').dataset.opponent === 'random';
    $('turn').textContent = searching ? 'Searching' : 'No game yet';
    $('status').textContent = !random
      ? 'Create a game, or join one with a code.'
      : searching
        ? 'The game starts as soon as someone joins.'
        : 'Pick a time, then find a player.';
  }
  renderMoves();
  arrivingSquare = null;

  $('undo').disabled = game.history().length === 0 && !resignedBy;
  updateEngineControls();
}

// True while the friend screen is open but no game has started.
const waitingForFriend = () => !match && ['friend', 'random'].includes($('play').dataset.opponent);

function renderMatchStatus(checkedColor) {
  const turn = game.turn();
  const mine = match.sides.length === 1 && match.sides[0] === turn;
  $('turn').textContent = match.over ? 'Game over' : mine ? 'Your move' : match.names[turn] + ' to move';
  $('status').textContent = match.over
    ? match.over.text
    : checkedColor
      ? mine ? 'Check! Your king is attacked.' : match.names[turn] + ' is in check.'
      : mine ? 'Check for threats before you move.'
        : match.kind === 'local' ? 'Pass the screen to ' + match.names[turn] + '.'
          : 'Waiting for ' + match.names[turn] + '.';
}

function renderMoves() {
  const history = game.history();
  const list = $('moves');
  list.replaceChildren();
  if (!history.length) {
    list.textContent = 'No moves yet';
    return;
  }
  for (let index = 0; index < history.length; index += 2) {
    const row = document.createElement('div');
    row.className = 'move-row';
    [index / 2 + 1 + '.', history[index], history[index + 1] || ''].forEach(text => {
      const cell = document.createElement('span');
      cell.textContent = text;
      row.append(cell);
    });
    list.append(row);
  }
  list.scrollTop = list.scrollHeight;
}

  function animateMove(from, to) {
    const fromSquare = $('board').querySelector(`[data-square="${from}"]`);
    const toSquare = $('board').querySelector(`[data-square="${to}"]`);
    const sourcePiece = fromSquare && fromSquare.querySelector('.piece');

    if (!sourcePiece || !toSquare) return;
    arrivingSquare = to;

    const sourceRect = fromSquare.getBoundingClientRect();
    const targetRect = toSquare.getBoundingClientRect();
    const flyingPiece = sourcePiece.cloneNode(true);

    flyingPiece.className = 'piece flying-piece';
    flyingPiece.style.left = sourceRect.left + 'px';
    flyingPiece.style.top = sourceRect.top + 'px';
    flyingPiece.style.width = sourceRect.width + 'px';
    flyingPiece.style.height = sourceRect.height + 'px';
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

function tap(square) {
  if (waitingForFriend()) return;
  const mover = match ? game.turn() : 'w';
  if (match && (match.over || !match.sides.includes(mover))) return;
  if (game.game_over() || resignedBy || game.turn() !== mover ||
      (studyMode && studyMode.solution && studyMode.complete)) return;

  const piece = game.get(square);

  if (selected && legalTargets.includes(square)) {
    const move = game.move({
      from: selected,
      to: square,
      promotion: 'q'
    });

    if (move) {
      lastMove = [move.from, move.to];
      selected = null;
      legalTargets = [];
      animateMove(move.from, move.to);
      render();

      if (studyMode && studyMode.solution && !studyMode.complete) {
        if (move.from === studyMode.solution.from &&
            move.to === studyMode.solution.to) {
          studyMode.complete = true;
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
          puzzleMode = 'daily-complete';
          playSound('mate');
          localStorage.setItem(dailyLessonKey, 'true');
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
        if (move.from === puzzle.solution.from && move.to === puzzle.solution.to) {
          puzzleMode = 'complete';
          playSound('solve');
          $('status').textContent = puzzle.success;
          $('coachTip').textContent = 'Puzzle solved: ' + puzzle.success;
          localStorage.setItem('nbaPuzzleSolved-' + puzzleIndex, 'true');
          $('puzzleCard').classList.add('solved');
          $('startPuzzle').textContent = 'Next puzzle';
        } else {
          playSound('error');
          game.undo();
          puzzleMode = 'active';
          selected = null;
          lastMove = null;
          render();
          $('status').textContent = 'Not quite. ' + puzzle.hint;
          $('coachTip').textContent = 'Try again: ' + puzzle.hint;
        }
        return;
      }

      playSound(
        game.in_checkmate() ? 'mate' :
          game.in_check() ? 'check' :
            move.captured ? 'capture' : 'move'
      );

      if (match) {
        match.onMove(move);
        return;
      }

      if (game.game_over()) {
        recordFinishedGame();
        updateRatingMode();
      }

      if (!game.game_over()) {
        botTimer = setTimeout(() => {
          botTimer = null;
          botMove();
        }, 450);
      }
      return;
    }
  }

  if (piece && piece.color === mover) {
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
  if (match || game.game_over() || resignedBy || game.turn() !== 'b' ||
      puzzleMode !== null ||
      (studyMode && studyMode.solution && !studyMode.complete)) return;
  requestEngine('play');
}

function hint() {
  const hints = {
    magnus: 'Improve your least active piece. A good move often makes your whole position better.',
    hikaru: 'Look for checks, captures and attacks. Scan forcing moves first!',
    levy: 'Pause for three seconds! What is your opponent attacking?'
  };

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

const engineSkillLabels = ['Beginner', 'Easy', 'Casual', 'Club', 'Strong', 'Maximum'];

function setEngineSkill(value) {
  const skill = Math.max(0, Math.min(engineSkillLabels.length - 1, Number(value)));
  $('engineSkill').value = skill;
  $('skillValue').textContent = engineSkillLabels[skill];
  document.querySelectorAll('.level-button').forEach(button => {
    const active = Number(button.dataset.skill) === skill;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  if (engineReady && stockfishWorker) {
    stockfishWorker.postMessage('setoption name Skill Level value ' + skill);
  }
  if (!game.history().length) currentGameOpponentRating = botRatings[skill];
  renderTrainingStats();
}

$('countRating').addEventListener('change', event => {
  localStorage.setItem('nbaChessRatingMode', event.target.checked ? 'on' : 'off');
  if (game.history().length || !currentGameTrackable || currentGameRecorded || resignedBy) return;
  currentGameRated = event.target.checked;
  updateRatingMode();
  if (!currentGameRated) requestEngine('evaluation');
});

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

$('resign').onclick = () => {
  if (match) {
    match.onResign();
    return;
  }
  if (game.game_over() || resignedBy) return;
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
  localStorage.setItem('nbaChessSound', soundEnabled ? 'on' : 'off');
  updateSoundButton();
  if (soundEnabled) playSound('ui');
};

$('newGame').onclick = () => {
  playSound('ui');
  chessTable.leaveMatch();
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
  resetPositionEvaluation('Position estimate: checking with Stockfish…');
  requestEngine('evaluation');
};

$('undo').onclick = () => {
  if (match) {
    if (match.kind !== 'local' || !game.undo()) return;
    playSound('ui');
    selected = null;
    legalTargets = [];
    lastMove = null;
    match.onUndo();
    render();
    return;
  }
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
    } else {
      studyMode = null;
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
    if (puzzleMode === null && !resignedBy) {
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
      item.closest('.coach').classList.remove('active');
    });

    button.textContent = 'Selected';
    button.closest('.coach').classList.add('active');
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
      '<p class="mini">No lessons found.</p>';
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
    desc.textContent = lesson.desc;

    const button = document.createElement('button');
    button.className = 'button button-small';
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
  const setup = studyPositions[lesson.name];
  if (!setup || !game.load(setup.fen)) {
    $('status').textContent = 'Could not load the board for this lesson.';
    $('coachTip').textContent = 'Please choose another lesson or start a new game.';
    return;
  }

  chessTable.leaveMatch();
  game.load(setup.fen);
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
    hint: setup.hint,
    complete: false
  };
  updateRatingMode();
  selected = null;
  legalTargets = [];
  lastMove = null;
  render();
  $('status').textContent = setup.solution
    ? lesson.name + ' — find the best move.'
    : lesson.name + ' — try the position on the board.';
  $('coachTip').textContent = 'Lesson: ' + setup.hint;
  $('coachMessage').textContent = setup.hint;
  resetPositionEvaluation(setup.solution
    ? 'Position estimate: solve the study to reveal it.'
    : 'Position estimate: checking with Stockfish…');
  if (!setup.solution) requestEngine('evaluation');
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
  window.speechSynthesis.speak(speech);

  const portrait = $('coachPortrait');
  portrait.classList.remove('talking');
  void portrait.offsetWidth;
  portrait.classList.add('talking');
};

function renderPuzzleCard() {
  const puzzle = puzzles[puzzleIndex];
  $('puzzleTag').textContent =
    'Puzzle ' + (puzzleIndex + 1) + ': ' + (puzzle.theme || 'Tactics');
  $('puzzleTitle').textContent = puzzle.title;
  $('puzzleDescription').textContent = puzzle.description;
  $('startPuzzle').textContent =
    puzzleMode === 'complete'
      ? 'Next puzzle'
      : localStorage.getItem('nbaPuzzleSolved-' + puzzleIndex) === 'true'
      ? 'Play again'
      : 'Start puzzle';

  const dots = $('puzzleDots');
  dots.innerHTML = '';
  puzzles.forEach((_, index) => {
    const dot = document.createElement('span');
    dot.classList.toggle('active', index === puzzleIndex);
    if (localStorage.getItem('nbaPuzzleSolved-' + index) === 'true') {
      dot.classList.add('solved');
    }
    dot.setAttribute('aria-label', 'Puzzle ' + (index + 1));
    dots.append(dot);
  });
  $('puzzlePosition').textContent =
    (puzzleIndex + 1) + ' of ' + puzzles.length;
}

function updateDailyLesson() {
  const completed = localStorage.getItem(dailyLessonKey) === 'true';
  $('lessonCount').textContent = completed ? 'Complete' : '1/1';
  $('dailyLesson').querySelector('.progress span').style.width =
    completed ? '100%' : '0%';
  $('startDailyLesson').textContent =
    completed ? 'Review checkmate lesson' : 'Start checkmate lesson';
}

function loadPuzzle(index) {
  playSound('ui');
  chessTable.leaveMatch();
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
  playSound('ui');
  chessTable.leaveMatch();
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

// What multiplayer.js uses to put a game between two people on the board.
const toUci = move => move.from + move.to + (move.promotion || '');

const chessTable = {
  get match() { return match; },
  get moves() { return game.history({ verbose: true }).map(toUci); },

  // sides: colours this screen may move. names: { w, b }.
  startMatch({ kind, sides, names, onMove, onResign, onUndo = () => {} }) {
    match = null;
    if (botTimer) {
      clearTimeout(botTimer);
      botTimer = null;
    }
    cancelEngineTasks();
    puzzleMode = null;
    studyMode = null;
    resignedBy = null;
    currentGameTrackable = false;
    currentGameRated = false;
    match = { kind, sides, names, onMove, onResign, onUndo, over: null };
    game.reset();
    selected = null;
    legalTargets = [];
    lastMove = null;
    flipped = sides.length === 1 && sides[0] === 'b';
    renderPuzzleCard();
    updateRatingMode();
    render();
  },

  // Bring the board to exactly this list of moves, animating if it is one ahead.
  setMoves(moves) {
    const current = chessTable.moves;
    const oneAhead = moves.length === current.length + 1 && current.every((move, index) => move === moves[index]);
    if (moves.length === current.length && current.every((move, index) => move === moves[index])) return;
    selected = null;
    legalTargets = [];
    if (!oneAhead) game.reset();
    let done = null;
    (oneAhead ? moves.slice(-1) : moves).forEach(move => {
      done = game.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] || 'q' });
    });
    lastMove = done ? [done.from, done.to] : null;
    if (oneAhead && done) {
      playSound(game.in_checkmate() ? 'mate' : game.in_check() ? 'check' : done.captured ? 'capture' : 'move');
      animateMove(done.from, done.to);
    }
    render();
  },

  setOver(over) {
    if (!match || (match.over && match.over.text) === (over && over.text)) return;
    match.over = over;
    selected = null;
    legalTargets = [];
    render();
  },

  setFlipped(value) {
    if (flipped === value) return;
    flipped = value;
    render();
  },

  refresh: () => render(),

  // Read by the highlight reel.
  trainingGames: () => readTrainingGames(),
  ratingHistory: () => ratingHistory(),
  levelName: rating => engineSkillLabels[botRatings.indexOf(rating)] || '',
  puzzlesSolved: () => puzzles.filter((_, index) => localStorage.getItem('nbaPuzzleSolved-' + index) === 'true').length,

  // Clear the table for a puzzle, a lesson or a Stockfish game.
  leaveMatch() {
    if (!match) return;
    match = null;
    flipped = false;
    game.reset();
    document.dispatchEvent(new CustomEvent('match:left'));
  }
};
window.chessTable = chessTable;

showLessons();
renderPuzzleCard();
updateDailyLesson();
updateSoundButton();
$('countRating').checked = localStorage.getItem('nbaChessRatingMode') !== 'off';
currentGameId = newGameId();
currentGameRated = $('countRating').checked;
currentGameOpponentRating = botRatings[Number($('engineSkill').value)] || botRatings[0];
renderTrainingStats();
updateRatingMode();
render();
updateEngineControls();
initializeStockfish();

// Christmas snow. Shows only on 25 December 2026 (Sri Lanka time).
(function () {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date());
  if (day !== '2026-12-25' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999';
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');

  // button:not(.sq) keeps snow from piling on every chess square
  const TARGETS = 'h1, h2, h3, button:not(.sq), input, select, summary, nav, #board, .lesson, .coach';
  const piles = new WeakMap();
  const floor = {};
  let surfaces = [], W, H;

  function pileFor(key, width, max) {
    const n = Math.ceil(width / 4);
    let p = piles.get(key);
    if (!p || p.h.length !== n) piles.set(key, p = { h: new Array(n).fill(0), max });
    return p;
  }

  function measure() {
    surfaces = [];
    document.querySelectorAll(TARGETS).forEach(el => {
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
  addEventListener('resize', resize);
  addEventListener('scroll', measure, { passive: true });
  setInterval(measure, 500);
  resize();

  const flake = y => ({ x: Math.random() * W, y, r: 1.5 + Math.random() * 2.5, v: .6 + Math.random() * 1.2 });
  const flakes = Array.from({ length: 180 }, () => flake(-Math.random() * H));

  function land(f, oldY) {
    for (const s of surfaces) {
      if (f.x < s.x || f.x >= s.x + s.w) continue;
      const h = s.pile.h;
      const i = Math.min(h.length - 1, Math.floor((f.x - s.x) / 4));
      const top = s.y - h[i];
      if (oldY <= top && f.y >= top) {
        for (let d = -2; d <= 2; d++) {
          if (i + d >= 0 && i + d < h.length) h[i + d] = Math.min(s.pile.max, h[i + d] + (3 - Math.abs(d)) * .5);
        }
        return true;
      }
    }
    return false;
  }

  (function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#eef6ff';
    ctx.shadowColor = '#6fa8dc';
    ctx.shadowBlur = 3;
    for (const s of surfaces) {
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      s.pile.h.forEach((v, i) => ctx.lineTo(s.x + i * 4 + 2, s.y - v));
      ctx.lineTo(s.x + s.w, s.y);
      ctx.fill();
    }
    flakes.forEach((f, k) => {
      const oldY = f.y;
      f.y += f.v;
      if (land(f, oldY) || f.y > H) { flakes[k] = flake(-10); return; }
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, 6.28);
      ctx.fill();
    });
    requestAnimationFrame(draw);
  })();
})();
