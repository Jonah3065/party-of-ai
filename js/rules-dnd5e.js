/**
 * D&D 5e rule pack, level 1, SRD 5.1 mechanics only.
 * Add another system by copying this file's pack shape and registering it in rules.js.
 * Future voice engines read character.voice.engine ("system" today).
 */

import { clamp, pick, uid, nowIso } from "./util.js";
import { buildResult, cryptoRng, parseDamage, rollD20, rollGroup } from "./dice.js";

export const PACK_ID = "dnd5e";

export const ABILITIES = [
  ["str", "Strength"],
  ["dex", "Dexterity"],
  ["con", "Constitution"],
  ["int", "Intelligence"],
  ["wis", "Wisdom"],
  ["cha", "Charisma"],
];

export const ABILITY_IDS = ABILITIES.map(([id]) => id);

export const SKILLS = [
  ["athletics", "Athletics", "str"],
  ["acrobatics", "Acrobatics", "dex"],
  ["sleight", "Sleight of Hand", "dex"],
  ["stealth", "Stealth", "dex"],
  ["arcana", "Arcana", "int"],
  ["history", "History", "int"],
  ["investigation", "Investigation", "int"],
  ["nature", "Nature", "int"],
  ["religion", "Religion", "int"],
  ["animal", "Animal Handling", "wis"],
  ["insight", "Insight", "wis"],
  ["medicine", "Medicine", "wis"],
  ["perception", "Perception", "wis"],
  ["survival", "Survival", "wis"],
  ["deception", "Deception", "cha"],
  ["intimidation", "Intimidation", "cha"],
  ["performance", "Performance", "cha"],
  ["persuasion", "Persuasion", "cha"],
];

const SKILL_MAP = Object.fromEntries(SKILLS.map(([id, name, ability]) => [id, { id, name, ability }]));

export const PARTY_COLORS = ["#c45c26", "#2a6f97", "#6b4c9a", "#2f7d4f", "#a33b4a", "#b8860b"];

export const VOICE_PRESETS = [
  { pitch: 0.78, rate: 0.94 },
  { pitch: 1.04, rate: 1.0 },
  { pitch: 1.22, rate: 1.06 },
  { pitch: 0.9, rate: 0.93 },
  { pitch: 1.12, rate: 0.98 },
  { pitch: 0.7, rate: 0.96 },
];

const ARMOR = {
  "leather armor": { base: 11, dex: "full", type: "light" },
  "studded leather": { base: 12, dex: "full", type: "light" },
  "hide armor": { base: 12, dex: "max2", type: "medium" },
  "chain shirt": { base: 13, dex: "max2", type: "medium" },
  "scale mail": { base: 14, dex: "max2", type: "medium", stealth: true },
  "breastplate": { base: 14, dex: "max2", type: "medium" },
  "half plate": { base: 15, dex: "max2", type: "medium", stealth: true },
  "ring mail": { base: 14, dex: "none", type: "heavy", stealth: true },
  "chain mail": { base: 16, dex: "none", type: "heavy", str: 13, stealth: true },
  "splint armor": { base: 17, dex: "none", type: "heavy", str: 15, stealth: true },
  "plate armor": { base: 18, dex: "none", type: "heavy", str: 15, stealth: true },
};

const SPELLBOOK = {
  "fire bolt": { attack: true, damage: "1d10" },
  "ray of frost": { attack: true, damage: "1d8" },
  "eldritch blast": { attack: true, damage: "1d10" },
  "chill touch": { attack: true, damage: "1d8" },
  "shocking grasp": { attack: true, damage: "1d8" },
  "produce flame": { attack: true, damage: "1d8" },
  "guiding bolt": { attack: true, damage: "4d6" },
  "inflict wounds": { attack: true, damage: "3d10" },
  "witch bolt": { attack: true, damage: "1d12" },
  "sacred flame": { save: "Dexterity", damage: "1d8" },
  "vicious mockery": { save: "Wisdom", damage: "1d4" },
  "poison spray": { save: "Constitution", damage: "1d12" },
  "acid splash": { save: "Dexterity", damage: "1d6" },
  "thunderwave": { save: "Constitution", damage: "2d8" },
  "burning hands": { save: "Dexterity", damage: "3d6" },
  "hellish rebuke": { save: "Dexterity", damage: "2d10" },
  "magic missile": { auto: true, damage: "3d4", flat: 3 },
  "cure wounds": { heal: true, damage: "1d8", addMod: true, level: 1 },
  "healing word": { heal: true, damage: "1d4", addMod: true, level: 1 },
};

const RACES = {
  "hill-dwarf": { name: "Hill Dwarf", family: "dwarf", speed: 25, darkvision: 60, lucky: false, tough: 1, ignoreHeavy: true, bonuses: { con: 2, wis: 1 }, languages: ["Common", "Dwarvish"], features: ["Darkvision 60 ft", "Dwarven Resilience", "Stonecunning", "Dwarven Toughness"] },
  "mountain-dwarf": { name: "Mountain Dwarf", family: "dwarf", speed: 25, darkvision: 60, ignoreHeavy: true, bonuses: { str: 2, con: 2 }, languages: ["Common", "Dwarvish"], features: ["Darkvision 60 ft", "Dwarven Resilience", "Stonecunning", "Dwarven Armor Training"] },
  "high-elf": { name: "High Elf", family: "elf", speed: 30, darkvision: 60, bonuses: { dex: 2, int: 1 }, languages: ["Common", "Elvish"], extraLanguage: 1, features: ["Darkvision 60 ft", "Fey Ancestry", "Trance", "Cantrip (wizard)"] },
  "wood-elf": { name: "Wood Elf", family: "elf", speed: 35, darkvision: 60, bonuses: { dex: 2, wis: 1 }, languages: ["Common", "Elvish"], features: ["Darkvision 60 ft", "Fey Ancestry", "Trance", "Mask of the Wild"] },
  "dark-elf": { name: "Dark Elf", family: "elf", speed: 30, darkvision: 120, bonuses: { dex: 2, cha: 1 }, languages: ["Common", "Elvish"], features: ["Superior Darkvision 120 ft", "Fey Ancestry", "Sunlight Sensitivity", "Drow Magic (dancing lights)"] },
  "lightfoot-halfling": { name: "Lightfoot Halfling", family: "halfling", speed: 25, lucky: true, brave: true, bonuses: { dex: 2, cha: 1 }, languages: ["Common", "Halfling"], features: ["Lucky", "Brave", "Naturally Stealthy"] },
  "stout-halfling": { name: "Stout Halfling", family: "halfling", speed: 25, lucky: true, brave: true, bonuses: { dex: 2, con: 1 }, languages: ["Common", "Halfling"], features: ["Lucky", "Brave", "Stout Resilience"] },
  human: { name: "Human", family: "human", speed: 30, bonuses: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 }, languages: ["Common"], extraLanguage: 1, features: ["Extra language"] },
  dragonborn: { name: "Dragonborn", family: "dragonborn", speed: 30, bonuses: { str: 2, cha: 1 }, languages: ["Common", "Draconic"], features: ["Breath Weapon", "Damage Resistance"] },
  "forest-gnome": { name: "Forest Gnome", family: "gnome", speed: 25, darkvision: 60, gnomeCunning: true, bonuses: { int: 2, dex: 1 }, languages: ["Common", "Gnomish"], features: ["Darkvision 60 ft", "Gnome Cunning", "Natural Illusionist", "Speak with Small Beasts"] },
  "rock-gnome": { name: "Rock Gnome", family: "gnome", speed: 25, darkvision: 60, gnomeCunning: true, bonuses: { int: 2, con: 1 }, languages: ["Common", "Gnomish"], features: ["Darkvision 60 ft", "Gnome Cunning", "Artificer's Lore", "Tinker"] },
  "half-elf": { name: "Half-Elf", family: "elf", speed: 30, darkvision: 60, halfElf: true, bonuses: { cha: 2 }, languages: ["Common", "Elvish"], extraLanguage: 1, extraSkills: 2, features: ["Darkvision 60 ft", "Fey Ancestry", "Skill Versatility"] },
  "half-orc": { name: "Half-Orc", family: "orc", speed: 30, darkvision: 60, savage: true, bonuses: { str: 2, con: 1 }, languages: ["Common", "Orc"], features: ["Darkvision 60 ft", "Relentless Endurance", "Savage Attacks"] },
  tiefling: { name: "Tiefling", family: "tiefling", speed: 30, darkvision: 60, bonuses: { cha: 2, int: 1 }, languages: ["Common", "Infernal"], resistances: ["fire"], features: ["Darkvision 60 ft", "Hellish Resistance", "Infernal Legacy (thaumaturgy)"] },
};

const EXTRA_LANGS = ["Dwarvish", "Elvish", "Giant", "Gnomish", "Goblin", "Halfling", "Orc", "Abyssal", "Celestial", "Draconic", "Deep Speech", "Infernal", "Primordial", "Sylvan", "Undercommon"];

const DRAGONS = [
  { name: "Black", damage: "acid", save: "Dexterity", shape: "line" },
  { name: "Blue", damage: "lightning", save: "Dexterity", shape: "line" },
  { name: "Brass", damage: "fire", save: "Dexterity", shape: "line" },
  { name: "Bronze", damage: "lightning", save: "Dexterity", shape: "line" },
  { name: "Copper", damage: "acid", save: "Dexterity", shape: "line" },
  { name: "Gold", damage: "fire", save: "Dexterity", shape: "cone" },
  { name: "Green", damage: "poison", save: "Constitution", shape: "cone" },
  { name: "Red", damage: "fire", save: "Dexterity", shape: "cone" },
  { name: "Silver", damage: "cold", save: "Constitution", shape: "cone" },
  { name: "White", damage: "cold", save: "Constitution", shape: "cone" },
];

const CLASSES = {
  barbarian: { name: "Barbarian", hit: 12, saves: ["str", "con"], skillCount: 2, skills: ["animal", "athletics", "intimidation", "nature", "perception", "survival"], armor: ["Light armor", "Medium armor", "Shields"], weapons: ["Simple weapons", "Martial weapons"], caster: null },
  bard: { name: "Bard", hit: 8, saves: ["dex", "cha"], skillCount: 3, skills: SKILLS.map(([id]) => id), armor: ["Light armor"], weapons: ["Simple weapons", "Hand crossbows", "Longswords", "Rapiers", "Shortswords"], caster: "cha" },
  cleric: { name: "Cleric", hit: 8, saves: ["wis", "cha"], skillCount: 2, skills: ["history", "insight", "medicine", "persuasion", "religion"], armor: ["Light armor", "Medium armor", "Heavy armor", "Shields"], weapons: ["Simple weapons"], caster: "wis", subclass: "Life Domain" },
  druid: { name: "Druid", hit: 8, saves: ["int", "wis"], skillCount: 2, skills: ["arcana", "animal", "insight", "medicine", "nature", "perception", "religion", "survival"], armor: ["Light armor", "Medium armor", "Shields (nonmetal)"], weapons: ["Clubs", "Daggers", "Darts", "Javelins", "Maces", "Quarterstaffs", "Scimitars", "Sickles", "Slings", "Spears"], caster: "wis" },
  fighter: { name: "Fighter", hit: 10, saves: ["str", "con"], skillCount: 2, skills: ["acrobatics", "animal", "athletics", "history", "insight", "intimidation", "perception", "survival"], armor: ["Light armor", "Medium armor", "Heavy armor", "Shields"], weapons: ["Simple weapons", "Martial weapons"], caster: null },
  monk: { name: "Monk", hit: 8, saves: ["str", "dex"], skillCount: 2, skills: ["acrobatics", "athletics", "history", "insight", "religion", "stealth"], armor: [], weapons: ["Simple weapons", "Shortswords"], caster: null, unarmored: "monk" },
  paladin: { name: "Paladin", hit: 10, saves: ["wis", "cha"], skillCount: 2, skills: ["athletics", "insight", "intimidation", "medicine", "persuasion", "religion"], armor: ["Light armor", "Medium armor", "Heavy armor", "Shields"], weapons: ["Simple weapons", "Martial weapons"], caster: null },
  ranger: { name: "Ranger", hit: 10, saves: ["str", "dex"], skillCount: 3, skills: ["animal", "athletics", "insight", "investigation", "nature", "perception", "stealth", "survival"], armor: ["Light armor", "Medium armor", "Shields"], weapons: ["Simple weapons", "Martial weapons"], caster: null },
  rogue: { name: "Rogue", hit: 8, saves: ["dex", "int"], skillCount: 4, skills: ["acrobatics", "athletics", "deception", "insight", "intimidation", "investigation", "perception", "performance", "persuasion", "sleight", "stealth"], armor: ["Light armor"], weapons: ["Simple weapons", "Hand crossbows", "Longswords", "Rapiers", "Shortswords"], caster: null },
  sorcerer: { name: "Sorcerer", hit: 6, saves: ["con", "cha"], skillCount: 2, skills: ["arcana", "deception", "insight", "intimidation", "persuasion", "religion"], armor: [], weapons: ["Daggers", "Darts", "Slings", "Quarterstaffs", "Light crossbows"], caster: "cha", subclass: "Draconic Bloodline", unarmored: "draconic" },
  warlock: { name: "Warlock", hit: 8, saves: ["wis", "cha"], skillCount: 2, skills: ["arcana", "deception", "history", "intimidation", "investigation", "nature", "religion"], armor: ["Light armor"], weapons: ["Simple weapons"], caster: "cha", subclass: "The Fiend" },
  wizard: { name: "Wizard", hit: 6, saves: ["int", "wis"], skillCount: 2, skills: ["arcana", "history", "insight", "investigation", "medicine", "religion"], armor: [], weapons: ["Daggers", "Darts", "Slings", "Quarterstaffs", "Light crossbows"], caster: "int" },
};

const BACKGROUNDS = {
  acolyte: { name: "Acolyte", skills: ["insight", "religion"], tools: [], langs: 2, feature: "Shelter of the Faithful", gear: ["Holy symbol", "Prayer book", "Incense", "Vestments", "Common clothes", "15 gp"] },
  criminal: { name: "Criminal", skills: ["deception", "stealth"], tools: ["Thieves' tools", "Gaming set"], langs: 0, feature: "Criminal Contact", gear: ["Crowbar", "Dark common clothes", "15 gp"] },
  "folk-hero": { name: "Folk Hero", skills: ["animal", "survival"], tools: ["Artisan's tools", "Vehicles (land)"], langs: 0, feature: "Rustic Hospitality", gear: ["Shovel", "Iron pot", "Common clothes", "10 gp"] },
  noble: { name: "Noble", skills: ["history", "persuasion"], tools: ["Gaming set"], langs: 1, feature: "Position of Privilege", gear: ["Fine clothes", "Signet ring", "Scroll of pedigree", "25 gp"] },
  sage: { name: "Sage", skills: ["arcana", "history"], tools: [], langs: 2, feature: "Researcher", gear: ["Ink bottle", "Quill", "Small knife", "Letter from a dead colleague", "Common clothes", "10 gp"] },
  soldier: { name: "Soldier", skills: ["athletics", "intimidation"], tools: ["Gaming set", "Vehicles (land)"], langs: 0, feature: "Military Rank", gear: ["Insignia of rank", "Trophy from a fallen foe", "Common clothes", "10 gp"] },
};

const KITS = {
  barbarian: [{ priorities: ["str", "con", "dex", "wis", "cha", "int"], armor: null, shield: false, style: null, weapon: { name: "Greataxe", damage: "1d12", ability: "str", kind: "melee", twoHanded: true }, items: ["Greataxe", "Handaxe", "Handaxe", "Javelin", "Javelin", "Javelin", "Javelin", "Explorer's pack"] }],
  bard: [{ priorities: ["cha", "dex", "con", "wis", "int", "str"], armor: "leather armor", shield: false, style: null, weapon: { name: "Rapier", damage: "1d8", ability: "dex", kind: "melee", finesse: true }, items: ["Rapier", "Leather armor", "Dagger", "Lute", "Diplomat's pack"] }],
  cleric: [{ priorities: ["wis", "str", "con", "cha", "dex", "int"], armor: "chain mail", shield: true, style: null, weapon: { name: "Mace", damage: "1d6", ability: "str", kind: "melee" }, items: ["Mace", "Chain mail", "Shield", "Light crossbow", "Crossbow bolts (20)", "Priest's pack", "Holy symbol"] }],
  druid: [{ priorities: ["wis", "con", "dex", "int", "cha", "str"], armor: "leather armor", shield: true, style: null, weapon: { name: "Scimitar", damage: "1d6", ability: "dex", kind: "melee", finesse: true }, items: ["Wooden shield", "Scimitar", "Leather armor", "Explorer's pack", "Druidic focus"] }],
  fighter: [
    { priorities: ["str", "con", "dex", "wis", "cha", "int"], armor: "chain mail", shield: true, style: "defense", weapon: { name: "Longsword", damage: "1d8", ability: "str", kind: "melee" }, items: ["Chain mail", "Longsword", "Shield", "Light crossbow", "Crossbow bolts (20)", "Dungeoneer's pack"] },
    { priorities: ["str", "con", "dex", "wis", "cha", "int"], armor: "chain mail", shield: false, style: "great-weapon", weapon: { name: "Greatsword", damage: "2d6", ability: "str", kind: "melee", twoHanded: true }, items: ["Chain mail", "Greatsword", "Handaxe", "Handaxe", "Dungeoneer's pack"] },
    { priorities: ["dex", "con", "wis", "str", "cha", "int"], armor: "studded leather", shield: false, style: "archery", weapon: { name: "Longbow", damage: "1d8", ability: "dex", kind: "ranged" }, items: ["Studded leather", "Longbow", "Arrows (20)", "Shortsword", "Dungeoneer's pack"] },
  ],
  monk: [{ priorities: ["dex", "wis", "con", "str", "cha", "int"], armor: null, shield: false, style: null, weapon: { name: "Shortsword", damage: "1d6", ability: "dex", kind: "melee", finesse: true }, items: ["Shortsword", "Dart (10)", "Dungeoneer's pack"] }],
  paladin: [{ priorities: ["str", "cha", "con", "wis", "dex", "int"], armor: "chain mail", shield: true, style: "dueling", weapon: { name: "Longsword", damage: "1d8", ability: "str", kind: "melee" }, items: ["Chain mail", "Longsword", "Shield", "Javelin", "Javelin", "Javelin", "Javelin", "Javelin", "Priest's pack", "Holy symbol"] }],
  ranger: [
    { priorities: ["dex", "wis", "con", "str", "int", "cha"], armor: "leather armor", shield: false, style: null, weapon: { name: "Longbow", damage: "1d8", ability: "dex", kind: "ranged" }, items: ["Leather armor", "Longbow", "Arrows (20)", "Shortsword", "Shortsword", "Dungeoneer's pack"] },
    { priorities: ["dex", "wis", "con", "str", "int", "cha"], armor: "scale mail", shield: false, style: null, weapon: { name: "Shortsword", damage: "1d6", ability: "dex", kind: "melee", finesse: true }, items: ["Scale mail", "Shortsword", "Shortsword", "Longbow", "Arrows (20)", "Explorer's pack"] },
  ],
  rogue: [{ priorities: ["dex", "int", "con", "cha", "wis", "str"], armor: "leather armor", shield: false, style: null, weapon: { name: "Rapier", damage: "1d8", ability: "dex", kind: "melee", finesse: true }, items: ["Rapier", "Shortbow", "Arrows (20)", "Leather armor", "Dagger", "Dagger", "Thieves' tools", "Burglar's pack"] }],
  sorcerer: [{ priorities: ["cha", "con", "dex", "wis", "int", "str"], armor: null, shield: false, style: null, weapon: { name: "Dagger", damage: "1d4", ability: "dex", kind: "melee", finesse: true }, items: ["Dagger", "Dagger", "Light crossbow", "Crossbow bolts (20)", "Component pouch", "Dungeoneer's pack"] }],
  warlock: [{ priorities: ["cha", "con", "dex", "wis", "int", "str"], armor: "leather armor", shield: false, style: null, weapon: { name: "Dagger", damage: "1d4", ability: "dex", kind: "melee", finesse: true }, items: ["Leather armor", "Dagger", "Light crossbow", "Crossbow bolts (20)", "Component pouch", "Scholar's pack"] }],
  wizard: [{ priorities: ["int", "con", "dex", "wis", "cha", "str"], armor: null, shield: false, style: null, weapon: { name: "Quarterstaff", damage: "1d6", ability: "str", kind: "melee" }, items: ["Quarterstaff", "Dagger", "Component pouch", "Spellbook", "Scholar's pack"] }],
};

const CASTER_SPELLS = {
  bard: { cantrips: ["Vicious Mockery", "Minor Illusion"], known: ["Healing Word", "Faerie Fire", "Thunderwave", "Disguise Self"], slots: { 1: 2 }, mode: "known" },
  cleric: { cantrips: ["Sacred Flame", "Guidance", "Light"], known: ["Bless", "Cure Wounds", "Healing Word", "Shield of Faith", "Guiding Bolt", "Sanctuary", "Command"], always: ["Bless", "Cure Wounds"], slots: { 1: 2 }, mode: "prepared" },
  druid: { cantrips: ["Produce Flame", "Druidcraft"], known: ["Entangle", "Cure Wounds", "Thunderwave", "Faerie Fire", "Goodberry", "Speak with Animals", "Fog Cloud"], slots: { 1: 2 }, mode: "prepared" },
  sorcerer: { cantrips: ["Fire Bolt", "Mage Hand", "Prestidigitation", "Ray of Frost"], known: ["Shield", "Magic Missile"], slots: { 1: 2 }, mode: "known" },
  warlock: { cantrips: ["Eldritch Blast", "Minor Illusion"], known: ["Hex", "Hellish Rebuke"], slots: { 1: 1 }, mode: "known", note: "1 pact slot, refreshes on a short rest" },
  wizard: { cantrips: ["Fire Bolt", "Mage Hand", "Prestidigitation"], known: ["Magic Missile", "Shield", "Mage Armor", "Sleep", "Detect Magic", "Burning Hands"], slots: { 1: 2 }, mode: "book" },
};

const NAMES = {
  dwarf: [["Bram", "Dussa", "Grimm", "Hilda", "Kazra", "Marda", "Nessa", "Torvin", "Velda", "Yurri"], ["Copperkettle", "Deephammer", "Flintbrow", "Ironfoot", "Stonevat"]],
  elf: [["Aeris", "Cael", "Elen", "Fael", "Iri", "Leth", "Mirae", "Nyx", "Soren", "Vaela"], ["Duskweave", "Moonwell", "Starling", "Thornlight"]],
  halfling: [["Bibi", "Cora", "Dapple", "Finn", "Lotta", "Marnie", "Nib", "Pippa", "Tansy", "Willa"], ["Goodbarrel", "Hilltop", "Tealeaf", "Underbough"]],
  human: [["Ada", "Brennan", "Cedric", "Dara", "Ellis", "Farah", "Hugo", "Inez", "Maren", "Otto", "Priya", "Quinn", "Sable", "Tomas", "Wynn"], ["Ashdown", "Bell", "Crowe", "Hale", "Marlow", "Pender", "Voss"]],
  gnome: [["Boddyn", "Fizzi", "Glim", "Nim", "Pock", "Tilda", "Wizz", "Zanna"], ["Cogwise", "Pocket", "Sparkneedle"]],
  dragonborn: [["Azrel", "Bramak", "Corvyn", "Drax", "Hessa", "Korv", "Sora", "Torinn"], ["Ashscale", "Brightcoil", "Stormhorn", "Vex"]],
  orc: [["Bruga", "Dakk", "Fenna", "Grask", "Hurn", "Korr", "Mogra", "Rusk", "Shava", "Vorg"], ["Bonebreaker", "Redtusk", "Scarhide"]],
  tiefling: [["Ashra", "Cindra", "Davor", "Ember", "Izzek", "Lirael", "Moss", "Nyxar", "Vesper"], ["of the Ash Gate", "Nightwick", "Cinder"]],
};

const TRAITS = {
  acolyte: ["I quote old prayers even when a joke would do.", "I trust anyone who kneels before they ask a favor.", "Temple bells still set the time in my head."],
  criminal: ["I smile with my mouth and case the room with my eyes.", "I never sit with my back to a door.", "A locked chest is a personal invitation."],
  "folk-hero": ["I help before I am asked, and I am bad at waiting.", "I talk to animals as if they pay taxes.", "Village gossip is my native language."],
  noble: ["I introduce myself as if the room has been expecting me.", "I keep score of favors, including my own.", "Rudeness offends me more than danger."],
  sage: ["I correct people, then apologize, then correct them again.", "I pocket scraps of writing the way other people pocket coins.", "I narrate my own discoveries out loud."],
  soldier: ["I speak in short orders even to my friends.", "I check the exits before I check the menu.", "Gallows humor is the only humor I trust."],
};

const IDEALS = {
  acolyte: ["Faith. Something larger than me is keeping the books.", "Charity. If I have two of anything, someone else needs one."],
  criminal: ["Freedom. No cell, no oath, no quiet life.", "Loyalty. My people come before any law."],
  "folk-hero": ["Respect. Everyone deserves a name and a meal.", "Fairness. Bullies are a problem I can solve."],
  noble: ["Duty. The name means I go last through the door and first into trouble.", "Power. I was raised to hold the reins."],
  sage: ["Knowledge. A secret is just a fact that has not been copied yet.", "Truth. I would rather be rude than wrong."],
  soldier: ["Responsibility. Somebody has to stand in the gap.", "Order. Chaos is just fear with extra steps."],
};

const BONDS = {
  acolyte: ["A mentor thinks I am on a holy errand. I have not told them I got lost.", "I carry a relic I am not sure I deserve."],
  criminal: ["I owe a quiet person a debt that money will not clear.", "Someone I robbed turned out to be kinder than I am."],
  "folk-hero": ["The village that raised me still writes, and I still answer.", "A tyrant burned a place I called home."],
  noble: ["My house is in disgrace, and I am the part they sent away.", "A sibling is playing politics with my life."],
  sage: ["I am one page short of a work that got someone else killed.", "A library expelled me. The books did not."],
  soldier: ["My old unit is scattered. I still keep their watch hours.", "I wear a dead friend's token and talk to it when I am scared."],
};

const FLAWS = {
  acolyte: ["I freeze when a choice would disappoint my order.", "I assume every disaster is a test with a correct answer."],
  criminal: ["I take the shiny thing and invent a reason after.", "I cannot resist proving I am the smartest person in the room."],
  "folk-hero": ["I believe every sad story, including the obvious lies.", "I pick fights with anyone who talks down to 'simple' people."],
  noble: ["I spend money I do not have because the alternative is embarrassment.", "Apology is a language I studied and failed."],
  sage: ["I will walk into a trap to read the inscription on it.", "I hoard information the way misers hoard gold."],
  soldier: ["I follow a bad plan all the way to the end rather than look unsure.", "Civilian life makes me itch. I invent emergencies."],
};

const QUIRKS = [
  "Names every weapon, including the bad ones.",
  "Counts steps out loud and gets annoyed if interrupted.",
  "Will not eat food they did not see cooked.",
  "Collects buttons and will trade real treasure for a rare one.",
  "Hums when nervous, louder as the danger grows.",
  "Refuses to swear, and substitutes increasingly desperate bakery words.",
  "Talks to their pack as if it were a nervous horse.",
  "Keeps a diary and reads the dramatic bits to the party.",
  "Always saves the last swallow of water 'for later'.",
  "Bows to statues, just in case.",
  "Cannot pass a mirror without checking their hair and their escape route.",
  "Gives every NPC a nickname within a minute.",
  "Sleeps with their boots on and denies it.",
  "Insists on introducing the party by the wrong titles.",
  "Terrified of geese. Perfectly fine with dragons.",
  "Measures time in meals, not hours.",
];

const SECRETS = [
  "Wants to find a sibling the family claims never existed.",
  "Is quietly saving money to buy a boat and disappear.",
  "Promised a dying stranger they would deliver a letter they are afraid to open.",
  "Was supposed to be somewhere else tonight and is hoping nobody notices.",
  "Wants the party's trust so they can get close to a vault, then decided they like the party.",
  "Believes they are cursed, and every kindness is borrowed time.",
  "Is searching for the person who taught them to fight, to ask why they were left.",
  "Stole their holy symbol. The prayer still works, which is worse.",
  "Wants to prove they are brave because they are sure they are not.",
  "Keeps a map to a place that should not be real.",
  "Owes a favor to something they will not call a demon out loud.",
  "Plans to write a book about the party and is already editing the truth.",
];

const LOOKS = [
  "windburned", "ink-stained", "sun-faded", "rain-dark", "freshly scarred", "carefully mended", "too clean for the road", "dusty at the hems",
];

export const RACE_IDS = Object.keys(RACES);
export const CLASS_IDS = Object.keys(CLASSES);
export const BACKGROUND_IDS = Object.keys(BACKGROUNDS);

export function abilityMod(score) {
  return Math.floor((Number(score) - 10) / 2);
}

export function proficiencyBonus(level) {
  const lv = clamp(Number(level) || 1, 1, 20);
  return 2 + Math.floor((lv - 1) / 4);
}

export function modText(n) {
  const v = Number(n) || 0;
  return v >= 0 ? `+${v}` : `${v}`;
}

function rollScore(rng) {
  const dice = [rng(6), rng(6), rng(6), rng(6)].sort((a, b) => a - b);
  return dice[1] + dice[2] + dice[3];
}

function skillAbility(id) {
  return SKILL_MAP[id]?.ability || "str";
}

function normalizeSkill(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw || raw === "none") return "";
  if (SKILL_MAP[raw]) return raw;
  const compact = raw.replace(/[^a-z]/g, "");
  for (const [id, skill] of Object.entries(SKILL_MAP)) {
    if (skill.name.toLowerCase() === raw) return id;
    if (skill.name.toLowerCase().replace(/[^a-z]/g, "") === compact) return id;
  }
  if (compact.startsWith("sleight")) return "sleight";
  if (compact.startsWith("animal")) return "animal";
  if (compact.startsWith("percep")) return "perception";
  return "";
}

function normalizeAbility(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (ABILITY_IDS.includes(raw)) return raw;
  const found = ABILITIES.find(([, name]) => name.toLowerCase() === raw);
  return found ? found[0] : "";
}

function assignAbilities(rolls, priorities, race) {
  const sorted = rolls.slice().sort((a, b) => b - a);
  const abilities = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
  priorities.forEach((ability, index) => {
    abilities[ability] = sorted[index] ?? 10;
  });
  for (const [ability, bonus] of Object.entries(race.bonuses || {})) {
    abilities[ability] += bonus;
  }
  if (race.halfElf) {
    for (const ability of priorities.filter((id) => id !== "cha").slice(0, 2)) abilities[ability] += 1;
  }
  for (const ability of ABILITY_IDS) abilities[ability] = clamp(abilities[ability], 1, 20);
  return abilities;
}

function pickSkills(classId, background, abilities, extraCount, rng) {
  const chosen = new Set(background.skills);
  const ranked = CLASSES[classId].skills
    .filter((id) => !chosen.has(id))
    .sort((a, b) => abilityMod(abilities[skillAbility(b)]) - abilityMod(abilities[skillAbility(a)]) || a.localeCompare(b));
  for (const id of ranked) {
    if (chosen.size >= background.skills.length + CLASSES[classId].skillCount) break;
    chosen.add(id);
  }
  if (extraCount) {
    const pool = SKILLS.map(([id]) => id).filter((id) => !chosen.has(id));
    const rankedPool = pool.sort((a, b) => abilityMod(abilities[skillAbility(b)]) - abilityMod(abilities[skillAbility(a)]));
    for (const id of rankedPool.slice(0, extraCount)) chosen.add(id);
  }
  if (rng && chosen.size === 0) chosen.add(pick(SKILLS, rng)[0]);
  return [...chosen];
}

function buildSpells(classId, abilities, race, rng) {
  const caster = CLASSES[classId].caster;
  if (!caster) {
    const racial = [];
    if (race.id === "high-elf") racial.push(pick(["Fire Bolt", "Mage Hand", "Prestidigitation", "Ray of Frost", "Light"], rng));
    if (race.id === "dark-elf") racial.push("Dancing Lights");
    if (race.id === "forest-gnome") racial.push("Minor Illusion");
    if (race.id === "tiefling") racial.push("Thaumaturgy");
    return racial.length ? { ability: null, cantrips: racial, known: [], prepared: [], slots: {}, note: "Racial cantrip", mode: "racial" } : null;
  }
  const table = CASTER_SPELLS[classId];
  const mod = abilityMod(abilities[caster]);
  const level = 1;
  let prepared = [];
  if (table.mode === "prepared" || table.mode === "book") {
    const count = Math.max(1, mod + level);
    const always = new Set(table.always || []);
    const rest = table.known.filter((name) => !always.has(name));
    prepared = [...always, ...rest.slice(0, Math.max(0, count))];
  }
  const slots = {};
  for (const [slot, max] of Object.entries(table.slots)) slots[slot] = { max, used: 0 };
  return {
    ability: caster,
    cantrips: table.cantrips.slice(),
    known: table.known.slice(),
    prepared,
    slots,
    note: table.note || "",
    mode: table.mode,
    always: table.always || [],
  };
}

function makeName(race, rng) {
  const table = NAMES[race.family] || NAMES.human;
  const first = pick(table[0], rng);
  const last = pick(table[1], rng);
  if (race.family === "tiefling" && last.startsWith("of ")) return `${first} ${last}`;
  return `${first} ${last}`;
}

function makeLook(race, className, rng) {
  const height = pick(["short", "average", "tall", "broad", "narrow"], rng);
  const detail = pick(LOOKS, rng);
  return `A ${height} ${race.name.toLowerCase()} ${className.toLowerCase()}, ${detail}, with the road still on their clothes.`;
}

function styleName(style) {
  if (style === "defense") return "Fighting Style (Defense)";
  if (style === "dueling") return "Fighting Style (Dueling)";
  if (style === "archery") return "Fighting Style (Archery)";
  if (style === "great-weapon") return "Fighting Style (Great Weapon Fighting)";
  return "";
}

function classFeatures(classId, style) {
  const styleLabel = styleName(style);
  const map = {
    barbarian: ["Rage", "Unarmored Defense"],
    bard: ["Bardic Inspiration (d6)"],
    cleric: ["Life Domain", "Disciple of Life"],
    druid: ["Druidic"],
    fighter: ["Second Wind", styleLabel].filter(Boolean),
    monk: ["Unarmored Defense", "Martial Arts (1d4)"],
    paladin: ["Divine Sense", "Lay on Hands (5)"],
    ranger: ["Favored Enemy", "Natural Explorer"],
    rogue: ["Expertise", "Sneak Attack (1d6)", "Thieves' Cant"],
    sorcerer: ["Draconic Resilience"],
    warlock: ["Pact Magic", "Dark One's Blessing"],
    wizard: ["Arcane Recovery", "Spellbook"],
  };
  return map[classId] || [];
}

export function createCharacter(spec = {}, rng = cryptoRng) {
  const raceId = RACES[spec.raceId] ? spec.raceId : pick(RACE_IDS, rng);
  const classId = CLASSES[spec.classId] ? spec.classId : pick(CLASS_IDS, rng);
  const backgroundId = BACKGROUNDS[spec.backgroundId] ? spec.backgroundId : pick(BACKGROUND_IDS, rng);
  const race = { id: raceId, ...RACES[raceId] };
  const cls = CLASSES[classId];
  const background = BACKGROUNDS[backgroundId];
  const kits = KITS[classId];
  const kit = spec.kitIndex != null ? kits[spec.kitIndex] || kits[0] : pick(kits, rng);
  const rolls = spec.rolls || [rollScore(rng), rollScore(rng), rollScore(rng), rollScore(rng), rollScore(rng), rollScore(rng)];
  const abilities = spec.abilities || assignAbilities(rolls, kit.priorities, race);
  const skills = spec.skills || pickSkills(classId, background, abilities, race.extraSkills || 0, rng);
  let expertise = [];
  if (classId === "rogue") {
    const prefer = ["stealth", "perception", "investigation", "acrobatics", "sleight", "deception"].filter((id) => skills.includes(id));
    expertise = prefer.slice(0, 2);
  }
  const languages = new Set(race.languages);
  let extras = (race.extraLanguage || 0) + (background.langs || 0);
  for (const lang of EXTRA_LANGS) {
    if (extras <= 0) break;
    if (languages.has(lang)) continue;
    languages.add(lang);
    extras -= 1;
  }
  const spells = buildSpells(classId, abilities, race, rng);
  const con = abilityMod(abilities.con);
  const tough = race.tough || 0;
  const hpMax = Math.max(1, cls.hit + con + tough);
  const dragon = raceId === "dragonborn" || cls.subclass === "Draconic Bloodline" ? pick(DRAGONS, rng) : null;
  const features = [...race.features, ...classFeatures(classId, kit.style), background.feature];
  if (dragon && raceId === "dragonborn") features.push(`${dragon.name} breath, ${dragon.damage}, ${dragon.shape}, DC uses Constitution`);
  if (dragon && cls.subclass === "Draconic Bloodline") features.push(`Draconic ancestor: ${dragon.name} (${dragon.damage})`);
  const preset = spec.voicePreset ?? rng(VOICE_PRESETS.length) - 1;
  const voiceBase = VOICE_PRESETS[preset % VOICE_PRESETS.length];
  const hint = `${spec.voiceHint || ""} ${spec.concept || ""}`.toLowerCase();
  let pitch = voiceBase.pitch;
  let rate = voiceBase.rate;
  if (/nervous|quick|squeak|high|coward/.test(hint)) {
    pitch += 0.16;
    rate += 0.08;
  }
  if (/slow|deep|gruff|gravel|old|booming/.test(hint)) {
    pitch -= 0.14;
    rate -= 0.05;
  }
  const personality = {
    trait: spec.trait || pick(TRAITS[backgroundId], rng),
    ideal: spec.ideal || pick(IDEALS[backgroundId], rng),
    bond: spec.bond || pick(BONDS[backgroundId], rng),
    flaw: spec.flaw || pick(FLAWS[backgroundId], rng),
    quirks: spec.quirks || [pick(QUIRKS, rng), pick(QUIRKS, rng)].filter((q, i, arr) => arr.indexOf(q) === i).slice(0, 2),
    secretGoal: spec.secretGoal || pick(SECRETS, rng),
    appearance: spec.appearance || makeLook(race, cls.name, rng),
  };
  if (personality.quirks.length === 1 && !spec.quirks) {
    const extra = QUIRKS.find((q) => q !== personality.quirks[0]);
    if (extra) personality.quirks.push(extra);
  }
  const items = [...kit.items, ...background.gear];
  if (kit.shield && !items.some((item) => /shield/i.test(item))) items.push("Shield");
  return {
    id: spec.id || uid("chr"),
    rosterId: spec.rosterId || null,
    v: 1,
    rulesId: PACK_ID,
    name: spec.name || makeName(race, rng),
    level: spec.level || 1,
    raceId,
    race: race.name,
    classId,
    className: cls.name,
    subclass: cls.subclass || "",
    backgroundId,
    background: background.name,
    abilities,
    hp: spec.hp || { current: hpMax, max: hpMax, temp: 0 },
    hitDie: cls.hit,
    speedBase: race.speed,
    armorName: kit.armor,
    shield: Boolean(kit.shield),
    fightingStyle: kit.style,
    unarmored: cls.unarmored || null,
    weapon: { ...kit.weapon },
    saves: cls.saves.slice(),
    skills,
    expertise,
    languages: [...languages],
    armorProf: cls.armor.slice(),
    weaponProf: cls.weapons.slice(),
    tools: background.tools.slice(),
    equipment: items,
    spells,
    features,
    resistances: [...(race.resistances || []), ...(cls.unarmored === "draconic" && dragon ? [dragon.damage] : []), ...(raceId === "dragonborn" && dragon ? [dragon.damage] : [])],
    darkvision: race.darkvision || 0,
    lucky: Boolean(race.lucky),
    brave: Boolean(race.brave),
    gnomeCunning: Boolean(race.gnomeCunning),
    ignoreHeavy: Boolean(race.ignoreHeavy),
    savage: Boolean(race.savage),
    stonecunning: raceId === "hill-dwarf" || raceId === "mountain-dwarf",
    sunlightSensitivity: raceId === "dark-elf",
    breath: raceId === "dragonborn" && dragon ? { ...dragon, damageDice: "2d6" } : null,
    draconic: cls.unarmored === "draconic" ? dragon : null,
    trait: personality.trait,
    ideal: personality.ideal,
    bond: personality.bond,
    flaw: personality.flaw,
    quirks: personality.quirks,
    secretGoal: personality.secretGoal,
    appearance: personality.appearance,
    concept: spec.concept || "",
    voice: {
      engine: "system",
      voiceURI: "",
      lang: "en-US",
      pitch: clamp(pitch, 0.6, 1.6),
      rate: clamp(rate, 0.8, 1.25),
      preset,
    },
    color: spec.color || PARTY_COLORS[preset % PARTY_COLORS.length],
    memory: spec.memory || [],
    createdAt: spec.createdAt || nowIso(),
    updatedAt: nowIso(),
  };
}

export function createRandomCharacter(options = {}) {
  return createCharacter(options, options.rng || cryptoRng);
}

export function rerollPersonality(character, rng = cryptoRng) {
  const backgroundId = BACKGROUNDS[character.backgroundId] ? character.backgroundId : "soldier";
  const quirks = [pick(QUIRKS, rng), pick(QUIRKS, rng)].filter((quirk, index, arr) => arr.indexOf(quirk) === index);
  return {
    ...character,
    trait: pick(TRAITS[backgroundId], rng),
    ideal: pick(IDEALS[backgroundId], rng),
    bond: pick(BONDS[backgroundId], rng),
    flaw: pick(FLAWS[backgroundId], rng),
    quirks,
    secretGoal: pick(SECRETS, rng),
    updatedAt: nowIso(),
  };
}

export function specFromConceptLocal(text, rng = cryptoRng) {
  const source = String(text || "").trim();
  const lower = source.toLowerCase();
  const raceId = matchPattern(lower, [
    [/mountain dwarf/, "mountain-dwarf"],
    [/hill dwarf|\bdwarf/, "hill-dwarf"],
    [/drow|dark elf/, "dark-elf"],
    [/wood elf/, "wood-elf"],
    [/high elf|\belf\b/, "high-elf"],
    [/stout halfling/, "stout-halfling"],
    [/halfling|hobbit/, "lightfoot-halfling"],
    [/half[- ]?orc|\borc\b/, "half-orc"],
    [/half[- ]?elf/, "half-elf"],
    [/rock gnome/, "rock-gnome"],
    [/\bgnome/, "forest-gnome"],
    [/tiefling|infernal/, "tiefling"],
    [/dragonborn/, "dragonborn"],
    [/\bhuman\b/, "human"],
  ]) || pick(RACE_IDS, rng);
  const classId = matchPattern(lower, [
    [/barbarian|berserk|\brage\b/, "barbarian"],
    [/paladin|\boath\b|knight/, "paladin"],
    [/ranger|\bhunter\b|\bscout\b/, "ranger"],
    [/rogue|thief|assassin|burglar/, "rogue"],
    [/wizard|\bmage\b/, "wizard"],
    [/sorcerer|sorcery/, "sorcerer"],
    [/warlock|\bpact\b|patron/, "warlock"],
    [/druid/, "druid"],
    [/bard|minstrel|musician|lute/, "bard"],
    [/monk|martial artist/, "monk"],
    [/cleric|priest|healer|chaplain/, "cleric"],
    [/fighter|soldier|warrior|guard|mercenary/, "fighter"],
  ]) || (/\bcoward|nervous|kind\b/.test(lower) ? "cleric" : pick(CLASS_IDS, rng));
  const backgroundId = matchPattern(lower, [
    [/criminal|thief|smuggler|spy/, "criminal"],
    [/noble|lord|lady|prince|princess|duke/, "noble"],
    [/sage|scholar|librarian|wizard college/, "sage"],
    [/soldier|veteran|army|guard/, "soldier"],
    [/folk|village|farmer|hero of/, "folk-hero"],
    [/priest|cleric|temple|acolyte|monk/, "acolyte"],
  ]) || (classId === "cleric" ? "acolyte" : classId === "rogue" ? "criminal" : pick(BACKGROUND_IDS, rng));
  const named = source.match(/\b(?:named|called|name is)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
  const flaw = /coward|afraid|scared|nervous/.test(lower)
    ? "When the steel comes out, my courage leaves the room first. I cover it with noise."
    : /greed|gold|treasure/.test(lower)
      ? "I will risk a friend for a sure profit, and hate myself after."
      : /arrogant|proud|haughty/.test(lower)
        ? "I need the last word more than I need to be safe."
        : pick(FLAWS[backgroundId] || FLAWS.soldier, rng);
  const secretGoal = /coward|afraid/.test(lower)
    ? "Wants to be seen as brave once, even if they have to stage the moment."
    : /secret/.test(lower)
      ? "Is hiding the real reason they joined this party."
      : pick(SECRETS, rng);
  return {
    raceId,
    classId,
    backgroundId,
    name: named ? named[1] : "",
    concept: source,
    trait: source.slice(0, 240) || pick(TRAITS[backgroundId], rng),
    ideal: pick(IDEALS[backgroundId] || IDEALS.soldier, rng),
    bond: pick(BONDS[backgroundId] || BONDS.soldier, rng),
    flaw,
    quirks: [pick(QUIRKS, rng)],
    secretGoal,
    voiceHint: source,
    appearance: "",
  };
}

function matchPattern(text, pairs) {
  for (const [pattern, id] of pairs) if (pattern.test(text)) return id;
  return "";
}

export function createFromConcept(text, rng = cryptoRng, extra = {}) {
  const spec = specFromConceptLocal(text, rng);
  if (!spec.name) delete spec.name;
  return createCharacter({ ...spec, ...extra }, rng);
}

function wornArmor(character) {
  const named = String(character.armorName || "").toLowerCase();
  if (ARMOR[named]) return { name: named, ...ARMOR[named] };
  for (const item of character.equipment || []) {
    const key = item.toLowerCase();
    if (ARMOR[key]) return { name: key, ...ARMOR[key] };
  }
  return null;
}

export function derive(character) {
  const level = clamp(Number(character.level) || 1, 1, 20);
  const pb = proficiencyBonus(level);
  const mods = {};
  for (const ability of ABILITY_IDS) mods[ability] = abilityMod(character.abilities?.[ability] ?? 10);
  const armor = wornArmor(character);
  const shield = Boolean(character.shield) || (character.equipment || []).some((item) => /^shield|wooden shield/i.test(item));
  let ac = 10 + mods.dex;
  let armorLabel = "Unarmored";
  let stealthDis = false;
  let speed = character.speedBase || 30;
  if (armor) {
    const dex = armor.dex === "full" ? mods.dex : armor.dex === "max2" ? Math.min(2, mods.dex) : 0;
    ac = armor.base + dex;
    armorLabel = armor.name;
    stealthDis = Boolean(armor.stealth);
    if (armor.str && (character.abilities?.str || 10) < armor.str && !character.ignoreHeavy) speed = Math.max(5, speed - 10);
    if (character.fightingStyle === "defense") ac += 1;
  } else if (character.unarmored === "barbarian") {
    ac = 10 + mods.dex + mods.con;
    armorLabel = "Unarmored Defense";
  } else if (character.unarmored === "monk" && !shield) {
    ac = 10 + mods.dex + mods.wis;
    armorLabel = "Unarmored Defense";
  } else if (character.unarmored === "draconic") {
    ac = 13 + mods.dex;
    armorLabel = "Draconic Resilience";
  }
  if (shield && !(character.unarmored === "monk" && !armor)) ac += 2;
  if (shield && character.unarmored === "monk" && !armor) {
    ac = 10 + mods.dex + 2;
    armorLabel = "Unarmored";
  }
  const skillRows = SKILLS.map(([id, name, ability]) => {
    const proficient = (character.skills || []).includes(id);
    const expert = (character.expertise || []).includes(id);
    const mod = mods[ability] + (proficient ? pb : 0) + (expert ? pb : 0);
    return { id, name, ability, mod, proficient, expert };
  });
  const saveRows = ABILITIES.map(([id, name]) => {
    const proficient = (character.saves || []).includes(id);
    return { id, name, mod: mods[id] + (proficient ? pb : 0), proficient };
  });
  const perception = skillRows.find((row) => row.id === "perception");
  const spellMod = character.spells?.ability ? mods[character.spells.ability] : 0;
  return {
    pb,
    mods,
    ac,
    armorLabel,
    shield,
    speed,
    stealthDis,
    initiative: mods.dex,
    passivePerception: 10 + (perception?.mod || 0),
    skills: skillRows,
    saves: saveRows,
    spellAttack: character.spells?.ability ? spellMod + pb : null,
    spellSave: character.spells?.ability ? 8 + spellMod + pb : null,
    spellAbility: character.spells?.ability || "",
  };
}

export function movementFeet(character) {
  return derive(character).speed;
}

export function compactCharacter(character, position = "") {
  const d = derive(character);
  const abs = ABILITY_IDS.map((id) => `${id.toUpperCase()} ${modText(d.mods[id])}`).join(" ");
  const goodSkills = d.skills.filter((row) => row.proficient).map((row) => `${row.name} ${modText(row.mod)}`);
  const slots = character.spells?.slots?.[1];
  const slotText = slots ? `L1 slots ${slots.max - slots.used}/${slots.max}` : "no spell slots";
  const spells = character.spells
    ? `Cantrips: ${(character.spells.cantrips || []).join(", ") || "none"}. ${character.spells.mode === "known" ? "Known" : "Prepared"}: ${(character.spells.prepared?.length ? character.spells.prepared : character.spells.known || []).join(", ") || "none"}.`
    : "";
  return [
    `${character.name} | ${character.race} ${character.className}${character.subclass ? ` (${character.subclass})` : ""} ${character.level} | HP ${character.hp.current}/${character.hp.max}${character.hp.temp ? ` +${character.hp.temp} temp` : ""} | AC ${d.ac} | Speed ${d.speed} ft${position ? ` | at ${position}` : ""}`,
    `${abs} | PB ${modText(d.pb)} | Init ${modText(d.initiative)} | ${slotText}`,
    `Saves: ${d.saves.filter((row) => row.proficient).map((row) => row.name).join(", ")} | Skills: ${goodSkills.join(", ") || "none"}`,
    `Weapon: ${character.weapon?.name || "unarmed"} ${character.weapon?.damage || ""} | ${d.stealthDis ? "Stealth disadvantage. " : ""}${spells}`.trim(),
    `Trait: ${character.trait} Flaw: ${character.flaw} Quirks: ${(character.quirks || []).join("; ")}`,
    `SECRET (never say aloud): ${character.secretGoal}`,
  ].join("\n");
}

function findSpell(label) {
  const text = String(label || "").toLowerCase();
  let found = null;
  for (const [name, info] of Object.entries(SPELLBOOK)) {
    if (text.includes(name)) found = { name, ...info };
  }
  return found;
}

function weaponAbilityMod(character, derived) {
  const weapon = character.weapon || { ability: "str" };
  if (weapon.finesse) return Math.max(derived.mods.str, derived.mods.dex);
  return derived.mods[weapon.ability] || derived.mods.str;
}

export function resolveRoll(character, request = {}, rng = cryptoRng) {
  const kind = String(request.kind || "none").toLowerCase();
  if (!kind || kind === "none") return null;
  const derived = derive(character);
  const label = String(request.label || "").trim();
  const skillId = normalizeSkill(request.skill);
  const ability = normalizeAbility(request.ability) || (skillId ? skillAbility(skillId) : "");
  const spell = findSpell(label);
  let mode = /disadvantage/i.test(label) ? "disadvantage" : /advantage/i.test(label) ? "advantage" : "normal";
  if (character.brave && kind === "save" && ability === "wis" && /fear|fright/i.test(label) && mode === "normal") mode = "advantage";
  if (character.gnomeCunning && kind === "save" && ["int", "wis", "cha"].includes(ability) && /magic|spell|charm/i.test(label) && mode === "normal") mode = "advantage";
  if (character.sunlightSensitivity && /sunlight|daylight/i.test(label) && (kind === "attack" || skillId === "perception") && mode === "normal") mode = "disadvantage";

  if (kind === "check" || kind === "save" || kind === "initiative") {
    let mod = 0;
    let title = "Check";
    if (kind === "initiative") {
      mod = derived.initiative;
      title = "Initiative";
    } else if (kind === "save") {
      const saveAbility = ability || "str";
      const row = derived.saves.find((item) => item.id === saveAbility);
      mod = row ? row.mod : derived.mods[saveAbility];
      title = `${ABILITIES.find(([id]) => id === saveAbility)?.[1] || "Ability"} save`;
    } else if (skillId) {
      const row = derived.skills.find((item) => item.id === skillId);
      mod = row ? row.mod : derived.mods[skillAbility(skillId)];
      if (character.stonecunning && skillId === "history" && /stone|mason|tunnel|dwarf-made/i.test(label)) mod += derived.pb;
      title = row?.name || "Check";
    } else {
      const bare = ability || "str";
      mod = derived.mods[bare];
      title = `${ABILITIES.find(([id]) => id === bare)?.[1] || "Ability"} check`;
    }
    const result = rollD20({
      who: character.name,
      modifier: mod,
      label: label && title !== label ? title : title,
      mode,
      note: label && label.toLowerCase() !== title.toLowerCase() ? label : "",
      kind,
      rng,
      lucky: character.lucky,
    });
    return result;
  }

  if (kind === "attack") {
    if (spell?.save) {
      return {
        announceOnly: true,
        kind,
        headline: `${character.name} calls for a ${spell.save} save against ${titleCase(spell.name)}. The DM rolls the target.`,
        label: titleCase(spell.name),
      };
    }
    if (spell?.auto) {
      return rollDamage(character, derived, { ...request, kind: "damage", label: spell.name }, rng, spell);
    }
    const usingSpell = Boolean(spell?.attack) || (/spell|cantrip|eldritch|bolt/i.test(label) && derived.spellAttack != null && !character.weapon);
    let mod;
    let title;
    if (spell?.attack || (usingSpell && derived.spellAttack != null && spell)) {
      mod = derived.spellAttack;
      title = titleCase(spell.name);
    } else if (/spell/i.test(label) && derived.spellAttack != null) {
      mod = derived.spellAttack;
      title = label || "Spell attack";
    } else {
      mod = weaponAbilityMod(character, derived) + derived.pb;
      if (character.fightingStyle === "archery" && character.weapon?.kind === "ranged") mod += 2;
      title = character.weapon?.name || "Attack";
    }
    return rollD20({
      who: character.name,
      modifier: mod,
      label: title,
      mode,
      note: label && label.toLowerCase() !== title.toLowerCase() ? label : "",
      kind: "attack",
      rng,
      lucky: character.lucky,
    });
  }

  if (kind === "damage" || kind === "heal") {
    return rollDamage(character, derived, request, rng, spell);
  }
  return null;
}

function rollDamage(character, derived, request, rng, spell) {
  const label = String(request.label || "");
  const crit = /crit|critical/i.test(label);
  if (request.kind === "heal" || spell?.heal || /second wind|lay on hands|cure wounds|healing word|goodberry/i.test(label)) {
    return rollHeal(character, derived, label, rng, spell);
  }
  if (/breath/i.test(label) && character.breath) {
    const dice = parseDamage(character.breath.damageDice || "2d6");
    const group = rollGroup({ n: dice.n * (crit ? 2 : 1), sides: dice.sides }, rng);
    const result = buildResult({
      who: character.name,
      groups: [group],
      modifier: 0,
      label: `${character.breath.name} breath (${character.breath.damage})`,
      note: `target ${character.breath.save} save DC ${8 + derived.mods.con + derived.pb}`,
      kind: "damage",
    });
    return result;
  }
  const info = spell && (spell.damage || spell.auto) ? spell : findSpell(label);
  let dice = info?.damage ? parseDamage(info.damage) : parseDamage(character.weapon?.damage || "1d4");
  let modifier = info ? (info.flat || 0) : weaponAbilityMod(character, derived);
  if (!info && character.fightingStyle === "dueling" && character.shield && !character.weapon?.twoHanded) modifier += 2;
  if (!info && /rage/i.test(label) && character.classId === "barbarian" && character.weapon?.kind === "melee") modifier += 2;
  const rerollBelow = !info && character.fightingStyle === "great-weapon" ? 2 : 0;
  let count = dice.n * (crit ? 2 : 1);
  if (crit && character.savage && !info && character.weapon?.kind !== "ranged") count += dice.n > 0 ? 1 : 0;
  const group = rollGroup({ n: Math.max(1, count), sides: dice.sides, rerollBelow }, rng);
  if (info?.auto) modifier = info.flat || 0;
  const title = info ? titleCase(info.name) : (character.weapon?.name || "Damage");
  const notes = [];
  if (crit) notes.push("critical, dice doubled");
  if (crit && character.savage && !info) notes.push("Savage Attacks");
  if (label && label.toLowerCase() !== title.toLowerCase()) notes.push(label);
  const result = buildResult({
    who: character.name,
    groups: [group],
    modifier,
    label: title,
    note: notes.join("; "),
    kind: "damage",
  });
  if (/sneak/i.test(label) && character.classId === "rogue") {
    const sneak = rollGroup({ n: crit ? 2 : 1, sides: 6 }, rng);
    result.groups.push(sneak);
    const extra = sneak.values.reduce((a, b) => a + b, 0);
    result.total += extra;
    result.faces.push(...sneak.values.map((value) => ({ sides: 6, value })));
    result.headline = `${character.name} rolls ${result.groups.map((g) => (g.values.length === 1 ? `d${g.sides} (${g.values[0]})` : `${g.values.length}d${g.sides} (${g.values.join("+")})`)).join(" + ")} ${modifier < 0 ? "-" : "+"} ${Math.abs(modifier)} = ${result.total} — ${title} (Sneak Attack${crit ? "; critical" : ""})`;
  }
  return result;
}

function rollHeal(character, derived, label, rng, spell) {
  if (/lay on hands/i.test(label)) {
    return {
      ...buildResult({ who: character.name, groups: [{ sides: 1, values: [5], rerolled: [] }], modifier: 0, label: "Lay on Hands", kind: "heal" }),
      heal: true,
      headline: `${character.name} uses Lay on Hands for 5 HP (pool is 5 at level 1).`,
      faces: [],
    };
  }
  if (/second wind/i.test(label)) {
    const group = rollGroup({ n: 1, sides: 10 }, rng);
    const modifier = character.level || 1;
    const result = buildResult({ who: character.name, groups: [group], modifier, label: "Second Wind", kind: "heal" });
    result.heal = true;
    return result;
  }
  const info = spell?.heal ? spell : findSpell(label) || { name: "Cure Wounds", heal: true, damage: "1d8", addMod: true, level: 1 };
  if (/goodberry/i.test(label) || info.name === "goodberry") {
    return {
      announceOnly: true,
      heal: true,
      kind: "heal",
      headline: `${character.name} produces 10 goodberries, 1 HP each.`,
      label: "Goodberry",
    };
  }
  const dice = parseDamage(info.damage || "1d8");
  const group = rollGroup(dice, rng);
  let modifier = info.addMod && derived.spellAbility ? derived.mods[derived.spellAbility] || 0 : 0;
  let note = "";
  if (character.subclass === "Life Domain" && (info.level || 1) >= 1) {
    modifier += 2 + (info.level || 1);
    note = "Disciple of Life";
  }
  const result = buildResult({
    who: character.name,
    groups: [group],
    modifier,
    label: titleCase(info.name || "Healing"),
    note,
    kind: "heal",
  });
  result.heal = true;
  return result;
}

function titleCase(value) {
  return String(value || "").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function conceptSchema() {
  return {
    type: "OBJECT",
    properties: {
      name: { type: "STRING" },
      raceId: { type: "STRING", enum: RACE_IDS },
      classId: { type: "STRING", enum: CLASS_IDS },
      backgroundId: { type: "STRING", enum: BACKGROUND_IDS },
      appearance: { type: "STRING" },
      trait: { type: "STRING" },
      ideal: { type: "STRING" },
      bond: { type: "STRING" },
      flaw: { type: "STRING" },
      quirks: { type: "ARRAY", items: { type: "STRING" } },
      secretGoal: { type: "STRING" },
      voiceHint: { type: "STRING" },
    },
    required: ["name", "raceId", "classId", "backgroundId", "appearance", "trait", "ideal", "bond", "flaw", "quirks", "secretGoal", "voiceHint"],
  };
}

export const pack = {
  id: PACK_ID,
  name: "D&D 5e (SRD)",
  createRandomCharacter,
  createFromConcept,
  createCharacter,
  rerollPersonality,
  specFromConceptLocal,
  derive,
  compactCharacter,
  resolveRoll,
  movementFeet,
  conceptSchema,
  colors: PARTY_COLORS,
  voicePresets: VOICE_PRESETS,
  abilities: ABILITIES,
  raceOptions: RACE_IDS.map((id) => ({ id, name: RACES[id].name })),
  classOptions: CLASS_IDS.map((id) => ({ id, name: CLASSES[id].name })),
  backgroundOptions: BACKGROUND_IDS.map((id) => ({ id, name: BACKGROUNDS[id].name })),
};
