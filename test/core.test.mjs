import assert from "node:assert/strict";
import test from "node:test";
import { abilityMod, createCharacter, derive, rerollPersonality, resolveRoll } from "../js/rules-dnd5e.js";
import { findPath, formatCoord, keyOf, moveAlong, parseCoord, requestMove, emptyMap } from "../js/grid.js";
import { buildRoundPrompt, localReport, messageCounts, normalizeTurns, scoreFromStars, spotlightStars, turnOrder } from "../js/session.js";
import { createSession } from "../js/session.js";
import { rollD20 } from "../js/dice.js";

test("ability modifiers follow the 5e table", () => {
  assert.equal(abilityMod(10), 0);
  assert.equal(abilityMod(11), 0);
  assert.equal(abilityMod(8), -1);
  assert.equal(abilityMod(16), 3);
  assert.equal(abilityMod(1), -5);
});

test("Grimm's athletics roll is computed from the sheet", () => {
  const grimm = createCharacter({
    name: "Grimm Ironfoot",
    raceId: "hill-dwarf",
    classId: "fighter",
    backgroundId: "soldier",
    kitIndex: 0,
    rolls: [16, 14, 13, 12, 10, 8],
    voicePreset: 0,
  }, () => 1);
  const sheet = derive(grimm);
  assert.equal(sheet.mods.str, 3);
  assert.equal(sheet.ac, 19);
  assert.equal(sheet.speed, 25);
  assert.equal(grimm.hp.max, 14);
  assert.ok(grimm.skills.includes("athletics"));
  const result = resolveRoll(grimm, { kind: "check", skill: "athletics", ability: "str", label: "", modifier: 99 }, () => 14);
  assert.equal(result.headline, "Grimm Ironfoot rolls d20 (14) + 5 = 19 — Athletics");
  assert.equal(result.total, 19);
  assert.equal(result.crit, false);
});

test("natural 20 and natural 1 are flagged, and Halfling Lucky rerolls a 1", () => {
  const human = createCharacter({
    name: "Ada",
    raceId: "human",
    classId: "fighter",
    backgroundId: "soldier",
    kitIndex: 0,
    rolls: [16, 14, 13, 12, 10, 8],
    voicePreset: 0,
  }, () => 1);
  const crit = resolveRoll(human, { kind: "initiative" }, () => 20);
  assert.equal(crit.crit, true);
  assert.equal(crit.fumble, false);
  const miss = resolveRoll(human, { kind: "initiative" }, () => 1);
  assert.equal(miss.fumble, true);
  const pip = createCharacter({
    name: "Pippa Tealeaf",
    raceId: "lightfoot-halfling",
    classId: "rogue",
    backgroundId: "criminal",
    rolls: [16, 14, 13, 12, 10, 8],
    voicePreset: 1,
  }, () => 1);
  const values = [1, 14];
  let i = 0;
  const lucky = resolveRoll(pip, { kind: "check", skill: "stealth", label: "" }, () => values[Math.min(i++, values.length - 1)]);
  assert.equal(lucky.fumble, false);
  assert.equal(lucky.natural, 14);
  assert.equal(lucky.luckyFrom, 1);
  assert.match(lucky.headline, /Halfling Lucky/);
});

test("personality reroll keeps the mechanical sheet", () => {
  const before = createCharacter({
    name: "Mirae",
    raceId: "high-elf",
    classId: "wizard",
    backgroundId: "sage",
    rolls: [15, 14, 13, 12, 10, 8],
    voicePreset: 2,
  }, () => 1);
  const after = rerollPersonality(before, () => 2);
  assert.equal(after.name, before.name);
  assert.equal(after.classId, before.classId);
  assert.deepEqual(after.abilities, before.abilities);
  assert.equal(after.weapon.name, before.weapon.name);
  assert.notEqual(after.trait, before.trait);
});

test("grid coordinates, walls, and movement budget", () => {
  assert.equal(formatCoord(0, 0), "A1");
  assert.equal(formatCoord(2, 3), "C4");
  assert.equal(formatCoord(25, 0), "Z1");
  assert.equal(formatCoord(26, 0), "AA1");
  assert.deepEqual(parseCoord("c4", 12, 12), { x: 2, y: 3 });
  assert.equal(parseCoord("Z9", 12, 12), null);

  const straight = findPath(5, 5, new Set(), new Set(), { x: 0, y: 0 }, { x: 2, y: 0 });
  assert.equal(straight.length, 3);
  assert.deepEqual(moveAlong(straight, 1).cell, { x: 1, y: 0 });
  assert.equal(moveAlong(straight, 1).reached, false);

  const around = findPath(5, 5, new Set([keyOf(1, 0)]), new Set(), { x: 0, y: 0 }, { x: 2, y: 0 });
  assert.ok(around);
  assert.ok(around.every((cell) => !(cell.x === 1 && cell.y === 0)));
  assert.deepEqual(around.at(-1), { x: 2, y: 0 });

  const cut = findPath(3, 3, new Set([keyOf(1, 0), keyOf(0, 1)]), new Set(), { x: 0, y: 0 }, { x: 1, y: 1 });
  assert.equal(cut, null);

  const map = emptyMap(6, 6);
  map.walls.push("1,0");
  map.tokens.push({ id: "t", kind: "player", name: "Grimm", x: 0, y: 0, color: "#000" });
  const moved = requestMove(map, map.tokens[0], "C1", 1);
  assert.equal(moved.reason, "partial");
  assert.deepEqual({ x: map.tokens[0].x, y: map.tokens[0].y }, { x: 0, y: 1 });
  assert.match(moved.text, /stops at/);
});

test("one prompt carries the whole party, the map, and no invented modifier", () => {
  const party = ["Ada", "Bram", "Cael", "Dara"].map((name, index) => createCharacter({
    name,
    raceId: index === 1 ? "hill-dwarf" : "human",
    classId: "fighter",
    backgroundId: "soldier",
    kitIndex: 0,
    rolls: [16, 14, 13, 12, 10, 8],
    voicePreset: index,
    color: "#c45c26",
  }, () => 1));
  const session = createSession(party);
  session.summary = "The door is shut.";
  session.log.push({ type: "dm", text: "You stand in the rain." });
  const prompt = buildRoundPrompt(session, "The lock clicks.", party[1].id);
  assert.match(prompt, /Bram/);
  assert.match(prompt, /SECRET/);
  assert.match(prompt, /Tokens:/);
  assert.match(prompt, /Bram, Ada, Cael, Dara|Ada, Bram/);
  assert.ok(prompt.length < 14000);
  assert.equal(prompt.includes("AIza"), false);
  const order = turnOrder(party, party[1].id).map((character) => character.name);
  assert.equal(order[0], "Bram");
});

test("turns come back in party order and missing players still get a beat", () => {
  const characters = [
    { id: "a", name: "Ada Hale" },
    { id: "b", name: "Bram Stonevat" },
  ];
  const turns = normalizeTurns({
    summary: "Rain on the gate.",
    turns: [
      { name: "Bram", dialogue: "After you.", action: "Steps aside.", moveTo: "none", rollKind: "none", rollSkill: "none", rollAbility: "none", rollLabel: "" },
      { name: "Ada Hale", dialogue: "I have it.", action: "Tries the lock.", moveTo: "C4", rollKind: "check", rollSkill: "sleight of hand", rollAbility: "dex", rollLabel: "lock" },
    ],
  }, characters, "b");
  assert.equal(turns[0].character.name, "Bram Stonevat");
  assert.equal(turns[0].moveTo, "");
  assert.equal(turns[1].roll.kind, "check");
  assert.equal(turns[1].moveTo, "C4");
  const missing = normalizeTurns({ turns: [] }, characters, "");
  assert.match(missing[0].action, /stays quiet/);
  assert.match(missing[1].action, /stays quiet/);
});

test("spotlight uses message counts and the score is out of 100", () => {
  const even = {
    title: "Gate",
    summary: "",
    characters: [{ id: "a", name: "Ada" }, { id: "b", name: "Bram" }],
    log: [
      { type: "player", characterId: "a", name: "Ada", dialogue: "Hello." },
      { type: "player", characterId: "b", name: "Bram", dialogue: "Hello." },
      { type: "dm", text: "The rain keeps on, cold and thin, and the lock waits." },
    ],
    rolls: [],
  };
  assert.equal(spotlightStars(messageCounts(even)), 5);
  const uneven = {
    ...even,
    log: [
      ...Array.from({ length: 10 }, () => ({ type: "player", characterId: "a", name: "Ada", dialogue: "Again." })),
      { type: "dm", text: "Still raining, and nobody else has spoken yet at all." },
    ],
  };
  assert.equal(spotlightStars(messageCounts(uneven)), 1);
  const report = localReport(uneven);
  assert.equal(report.spotlight, 1);
  assert.ok(report.score >= 0 && report.score <= 100);
  assert.equal(report.doMore.length, 3);
  assert.equal(report.tryNext.length, 3);
  assert.equal(scoreFromStars({ pacing: 5, spotlight: 5, description: 5, fairness: 5, agency: 5, fun: 5 }), 100);
});

test("a d20 result uses the kept face", () => {
  const roll = rollD20({ who: "DM", modifier: 2, label: "Perception", mode: "advantage", rng: sequence(18, 7) });
  assert.equal(roll.natural, 18);
  assert.equal(roll.dropped, 7);
  assert.match(roll.headline, /d20 \(18\) \+ 2 = 20 — Perception/);
  assert.match(roll.headline, /advantage, dropped 7/);
});

function sequence(...values) {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)];
}
