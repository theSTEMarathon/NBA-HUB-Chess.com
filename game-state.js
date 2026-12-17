// Works out what is happening in a stored game. Used by the board and the admin page.

export const other = { w: 'b', b: 'w' };

export function clockName(minutes, increment) {
  if (!minutes) return 'No clock';
  return minutes + ' min' + (increment ? ' + ' + increment + ' sec a move' : '');
}

// Both players run this on the same stored moves and server times, so both
// always agree on the position, the clocks and the result.
export function judge(data, now) {
  const position = new window.Chess();
  const moves = [];
  const left = { w: data.minutes * 60000, b: data.minutes * 60000 };
  const names = { w: data.players.w.name, b: data.players.b.name };
  let last = data.startedAt;
  let over = null;
  const onlyKing = side => position.fen().split(' ')[0].replace(/[^a-z]/gi, '')
    .split('').filter(letter => (side === 'w') === (letter === letter.toUpperCase())).length === 1;
  const timeUp = side => onlyKing(other[side])
    ? { winner: null, text: names[side] + ' ran out of time, but ' + names[other[side]] + ' has only a king. Draw.' }
    : { winner: other[side], text: names[side] + ' ran out of time. ' + names[other[side]] + ' wins.' };

  const stored = Object.values(data.moves || {}).sort((a, b) => a.n - b.n);
  for (const move of stored) {
    const side = position.turn();
    // Each player's first move is free, so nobody loses time while the other gets ready.
    if (data.minutes && move.n >= 2) {
      left[side] -= move.at - last;
      if (left[side] <= 0) {
        left[side] = 0;
        over = timeUp(side);
        break;
      }
      left[side] += data.increment * 1000;
    }
    const done = position.move({ from: move.m.slice(0, 2), to: move.m.slice(2, 4), promotion: move.m[4] || 'q' });
    if (!done) {
      over = { winner: other[side], text: names[side] + ' sent a move that is not allowed. ' + names[other[side]] + ' wins.' };
      break;
    }
    moves.push(move.m);
    last = move.at;
    if (position.game_over()) {
      over = position.in_checkmate()
        ? { winner: side, text: 'Checkmate. ' + names[side] + ' wins.' }
        : { winner: null, text: position.in_stalemate() ? 'Stalemate. The game is a draw.' : 'The game is a draw.' };
      break;
    }
  }

  const turn = position.turn();
  const draw = data.draw || {};
  if (!over && data.resign) {
    const side = data.resign === data.players.w.uid ? 'w' : 'b';
    over = { winner: other[side], text: names[side] + ' resigned. ' + names[other[side]] + ' wins.' };
  }
  if (!over && draw.w && draw.w === draw.b) over = { winner: null, text: 'Draw agreed.' };
  if (!over && data.minutes && moves.length >= 2) {
    left[turn] -= now - last;
    // One extra second for a move that is still on its way here.
    if (left[turn] <= -1000) over = timeUp(turn);
  }
  return {
    moves,
    left,
    turn,
    over,
    offer: over ? null : ['w', 'b'].find(side => draw[side] === moves.length && moves.length > 0) || null
  };
}
