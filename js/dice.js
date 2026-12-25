/** Real dice. The model never invents these numbers. */

import { signed } from "./util.js";

/** Uniform integer from 1 to sides, using rejection sampling. */
export function cryptoRng(sides) {
  const n = sides | 0;
  if (n < 1) throw new Error("Die needs at least 1 side.");
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.getRandomValues) throw new Error("crypto.getRandomValues is not available.");
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / n) * n;
  let x = 0;
  do {
    cryptoObj.getRandomValues(buf);
    x = buf[0];
  } while (x >= limit);
  return (x % n) + 1;
}

export function rollDie(sides, rng = cryptoRng) {
  return rng(sides);
}

/**
 * @param {{n:number,sides:number,rerollBelow?:number}} group
 * rerollBelow: Great Weapon Fighting. A roll at or below this is rerolled once.
 */
export function rollGroup(group, rng = cryptoRng) {
  const values = [];
  const rerolled = [];
  for (let i = 0; i < group.n; i++) {
    let value = rng(group.sides);
    if (group.rerollBelow && value <= group.rerollBelow) {
      rerolled.push(value);
      value = rng(group.sides);
    }
    values.push(value);
  }
  return { sides: group.sides, values, rerolled };
}

export function diceText(groups) {
  return groups
    .map((g) => {
      const inside = g.values.join("+");
      return g.values.length === 1 ? `d${g.sides} (${inside})` : `${g.values.length}d${g.sides} (${inside})`;
    })
    .join(" + ");
}

/**
 * Build the on-screen result card.
 * faces are what the animator shows (kept dice, in order).
 */
export function buildResult({ who, groups, modifier = 0, label, note = "", kind = "roll" }) {
  const sum = groups.reduce((total, g) => total + g.values.reduce((a, b) => a + b, 0), 0);
  const total = sum + modifier;
  const d20s = groups.filter((g) => g.sides === 20 && g.values.length === 1);
  const natural = d20s.length === 1 ? d20s[0].values[0] : null;
  const crit = natural === 20;
  const fumble = natural === 1;
  const text = diceText(groups);
  const mod = signed(modifier);
  let headline = `${who} rolls ${text} ${mod} = ${total} — ${label}`;
  if (note) headline += ` (${note})`;
  return {
    who,
    groups,
    faces: groups.flatMap((g) => g.values.map((value) => ({ sides: g.sides, value }))),
    modifier,
    total,
    natural,
    crit,
    fumble,
    label,
    note,
    kind,
    headline,
    secret: false,
  };
}

/** d20, with advantage or disadvantage. mode: normal | advantage | disadvantage */
export function rollD20({ who, modifier = 0, label, mode = "normal", note = "", kind = "check", rng = cryptoRng, lucky = false }) {
  const first = rng(20);
  let natural = first;
  let dropped = null;
  let luckyFrom = null;
  if (mode === "advantage" || mode === "disadvantage") {
    const second = rng(20);
    if (mode === "advantage") {
      natural = Math.max(first, second);
      dropped = Math.min(first, second);
    } else {
      natural = Math.min(first, second);
      dropped = Math.max(first, second);
    }
  }
  if (lucky && natural === 1) {
    luckyFrom = 1;
    natural = rng(20);
  }
  const notes = [];
  if (mode === "advantage") notes.push(`advantage, dropped ${dropped}`);
  if (mode === "disadvantage") notes.push(`disadvantage, dropped ${dropped}`);
  if (luckyFrom != null) notes.push("Halfling Lucky");
  if (note) notes.push(note);
  const result = buildResult({
    who,
    groups: [{ sides: 20, values: [natural], rerolled: [] }],
    modifier,
    label,
    note: notes.join("; "),
    kind,
  });
  result.mode = mode;
  result.dropped = dropped;
  result.luckyFrom = luckyFrom;
  if (mode !== "normal") {
    result.faces = [
      { sides: 20, value: natural },
      { sides: 20, value: dropped },
    ];
  }
  return result;
}

export function parseDamage(expr) {
  const match = String(expr || "").match(/(\d+)\s*d\s*(\d+)/i);
  if (!match) return { n: 1, sides: 4 };
  return { n: Number(match[1]), sides: Number(match[2]) };
}

/** DM tray and any fixed formula. */
export function rollPool({ who = "DM", sides = 20, count = 1, modifier = 0, mode = "normal", label = "Roll", secret = false, rng = cryptoRng }) {
  const n = Math.max(1, Math.min(40, count | 0));
  const die = [4, 6, 8, 10, 12, 20, 100].includes(sides) ? sides : 20;
  if ((mode === "advantage" || mode === "disadvantage") && die === 20 && n === 1) {
    const result = rollD20({ who, modifier, label, mode, kind: "dm", rng });
    result.secret = secret;
    return result;
  }
  const group = rollGroup({ n, sides: die }, rng);
  const result = buildResult({
    who,
    groups: [group],
    modifier,
    label,
    kind: "dm",
  });
  result.mode = "normal";
  result.secret = secret;
  return result;
}
