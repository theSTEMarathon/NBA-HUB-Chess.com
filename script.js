
const PIECES = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
};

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
  }
];

let game = new Chess();
let selected = null;
let legalTargets = [];
let flipped = false;
let lastMove = null;
let coach = 'levy';
let botTimer = null;
let puzzleMode = null;
let puzzleIndex = 0;
let soundEnabled = localStorage.getItem('nbaChessSound') !== 'off';
let audioContext = null;
let stockfishWorker = null;
let engineReady = false;
let engineTask = null;
let queuedEngineTask = null;
const today = new Date();
const dailyLessonKey = 'nbaDailyLessonCompleted-' +
  [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');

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
    description: 'Find the strongest checkmate move.',
    fen: '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1',
    solution: { from: 'f7', to: 'g7' },
    success: 'Excellent! Qg7 is checkmate.',
    hint: 'Bring the queen closer to the king while your king protects her.'
  },
  {
    title: 'Win the rook',
    description: 'Use a knight to capture the loose rook.',
    fen: '7k/5r2/8/4N3/8/8/8/K7 w - - 0 1',
    solution: { from: 'e5', to: 'f7' },
    success: 'Great capture! The knight wins the rook.',
    hint: 'A knight moves in an L-shape. Which knight jump reaches f7?'
  }
];

const $ = id => document.getElementById(id);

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
  $('startAnalysis').disabled =
    !engineReady || Boolean(engineTask && engineTask.type === 'play') ||
    Boolean(queuedEngineTask);
  $('stopAnalysis').disabled =
    !engineTask || engineTask.type !== 'analysis';
}

function showEngineScore(task, type, value) {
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

function startEngineTask(task) {
  if (!engineReady || !stockfishWorker) {
    queuedEngineTask = task;
    return;
  }

  if (game.fen() !== task.fen) {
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
    task.type === 'play' ? 'Stockfish is choosing a move…' : 'Analyzing…';
  if (task.type === 'hint') {
    $('engineLine').textContent = 'Stockfish is looking for a useful move…';
  }
}

function requestEngine(type) {
  const depth = type === 'play'
    ? 7 + Number($('engineSkill').value)
    : type === 'hint' ? 12 : 15;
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
    $('engineStatus').textContent = 'Stockfish 16 ready';
    updateEngineControls();
    if (queuedEngineTask) {
      const task = queuedEngineTask;
      queuedEngineTask = null;
      startEngineTask(task);
    }
    return;
  }

  if (line.startsWith('info ') && engineTask && !engineTask.cancelled) {
    const score = line.match(/\bscore (cp|mate) (-?\d+)/);
    if (score) showEngineScore(engineTask, score[1], score[2]);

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
  if (task && !task.cancelled && game.fen() === task.fen) {
    const bestMove = line.split(/\s+/)[1];
    if (task.type === 'play' && puzzleMode === null && game.turn() === 'b') {
      applyEngineBestMove(task, bestMove);
      $('engineStatus').textContent = 'Stockfish 16 ready';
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
    stockfishWorker = new Worker('engine/stockfish-nnue-16-single.js');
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
  if (engineTask && stockfishWorker) {
    engineTask.cancelled = true;
    stockfishWorker.postMessage('stop');
  }
  updateEngineControls();
}

function render() {
  const board = $('board');
  board.innerHTML = '';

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
        ((lastMove || []).includes(square) ? ' last' : '');
      el.dataset.square = square;

      if (piece) {
        const span = document.createElement('span');
        span.className =
          'piece ' + (piece.color === 'w' ? 'white' : 'black');
        span.textContent = PIECES[piece.color][piece.type];
        el.append(span);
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

  $('turn').textContent = game.game_over()
    ? 'GAME OVER'
    : game.turn() === 'w'
      ? 'YOUR MOVE'
      : 'STOCKFISH THINKING';

  $('status').textContent =
    game.in_checkmate()
      ? 'Checkmate!'
      : game.in_draw()
        ? 'Draw game.'
        : game.in_check()
          ? 'Check! Your king is attacked.'
          : game.turn() === 'w'
            ? 'Your move. Check for threats!'
            : 'Stockfish is thinking...';

  $('moves').textContent = game.history().length
    ? game.history().join(' · ')
    : 'No moves yet';

  $('undo').disabled = game.history().length === 0;
  $('hint').disabled = game.game_over() || game.turn() !== 'w';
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

function tap(square) {
  if (game.game_over() || game.turn() !== 'w') return;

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

      if (!game.game_over()) {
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
  if (game.game_over() || game.turn() !== 'b' || puzzleMode !== null) return;
  requestEngine('play');
}

function hint() {
  const hints = {
    magnus: 'Improve your least active piece. A good move often makes your whole position better.',
    hikaru: 'Look for checks, captures and attacks. Scan forcing moves first!',
    levy: 'Pause for three seconds! What is your opponent attacking?'
  };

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

$('engineSkill').addEventListener('input', event => {
  const labels = ['Beginner', 'Easy', 'Casual', 'Club', 'Strong', 'Maximum'];
  const skill = Number(event.target.value);
  $('skillValue').textContent = labels[skill];
  if (engineReady && stockfishWorker) {
    stockfishWorker.postMessage('setoption name Skill Level value ' + skill);
  }
});

$('soundToggle').onclick = () => {
  soundEnabled = !soundEnabled;
  localStorage.setItem('nbaChessSound', soundEnabled ? 'on' : 'off');
  updateSoundButton();
  if (soundEnabled) playSound('ui');
};

$('newGame').onclick = () => {
  playSound('ui');
  cancelEngineTasks();
  if (botTimer) {
    clearTimeout(botTimer);
    botTimer = null;
  }
  puzzleMode = null;
  game.reset();
  selected = null;
  legalTargets = [];
  lastMove = null;
  $('puzzleCard').classList.remove('solved');
  render();
  renderPuzzleCard();
  $('coachTip').textContent = 'New game! Try controlling the centre.';
};

$('undo').onclick = () => {
  if (game.history().length) {
    playSound('ui');
    cancelEngineTasks();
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
      game.undo();

      if (game.turn() === 'b' && game.history().length) {
        game.undo();
      }
    }

    selected = null;
    legalTargets = [];
    lastMove = null;
    render();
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
    portrait.className = 'coachPortrait ' + profile.className;
    portrait.src = profile.image;
    portrait.alt = profile.alt;
    portrait.classList.add('talking');
    setTimeout(() => portrait.classList.remove('talking'), 1200);
    hint();
  };
});

function showLessons(query = '') {
  $('lessonList').innerHTML = '';

  const found = lessons.filter(lesson =>
    (
      lesson.name + ' ' +
      lesson.tag + ' ' +
      lesson.desc
    ).toLowerCase().includes(query.toLowerCase())
  );

  if (!found.length) {
    $('lessonList').innerHTML =
      '<p class="mini">No lessons found.</p>';
    return;
  }

  found.forEach(lesson => {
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
    button.className = 'btn';
    button.textContent = 'Study this';

    button.onclick = () => {
      playSound('ui');
      if (lesson.name === lessons[0].name) {
        $('startDailyLesson').click();
        return;
      }

      $('coachTip').textContent = 'Lesson: ' + lesson.tip;
      $('status').textContent = lesson.name + ' — ' + lesson.desc;
      $('coachMessage').textContent = lesson.tip;
      $('board').scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    el.append(title, tag, desc, button);
    $('lessonList').append(el);
  });
}

$('lessonSearch').addEventListener('input', event => {
  showLessons(event.target.value);
});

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
  $('puzzleTitle').textContent = puzzle.title;
  $('puzzleDescription').textContent = puzzle.description;
  $('startPuzzle').textContent =
    localStorage.getItem('nbaPuzzleSolved-' + puzzleIndex) === 'true'
      ? 'Play again'
      : 'Start puzzle';

  const dots = $('puzzleDots').querySelectorAll('span');
  dots.forEach((dot, index) => {
    dot.classList.toggle('active', index === puzzleIndex);
    dot.classList.toggle(
      'solved',
      localStorage.getItem('nbaPuzzleSolved-' + index) === 'true'
    );
  });
}

function updateDailyLesson() {
  const completed = localStorage.getItem(dailyLessonKey) === 'true';
  $('lessonCount').textContent = completed ? 'Complete' : '1/1';
  $('dailyLesson').querySelector('.progress span').style.width =
    completed ? '100%' : '0%';
  $('startDailyLesson').textContent =
    completed ? 'Review checkmate lesson' : 'Start checkmate lesson';
}

$('startPuzzle').onclick = () => {
  playSound('ui');
  cancelEngineTasks();
  if (botTimer) {
    clearTimeout(botTimer);
    botTimer = null;
  }

  if (puzzleMode === 'complete') {
    puzzleIndex = (puzzleIndex + 1) % puzzles.length;
  } else if (puzzleIndex >= puzzles.length) {
    puzzleIndex = 0;
  }

  const puzzle = puzzles[puzzleIndex];
  puzzleMode = 'active';
  flipped = false;
  selected = null;
  legalTargets = [];
  lastMove = null;
  game.load(puzzle.fen);
  render();
  $('status').textContent = puzzle.title + ' — find the best move.';
  $('coachTip').textContent = puzzle.hint;
  $('puzzleCard').classList.remove('solved');
  renderPuzzleCard();
  $('board').scrollIntoView({ behavior: 'smooth', block: 'center' });
};

$('startDailyLesson').onclick = () => {
  playSound('ui');
  cancelEngineTasks();
  if (botTimer) {
    clearTimeout(botTimer);
    botTimer = null;
  }

  puzzleMode = 'daily';
  puzzleIndex = 0;
  flipped = false;
  selected = null;
  legalTargets = [];
  lastMove = null;
  game.load(puzzles[0].fen);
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
render();
initializeStockfish();
