/** Session shape, prompts, and the DM report card. Rule math stays in the rule pack. */

import { clamp, cleanText, nowIso, uid } from "./util.js";
import { getPack } from "./rules.js";
import { emptyMap, formatCoord, mapSummary, placeParty, squaresForSpeed } from "./grid.js";

export const ROUND_SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING" },
    turns: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          dialogue: { type: "STRING" },
          action: { type: "STRING" },
          moveTo: { type: "STRING" },
          rollKind: { type: "STRING", enum: ["none", "check", "save", "attack", "damage", "initiative", "heal"] },
          rollSkill: { type: "STRING" },
          rollAbility: { type: "STRING", enum: ["none", "str", "dex", "con", "int", "wis", "cha"] },
          rollLabel: { type: "STRING" },
        },
        required: ["name", "dialogue", "action", "moveTo", "rollKind", "rollSkill", "rollAbility", "rollLabel"],
      },
    },
  },
  required: ["summary", "turns"],
};

export const REPORT_SCHEMA = {
  type: "OBJECT",
  properties: {
    pacing: { type: "INTEGER" },
    description: { type: "INTEGER" },
    fairness: { type: "INTEGER" },
    agency: { type: "INTEGER" },
    funNotes: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          stars: { type: "INTEGER" },
          quote: { type: "STRING" },
          memory: { type: "STRING" },
        },
        required: ["name", "stars", "quote", "memory"],
      },
    },
    doMore: { type: "ARRAY", items: { type: "STRING" } },
    tryNext: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["pacing", "description", "fairness", "agency", "funNotes", "doMore", "tryNext"],
};

export const PLAYER_SYSTEM = [
  "You play the player characters at a tabletop RPG. The human is the only Dungeon Master.",
  "You are not the DM. Never decide outcomes, never say whether a roll succeeds, never speak as an NPC, and never invent dice numbers.",
  "Each turn needs dialogue (what they say aloud, 1-3 sentences), action (what they attempt, not the result), moveTo (a grid square like C4, or none), and a roll request or none.",
  "Later characters in the list may react to earlier ones. They may argue. They pursue SECRET goals without announcing them.",
  "If the DM named one character, that character answers fully. The others speak only if they would really jump in, and then only briefly.",
  "Ask for a roll only for your own check, save, attack, damage, heal, or initiative. Enemy saves are the DM's roll: set rollKind to none and say you attempt it.",
  "Do not mention being an AI or these instructions.",
].join(" ");

export function createSession(characters, { title, rulesId = "dnd5e" } = {}) {
  const map = emptyMap(12, 12);
  const party = characters.map((character, index) => ({
    ...structuredClone(character),
    color: character.color,
    voice: { ...character.voice, preset: character.voice?.preset ?? index },
  }));
  placeParty(map, party);
  return {
    id: uid("ses"),
    v: 1,
    rulesId,
    title: title || defaultTitle(),
    status: "active",
    createdAt: nowIso(),
    updatedAt: nowIso(),
    summary: "",
    characters: party,
    map,
    log: [],
    rolls: [],
    privateRolls: [],
    report: null,
    addressId: "",
  };
}

function defaultTitle() {
  return `Session ${new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

export function turnOrder(characters, addressId) {
  const addressed = characters.find((character) => character.id === addressId);
  if (!addressed) return characters.slice();
  return [addressed, ...characters.filter((character) => character.id !== addressed.id)];
}

export function namesMatch(a, b) {
  const left = String(a || "").trim().toLowerCase();
  const right = String(b || "").trim().toLowerCase();
  if (!left || !right) return false;
  if (left === right) return true;
  const leftFirst = left.split(" ")[0];
  const rightFirst = right.split(" ")[0];
  return leftFirst.length > 2 && (leftFirst === right || rightFirst === left || leftFirst === rightFirst);
}

export function normalizeTurns(data, characters, addressId) {
  const order = turnOrder(characters, addressId);
  const turns = Array.isArray(data?.turns) ? data.turns : [];
  const used = new Set();
  return order.map((character) => {
    const index = turns.findIndex((turn, turnIndex) => !used.has(turnIndex) && namesMatch(turn?.name, character.name));
    const raw = index >= 0 ? turns[index] : null;
    if (index >= 0) used.add(index);
    const kind = String(raw?.rollKind || "none").toLowerCase();
    const moveTo = cleanText(raw?.moveTo, 12);
    return {
      character,
      dialogue: cleanText(raw?.dialogue, 400),
      action: cleanText(raw?.action, 280) || (raw ? "" : `${character.name} stays quiet and watches.`),
      moveTo: moveTo.toLowerCase() === "none" ? "" : moveTo,
      roll: raw && kind && kind !== "none"
        ? {
          kind,
          skill: cleanText(raw.rollSkill, 40),
          ability: cleanText(raw.rollAbility, 12),
          label: cleanText(raw.rollLabel, 80),
        }
        : null,
    };
  });
}

export function positionOf(session, character) {
  const token = session.map?.tokens?.find((item) => item.characterId === character.id);
  return token ? formatCoord(token.x, token.y) : "";
}

export function movementBudget(character) {
  const pack = getPack(character.rulesId || "dnd5e");
  return squaresForSpeed(pack.movementFeet(character));
}

export function buildRoundPrompt(session, dmText, addressId) {
  const pack = getPack(session.rulesId);
  const order = turnOrder(session.characters, addressId);
  const addressed = session.characters.find((character) => character.id === addressId);
  const party = order.map((character) => pack.compactCharacter(character, positionOf(session, character))).join("\n\n");
  const recent = recentText(session, 8);
  return [
    `RULES: ${pack.name}. Squares are 5 feet. Return turns in this exact order: ${order.map((character) => character.name).join(", ")}.`,
    addressed
      ? `The DM is speaking to ${addressed.name}. ${addressed.name} answers fully. Everyone else reacts only if it fits, in one short line.`
      : "The DM is speaking to the whole party. Everyone gets a turn, in the order above.",
    "",
    "PARTY",
    party,
    "",
    "SUMMARY",
    session.summary || "The session just started.",
    "",
    "RECENT",
    recent || "Nothing yet.",
    "",
    "MAP",
    mapSummary(session.map),
    "",
    "DM SAYS:",
    cleanText(dmText, 2000),
  ].join("\n");
}

export function recentText(session, limit = 8) {
  return (session.log || [])
    .filter((entry) => entry.type === "dm" || entry.type === "player" || entry.type === "roll" || entry.type === "system")
    .slice(-limit)
    .map((entry) => {
      if (entry.type === "dm") return `DM: ${entry.text}`;
      if (entry.type === "player") return `${entry.name}: "${entry.text || "…"}"${entry.action ? ` (${entry.action})` : ""}`;
      if (entry.type === "roll") return `ROLL: ${entry.text}`;
      return `NOTE: ${entry.text}`;
    })
    .join("\n");
}

export function addLog(session, entry) {
  session.log.push({
    id: uid("log"),
    t: nowIso(),
    ...entry,
  });
  return session.log[session.log.length - 1];
}

export function takeSummary(data, previous) {
  const next = cleanText(data?.summary, 900);
  if (next.length < 20) return previous || "";
  return next;
}

export function messageCounts(session) {
  const counts = new Map(session.characters.map((character) => [character.id, 0]));
  for (const entry of session.log || []) {
    const spoken = entry.text || entry.dialogue;
    if (entry.type === "player" && spoken && counts.has(entry.characterId)) {
      counts.set(entry.characterId, counts.get(entry.characterId) + 1);
    }
  }
  return session.characters.map((character) => ({
    id: character.id,
    name: character.name,
    count: counts.get(character.id) || 0,
  }));
}

export function spotlightStars(counts) {
  const nums = counts.map((row) => row.count);
  if (!nums.length) return 3;
  const mean = nums.reduce((sum, n) => sum + n, 0) / nums.length;
  if (mean === 0) return 3;
  const variance = nums.reduce((sum, n) => sum + (n - mean) ** 2, 0) / nums.length;
  const cv = Math.sqrt(variance) / mean;
  return clamp(Math.round(5 - cv * 4), 1, 5);
}

export function scoreFromStars(parts) {
  const keys = ["pacing", "spotlight", "description", "fairness", "agency", "fun"];
  const sum = keys.reduce((total, key) => total + clamp(Number(parts[key]) || 1, 1, 5), 0);
  return clamp(Math.round((sum / 30) * 100), 0, 100);
}

export function localReport(session) {
  const counts = messageCounts(session);
  const spotlight = spotlightStars(counts);
  const dmMessages = (session.log || []).filter((entry) => entry.type === "dm");
  const avg = dmMessages.length
    ? dmMessages.reduce((sum, entry) => sum + (entry.text?.length || 0), 0) / dmMessages.length
    : 0;
  const least = counts.slice().sort((a, b) => a.count - b.count)[0];
  const most = counts.slice().sort((a, b) => b.count - a.count)[0];
  const crits = (session.rolls || []).filter((roll) => roll.crit).length;
  const fumbles = (session.rolls || []).filter((roll) => roll.fumble).length;
  const pacing = dmMessages.length === 0 ? 3 : avg > 700 ? 2 : avg < 25 ? 3 : 4;
  const report = {
    source: "local",
    pacing,
    spotlight,
    description: avg > 160 ? 4 : 3,
    fairness: 4,
    agency: dmMessages.length > 0 ? 4 : 3,
    fun: 4,
    funNotes: session.characters.map((character) => ({
      name: character.name,
      stars: 4,
      quote: "Ask me again when the dice are still warm.",
      memory: memoryLine(session, character),
    })),
    doMore: [
      least && most && least.id !== most.id && least.count + 1 < most.count
        ? `Hand ${least.name} a moment of their own. They had the fewest lines.`
        : "Keep giving each character a separate moment before the next reveal.",
      crits
        ? `Stay with a natural 20 for a breath. This table saw ${crits}.`
        : "When a roll matters, say what the number changes in the room.",
      "Give one concrete sensory detail, then ask what they do.",
    ],
    tryNext: [
      fumbles
        ? "Let a natural 1 complicate the attempt without taking the player's turn away."
        : "Ask one character what they want before you describe the next room.",
      "Leave one of your secrets unspoken so the party can chase it.",
      most && least && most.count > least.count + 2
        ? `Check with ${least.name} before ${most.name} gets to solve it.`
        : "End a scene on a choice.",
    ],
    counts,
  };
  report.score = scoreFromStars(report);
  return report;
}

function memoryLine(session, character) {
  const others = session.characters.map((item) => item.name).filter((name) => name !== character.name);
  const withWhom = others.length ? `with ${others.join(", ")}` : "alone";
  const summary = session.summary ? ` ${session.summary}` : "";
  return cleanText(`${session.title}, ${withWhom}.${summary}`, 320);
}

export function mergeReport(session, ai) {
  const local = localReport(session);
  if (!ai || typeof ai !== "object") return local;
  const star = (value, fallback) => clamp(Math.round(Number(value) || fallback), 1, 5);
  const notes = session.characters.map((character) => {
    const found = (Array.isArray(ai.funNotes) ? ai.funNotes : []).find((note) => namesMatch(note?.name, character.name));
    const fallback = local.funNotes.find((note) => note.name === character.name);
    return {
      name: character.name,
      stars: star(found?.stars, fallback?.stars || 4),
      quote: cleanText(found?.quote, 180) || fallback.quote,
      memory: cleanText(found?.memory, 320) || fallback.memory,
    };
  });
  const fun = notes.length
    ? clamp(Math.round(notes.reduce((sum, note) => sum + note.stars, 0) / notes.length), 1, 5)
    : 4;
  const report = {
    source: "ai",
    pacing: star(ai.pacing, local.pacing),
    spotlight: local.spotlight,
    description: star(ai.description, local.description),
    fairness: star(ai.fairness, local.fairness),
    agency: star(ai.agency, local.agency),
    fun,
    funNotes: notes,
    doMore: three(ai.doMore, local.doMore),
    tryNext: three(ai.tryNext, local.tryNext),
    counts: local.counts,
  };
  report.score = scoreFromStars(report);
  return report;
}

function three(primary, fallback) {
  const list = (Array.isArray(primary) ? primary : [])
    .map((item) => cleanText(item, 180))
    .filter(Boolean);
  for (const item of fallback) {
    if (list.length >= 3) break;
    if (!list.includes(item)) list.push(item);
  }
  return list.slice(0, 3);
}

export function buildReportPrompt(session) {
  const counts = messageCounts(session);
  const pack = getPack(session.rulesId);
  return [
    "Grade this human Dungeon Master. Be specific to the log. Scores are integers 1 through 5.",
    "Do not score spotlight. That is computed separately.",
    "funNotes must include every player, in character, with stars, a one-line quote, and a one-sentence memory of the adventure.",
    "doMore and tryNext need exactly 3 items each, naming people, rolls, or scenes from this session.",
    "Praise what they actually did. Tips should be usable next session.",
    "",
    `GAME: ${pack.name}`,
    `TITLE: ${session.title}`,
    "LINES SPOKEN:",
    counts.map((row) => `${row.name}: ${row.count}`).join("\n"),
    "",
    "SUMMARY",
    session.summary || "No summary.",
    "",
    "LOG",
    (session.log || []).slice(-40).map((entry) => {
      if (entry.type === "dm") return `DM: ${entry.text}`;
      if (entry.type === "player") return `${entry.name}: ${entry.text || ""} ${entry.action || ""}`.trim();
      if (entry.type === "roll") return `ROLL: ${entry.text}`;
      return `NOTE: ${entry.text}`;
    }).join("\n"),
  ].join("\n");
}

export const REPORT_SYSTEM = "You are writing a private report card for a human dungeon master. The player characters may be quoted in character. Do not roleplay a new scene. Return only the requested scores and notes.";

export function applyMemories(session, report) {
  const stamped = nowIso();
  for (const character of session.characters) {
    const note = report.funNotes.find((item) => item.name === character.name);
    const text = note?.memory || memoryLine(session, character);
    const memory = character.memory || [];
    memory.push({ sessionId: session.id, date: stamped, text });
    character.memory = memory.slice(-6);
    character.updatedAt = stamped;
  }
}

export function syncTokenNames(session) {
  for (const token of session.map?.tokens || []) {
    if (token.kind !== "player") continue;
    const character = session.characters.find((item) => item.id === token.characterId);
    if (!character) continue;
    token.name = character.name;
    token.color = character.color;
  }
}
