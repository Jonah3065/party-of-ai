/**
 * Rule packs. The play loop calls getPack(session.rulesId) and never
 * hard-codes D&D outside the dnd5e pack. A future pack (Blade Runner RPG,
 * for example) should export the same shape as rules-dnd5e.js `pack`:
 * id, name, createRandomCharacter, createFromConcept, derive,
 * compactCharacter, resolveRoll, movementFeet.
 * Voice: characters store voice.engine. "system" uses speechSynthesis.
 * A later engine can register in voice.js without changing sessions.
 */

import { pack as dnd5e } from "./rules-dnd5e.js";

export const packs = {
  [dnd5e.id]: dnd5e,
};

export function listPacks() {
  return Object.values(packs);
}

export function getPack(id = "dnd5e") {
  return packs[id] || packs.dnd5e;
}
