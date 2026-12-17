// Turns saved games into the numbers shown in the highlight reel.
// Games live in this browser: Stockfish games are saved by script.js,
// and online games against friends are saved here.

const FRIEND_GAMES = 'nbaChessFriendGames';

function readFriendGames() {
  try {
    const saved = JSON.parse(localStorage.getItem(FRIEND_GAMES) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch (error) {
    console.error('Could not read saved friend games:', error);
    return [];
  }
}

export function rememberFriendGame(game) {
  const games = readFriendGames();
  if (games.some(saved => saved.id === game.id)) return;
  games.push(game);
  try {
    localStorage.setItem(FRIEND_GAMES, JSON.stringify(games));
  } catch (error) {
    console.error('Could not save the friend game:', error);
  }
}

/** Every finished game in this browser, oldest first, in one shape. */
export function readGames(table = window.chessTable) {
  const stockfish = table.trainingGames().map(game => ({
    ...game,
    side: 'w',
    moves: game.moves || [],
    opponent: [table.levelName(game.opponentRating), 'Stockfish'].filter(Boolean).join(' ')
  }));
  return [...stockfish, ...readFriendGames()]
    .sort((a, b) => String(a.completedAt).localeCompare(String(b.completedAt)));
}

export const pieceNames = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

const openingNames = {
  w: { e2e4: 'King’s pawn', d2d4: 'Queen’s pawn', c2c4: 'English', g1f3: 'Réti' },
  b: { c7c5: 'Sicilian', e7e6: 'French', c7c6: 'Caro-Kann', e7e5: 'Open game', d7d5: 'Closed game', g8f6: 'Indian' }
};

const files = 'abcdefgh';

export function startPosition() {
  const board = {};
  [...'rnbqkbnr'].forEach((piece, index) => {
    board[files[index] + '1'] = 'w' + piece;
    board[files[index] + '2'] = 'wp';
    board[files[index] + '7'] = 'bp';
    board[files[index] + '8'] = 'b' + piece;
  });
  return board;
}

/** Plays a legal move such as "e2e4" on a board object and says what happened. */
export function playMove(board, move) {
  const from = move.slice(0, 2);
  const to = move.slice(2, 4);
  const piece = board[from];
  let captured = board[to] || null;
  let rook = null;
  delete board[from];
  if (piece[1] === 'p' && from[0] !== to[0] && !captured) {
    const passed = to[0] + from[1];
    captured = board[passed];
    delete board[passed];
  }
  if (piece[1] === 'k' && Math.abs(files.indexOf(from[0]) - files.indexOf(to[0])) === 2) {
    const kingside = to[0] === 'g';
    rook = { from: (kingside ? 'h' : 'a') + from[1], to: (kingside ? 'f' : 'd') + from[1] };
    board[rook.to] = board[rook.from];
    delete board[rook.from];
  }
  board[to] = move[4] ? piece[0] + move[4] : piece;
  return { from, to, piece, captured, rook };
}

const top = counts => Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] || null;
const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');

// Each style compares one habit with what is usual. The habit furthest above usual wins.
function findStyle(totals) {
  const { moves, games } = totals;
  if (!moves) return null;
  const share = count => Math.round(100 * count / moves);
  const { p = 0, n = 0, b = 0, r = 0, q = 0 } = totals.pieces;
  return [
    { name: 'The Sharpshooter', score: totals.captures / moves / .2, why: 'You take a piece on ' + share(totals.captures) + '% of your moves.' },
    { name: 'The Showstopper', score: q / moves / .15, why: 'Your queen makes ' + share(q) + '% of your moves.' },
    { name: 'The Point Guard', score: (n + b) / moves / .34, why: 'Your knights and bishops make ' + share(n + b) + '% of your moves.' },
    { name: 'The Wall', score: p / moves / .34, why: 'Your pawns make ' + share(p) + '% of your moves.' },
    { name: 'The Power Forward', score: r / moves / .14, why: 'Your rooks make ' + share(r) + '% of your moves.' },
    { name: 'The Rim Protector', score: totals.castled / games / .75, why: 'You castled your king to safety in ' + totals.castled + ' of ' + plural(games, 'game') + '.' },
    { name: 'The Closer', score: totals.quickMates / games / .4, why: plural(totals.quickMates, 'checkmate') + ' in 20 moves or fewer.' }
  ].sort((a, b) => b.score - a.score)[0];
}

/** since: a time in milliseconds, or 0 for everything. ratings: from ratingHistory(). */
export function summarize(games, { since = 0, ratings = [] } = {}) {
  const inPeriod = time => !since || (time && new Date(time).getTime() >= since);
  const played = games.filter(game => inPeriod(game.completedAt));
  const count = result => played.filter(game => game.result === result).length;

  let run = 0;
  let bestRun = 0;
  played.forEach(game => {
    run = game.result === 'win' ? run + 1 : 0;
    bestRun = Math.max(bestRun, run);
  });

  const squares = {};
  const pieces = {};
  const first = { w: {}, b: {} };
  const sides = { w: 0, b: 0 };
  const totals = { moves: 0, captures: 0, castled: 0, quickMates: 0, games: 0, pieces };
  const detailed = played.filter(game => game.moves.length > 0);
  detailed.forEach(game => {
    const board = startPosition();
    totals.games += 1;
    game.moves.forEach((move, ply) => {
      const done = playMove(board, move);
      if ((ply % 2 === 0) !== (game.side === 'w')) return;
      totals.moves += 1;
      pieces[done.piece[1]] = (pieces[done.piece[1]] || 0) + 1;
      squares[done.to] = (squares[done.to] || 0) + 1;
      if (done.captured) totals.captures += 1;
      if (done.rook) totals.castled += 1;
      if (ply < 2) {
        sides[game.side] += 1;
        first[game.side][move] = (first[game.side][move] || 0) + 1;
      }
    });
    if (game.result === 'win' && game.mate && game.moves.length <= 40) totals.quickMates += 1;
  });

  const side = sides.w ? 'w' : 'b';
  const opening = top(first[side]);
  const mvp = top(pieces);
  const square = top(squares);
  const mates = detailed.filter(game => game.result === 'win' && game.mate)
    .sort((a, b) => (b.opponentRating || 0) - (a.opponentRating || 0) || a.moves.length - b.moves.length);
  const longest = [...detailed].sort((a, b) => b.moves.length - a.moves.length)[0];
  const replay = mates[0] || longest || null;

  // The rating just before the period, then every change inside it.
  const firstInside = ratings.findIndex(point => point.at && inPeriod(point.at));
  const rating = !since ? ratings : firstInside < 0 ? [] : ratings.slice(Math.max(0, firstInside - 1));

  return {
    games: played.length,
    wins: count('win'),
    draws: count('draw'),
    losses: count('loss'),
    bestRun,
    moves: totals.moves,
    captures: totals.captures,
    ratings: rating.map(point => point.rating),
    squares,
    square: square && { name: square[0], count: square[1] },
    mvp: mvp && { type: mvp[0], count: mvp[1] },
    // Only pawns and knights can move first, and knights start on the back rank.
    opening: opening && { move: opening[0], label: (/[18]/.test(opening[0][1]) ? 'N' : '') + opening[0].slice(2), count: opening[1], of: sides[side], side, name: openingNames[side][opening[0]] || '' },
    replay: replay && { moves: replay.moves, side: replay.side, opponent: replay.opponent, mate: Boolean(mates.length), length: Math.ceil(replay.moves.length / 2) },
    style: findStyle(totals)
  };
}

/* ---------- sample reel ---------- */

// Famous short games, shown only when someone has not finished a game yet.
const sampleGames = [
  ['win', 1600, 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#'],
  ['loss', 800, 'f3 e5 g4 Qh4#'],
  ['win', 1050, 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#'],
  ['win', 1300, 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Qd3 e5 dxe5 Qa5+ Bd2 Qxe5 O-O-O Nxe4 Qd8+ Kxd8 Bg5+ Kc7 Bd8#'],
  ['draw', 1300, 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8'],
  ['win', 800, 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#']
];

export function sample() {
  const games = sampleGames.map(([result, opponentRating, line], index) => {
    const position = new window.Chess();
    const moves = line.split(' ').map(san => {
      const move = position.move(san);
      return move.from + move.to + (move.promotion || '');
    });
    return {
      result, opponentRating, moves, side: 'w', mate: result === 'win',
      opponent: window.chessTable.levelName(opponentRating) + ' Stockfish',
      completedAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString()
    };
  });
  const ratings = [600, 624, 616, 645, 681, 676, 702].map(rating => ({ rating, at: games[0].completedAt }));
  return summarize(games, { ratings });
}
