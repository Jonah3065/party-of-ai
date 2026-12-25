/** Square grid, letters across and numbers down. Pure logic, no DOM. */

export function indexToLetters(index) {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function lettersToIndex(letters) {
  let n = 0;
  const s = String(letters || "").toUpperCase();
  if (!/^[A-Z]+$/.test(s)) return -1;
  for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function formatCoord(x, y) {
  return `${indexToLetters(x)}${y + 1}`;
}

export function parseCoord(text, cols, rows) {
  if (text == null) return null;
  const match = String(text).trim().toUpperCase().match(/^([A-Z]+)\s*[-:]?\s*(\d+)$/);
  if (!match) return null;
  const x = lettersToIndex(match[1]);
  const y = Number(match[2]) - 1;
  if (x < 0 || y < 0 || x >= cols || y >= rows) return null;
  return { x, y };
}

export function keyOf(x, y) {
  return `${x},${y}`;
}

export function squaresForSpeed(feet) {
  return Math.max(0, Math.floor(Number(feet) / 5));
}

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/**
 * 8-direction BFS. Each step is one 5-foot square.
 * Diagonal moves do not cut corners through walls.
 * blocked includes walls and tokens the mover cannot pass through.
 */
export function findPath(cols, rows, walls, blocked, from, to) {
  const start = keyOf(from.x, from.y);
  const goal = keyOf(to.x, to.y);
  if (from.x === to.x && from.y === to.y) return [from];
  if (walls.has(goal) || blocked.has(goal)) return null;
  const seen = new Set([start]);
  const queue = [from];
  const prev = new Map();
  while (queue.length) {
    const cur = queue.shift();
    for (const [dx, dy] of DIRS) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const nk = keyOf(nx, ny);
      if (seen.has(nk)) continue;
      if (walls.has(nk) || (blocked.has(nk) && nk !== goal)) continue;
      if (dx !== 0 && dy !== 0) {
        if (walls.has(keyOf(cur.x + dx, cur.y)) || walls.has(keyOf(cur.x, cur.y + dy))) continue;
      }
      seen.add(nk);
      prev.set(nk, cur);
      const next = { x: nx, y: ny };
      if (nk === goal) {
        const path = [next];
        let walk = keyOf(cur.x, cur.y);
        let node = cur;
        while (walk !== start) {
          path.push(node);
          node = prev.get(walk);
          walk = keyOf(node.x, node.y);
        }
        path.push(from);
        path.reverse();
        return path;
      }
      queue.push(next);
    }
  }
  return null;
}

/** path includes the start cell. budget is squares (not counting start). */
export function moveAlong(path, budget) {
  if (!path?.length) return null;
  const steps = Math.max(0, budget | 0);
  const index = Math.min(path.length - 1, steps);
  return {
    cell: path[index],
    steps: index,
    reached: index === path.length - 1,
    needed: path.length - 1,
  };
}

export function nearestOpen(cols, rows, walls, blocked, goal) {
  if (!walls.has(keyOf(goal.x, goal.y)) && !blocked.has(keyOf(goal.x, goal.y))) return goal;
  const queue = [goal];
  const seen = new Set([keyOf(goal.x, goal.y)]);
  while (queue.length) {
    const cur = queue.shift();
    for (const [dx, dy] of DIRS) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const k = keyOf(nx, ny);
      if (seen.has(k)) continue;
      seen.add(k);
      if (!walls.has(k) && !blocked.has(k)) return { x: nx, y: ny };
      queue.push({ x: nx, y: ny });
    }
  }
  return null;
}

export function wallList(walls, cols, rows) {
  const byRow = [];
  for (let y = 0; y < rows; y++) {
    const xs = [];
    for (let x = 0; x < cols; x++) if (walls.has(keyOf(x, y))) xs.push(x);
    if (!xs.length) continue;
    const ranges = [];
    let start = xs[0];
    let prev = xs[0];
    for (let i = 1; i <= xs.length; i++) {
      const x = xs[i];
      if (x === prev + 1) {
        prev = x;
        continue;
      }
      ranges.push(start === prev ? indexToLetters(start) : `${indexToLetters(start)}-${indexToLetters(prev)}`);
      start = x;
      prev = x;
    }
    byRow.push(`${y + 1}: ${ranges.join(", ")}`);
  }
  return byRow;
}

export function emptyMap(cols = 12, rows = 12) {
  return {
    cols,
    rows,
    walls: [],
    tokens: [],
  };
}

export function wallSet(map) {
  return new Set(map.walls);
}

export function blockedSet(map, ignoreTokenId) {
  const set = new Set();
  for (const token of map.tokens) {
    if (token.id === ignoreTokenId) continue;
    set.add(keyOf(token.x, token.y));
  }
  return set;
}

/**
 * Move a token toward a coordinate, spending up to `budget` squares.
 * Mutates the token's x,y when a step is possible.
 */
export function requestMove(map, token, coordText, budget) {
  const goal = parseCoord(coordText, map.cols, map.rows);
  if (!goal) return { ok: false, reason: "bad-coord", text: "" };
  if (goal.x === token.x && goal.y === token.y) {
    return { ok: true, reason: "stay", text: "", cell: { x: token.x, y: token.y } };
  }
  const walls = wallSet(map);
  const blocked = blockedSet(map, token.id);
  let dest = goal;
  let redirected = false;
  if (walls.has(keyOf(goal.x, goal.y)) || blocked.has(keyOf(goal.x, goal.y))) {
    const open = nearestOpen(map.cols, map.rows, walls, blocked, goal);
    if (!open) return { ok: false, reason: "blocked", text: `${token.name} can't reach ${formatCoord(goal.x, goal.y)}.` };
    dest = open;
    redirected = true;
  }
  const path = findPath(map.cols, map.rows, walls, blocked, token, dest);
  if (!path) {
    return {
      ok: false,
      reason: "blocked",
      text: `${token.name} can't reach ${formatCoord(goal.x, goal.y)} from ${formatCoord(token.x, token.y)}.`,
    };
  }
  const step = moveAlong(path, budget);
  token.x = step.cell.x;
  token.y = step.cell.y;
  const here = formatCoord(token.x, token.y);
  const want = formatCoord(goal.x, goal.y);
  const feet = step.steps * 5;
  if (step.reached && !redirected) {
    return { ok: true, reason: "arrived", cell: step.cell, text: `${token.name} moves to ${here} (${feet} ft).` };
  }
  if (step.steps === 0) {
    return {
      ok: false,
      reason: "short",
      cell: step.cell,
      text: `${token.name} doesn't have the movement to reach ${want} (${budget * 5} ft left this turn).`,
    };
  }
  const why = redirected ? `${want} is blocked` : `${want} is ${step.needed * 5} ft away`;
  return {
    ok: true,
    reason: "partial",
    cell: step.cell,
    text: `${token.name} heads for ${want} and stops at ${here} (${feet} ft; ${why}).`,
  };
}

export function mapSummary(map) {
  const walls = wallSet(map);
  const lines = [
    `Grid ${map.cols}x${map.rows}, 5 ft squares. Columns ${indexToLetters(0)}–${indexToLetters(map.cols - 1)}, rows 1–${map.rows}. A1 is the top-left.`,
  ];
  const wallLines = wallList(walls, map.cols, map.rows);
  lines.push(wallLines.length ? `Walls (row: columns): ${wallLines.join("; ")}` : "Walls: none.");
  if (!map.tokens.length) lines.push("Tokens: none.");
  else {
    const bits = map.tokens.map((t) => `${t.name} (${t.kind}) @ ${formatCoord(t.x, t.y)}`);
    lines.push(`Tokens: ${bits.join("; ")}`);
  }
  return lines.join("\n");
}

export function placeParty(map, characters) {
  const tokens = map.tokens.filter((t) => t.kind !== "player");
  const y = Math.max(0, map.rows - 2);
  let x = Math.max(0, Math.floor((map.cols - characters.length) / 2));
  characters.forEach((character, index) => {
    let cx = (x + index) % map.cols;
    let cy = y + Math.floor((x + index) / map.cols);
    if (cy >= map.rows) cy = map.rows - 1;
    const occupied = new Set(tokens.map((t) => keyOf(t.x, t.y)));
    while (occupied.has(keyOf(cx, cy))) {
      cx += 1;
      if (cx >= map.cols) {
        cx = 0;
        cy = Math.max(0, cy - 1);
      }
    }
    tokens.push({
      id: `tok_${character.id}`,
      kind: "player",
      characterId: character.id,
      name: character.name,
      x: cx,
      y: cy,
      color: character.color,
    });
  });
  map.tokens = tokens;
}
