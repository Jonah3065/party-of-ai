import { clamp, clear, downloadJson, el, formatWhen, nowIso, prefersReducedMotion, readJsonFile } from "./util.js";
import { cryptoRng, rollPool } from "./dice.js";
import { emptyMap, formatCoord, placeParty, requestMove } from "./grid.js";
import { getPack } from "./rules.js";
import {
  addLog,
  applyMemories,
  buildReportPrompt,
  buildRoundPrompt,
  createSession,
  localReport,
  mergeReport,
  movementBudget,
  normalizeTurns,
  PLAYER_SYSTEM,
  REPORT_SCHEMA,
  REPORT_SYSTEM,
  ROUND_SCHEMA,
  syncTokenNames,
  takeSummary,
} from "./session.js";
import {
  DEFAULT_SETTINGS,
  deleteCharacter,
  deleteSession,
  exportPayload,
  loadCharacters,
  loadSessions,
  loadSettings,
  parseImport,
  saveCharacter,
  saveSession,
  saveSettings,
} from "./storage.js";
import { DEFAULT_MODEL, MODEL_CHOICES, friendlyAiError, generateJson, testApiKey } from "./gemini.js";
import { canListen, canSpeak, loadVoices, speakQueue, startListening, stopSpeaking, unlockSpeech } from "./voice.js";
import { createMapView } from "./map-view.js";

const app = document.querySelector("#app");
const toastEl = document.querySelector("#toast");
const modalRoot = document.querySelector("#modal-root");
const panelRoot = document.querySelector("#panel-root");
const dieRoot = document.querySelector("#die-root");

const S = {
  route: "home",
  settings: { ...DEFAULT_SETTINGS },
  roster: [],
  sessions: [],
  session: null,
  wizard: null,
  draft: null,
  editingId: null,
  reportId: null,
  panel: null,
  sheetId: null,
  busy: false,
  speaking: false,
  status: "",
  listening: null,
  micBase: "",
  skipSpeaking: false,
  cancelRound: false,
  roundAbort: null,
  mapView: null,
  mapMode: "pan",
  tokenDraft: { label: "Goblin", kind: "monster" },
  dice: { sides: 20, count: 1, mod: 0, mode: "normal", secret: false },
  playKey: "",
  confirmResolve: null,
  voices: [],
};

const actions = {
  go: (node) => go(node.dataset.to || "#/"),
  continue: () => continueSession(),
  "new-session": () => startWizard(),
  "theme": (node) => setTheme(node.dataset.theme),
  "save-settings": () => saveSettingsFromForm(),
  "test-key": () => testKey(),
  "clear-key": () => clearKey(),
  "pick-model": (node) => {
    const input = document.getElementById("model");
    if (input) input.value = node.dataset.model;
  },
  export: () => downloadJson(`party-of-ai-${new Date().toISOString().slice(0, 10)}.json`, exportPayload(S.roster, S.sessions)),
  "import-click": () => document.getElementById("import-file")?.click(),
  "wizard-size": (node) => setWizardSize(Number(node.dataset.dir)),
  "wizard-next": () => wizardNext(),
  "wizard-back": () => { S.wizard.step = "count"; paint(); },
  "slot-source": (node) => setSlotSource(Number(node.dataset.i), node.dataset.source),
  "slot-reroll": (node) => rerollSlot(Number(node.dataset.i), "all"),
  "slot-personality": (node) => rerollSlot(Number(node.dataset.i), "personality"),
  "slot-lock": (node) => toggleLock(Number(node.dataset.i)),
  "slot-build": (node) => buildCustom(Number(node.dataset.i)),
  "slot-open": (node) => openSheet(node.dataset.id),
  "reroll-open": () => rerollUnlocked(),
  begin: () => beginSession(),
  send: () => sendDm(),
  mic: () => toggleMic(),
  "stop-round": () => stopRound(),
  "skip-speak": () => { S.skipSpeaking = true; stopSpeaking(); },
  menu: () => openMenu(),
  "toggle-mute": () => {
    S.settings = saveSettings({ ...S.settings, muted: !S.settings.muted });
    closeModal();
    toast(S.settings.muted ? "Voices muted." : "Voices on.");
    refreshPlay();
  },
  "end-session": () => endSession(),
  "close-modal": () => closeModal(),
  "confirm-yes": () => settleConfirm(true),
  "confirm-no": () => settleConfirm(false),
  address: (node) => {
    if (!S.session) return;
    S.session.addressId = node.dataset.id || "";
    scheduleSave();
    refreshPlay();
  },
  "open-panel": (node) => openPanel(node.dataset.panel),
  "close-panel": () => closePanel(),
  "map-mode": (node) => {
    S.mapMode = node.dataset.mode;
    S.mapView?.setMode(S.mapMode);
    markMapModes();
  },
  "map-zoom": (node) => S.mapView?.zoomBy(Number(node.dataset.factor)),
  "map-reset": () => S.mapView?.resetView(),
  "map-clear": () => clearMap(),
  hp: (node) => changeHp(node),
  rest: (node) => restCharacter(node.dataset.id),
  slot: (node) => toggleSlot(node),
  "save-roster": (node) => saveToRoster(node.dataset.id),
  "voice-test": (node) => testVoice(node.dataset.id),
  "apply-heal": (node) => offerHeal(Number(node.dataset.amount), node.dataset.log),
  "pick-heal": (node) => applyHealTo(node.dataset.id, Number(node.dataset.amount), node.dataset.log),
  "roll-dm": () => rollDmDice(),
  "dice-mode": (node) => {
    S.dice.mode = node.dataset.mode;
    renderPanel();
  },
  "dice-sides": (node) => {
    S.dice.sides = Number(node.dataset.sides);
    renderPanel();
  },
  "dice-step": (node) => stepDice(node.dataset.key, Number(node.dataset.dir)),
  "dice-secret": () => {
    S.dice.secret = !S.dice.secret;
    renderPanel();
  },
  initiative: () => rollInitiative(),
  "delete-character": () => deleteCurrentCharacter(),
  "save-edit": () => saveEdit(),
  "delete-session": (node) => removeSession(node.dataset.id),
  resume: (node) => resumeSession(node.dataset.id),
  "open-report": (node) => go(`#/report/${node.dataset.id}`),
};

document.body.addEventListener("click", (event) => {
  const node = event.target.closest("[data-act]");
  if (!node || node.disabled) return;
  const run = actions[node.dataset.act];
  if (run) run(node, event);
});

document.body.addEventListener("input", (event) => {
  const target = event.target;
  if (target.dataset.field === "custom" && S.wizard) {
    S.wizard.slots[Number(target.dataset.i)].customText = target.value;
  }
  if (target.id === "session-title" && S.session) {
    S.session.title = target.value.slice(0, 80);
    scheduleSave();
  }
  if (target.dataset.tokenField) S.tokenDraft[target.dataset.tokenField] = target.value;
  if (target.dataset.hpInput) setHpFromInput(target);
  if (target.dataset.bind && S.draft) bindDraft(target);
  if (target.dataset.voice && S.panel === "sheet") bindVoice(target);
});

document.body.addEventListener("change", async (event) => {
  const target = event.target;
  if (target.id === "import-file" && target.files?.[0]) {
    await importFile(target.files[0]);
    target.value = "";
  }
  if (target.dataset.act === "saved-pick") pickSaved(target);
  if (target.dataset.tokenField) S.tokenDraft[target.dataset.tokenField] = target.value;
  if (target.dataset.hpInput) setHpFromInput(target);
  if (target.id === "map-size") resizeMap(target);
  if (target.dataset.voice && S.panel === "sheet") bindVoice(target);
  if (target.dataset.bind && S.draft) {
    bindDraft(target);
    if (target.dataset.bind === "raceId" || target.dataset.bind === "classId" || target.dataset.bind === "backgroundId") {
      const rules = rulesPack();
      const race = rules.raceOptions.find((item) => item.id === S.draft.raceId);
      const cls = rules.classOptions.find((item) => item.id === S.draft.classId);
      const bg = rules.backgroundOptions.find((item) => item.id === S.draft.backgroundId);
      if (race) S.draft.race = race.name;
      if (cls) S.draft.className = cls.name;
      if (bg) S.draft.background = bg.name;
    }
  }
});

document.body.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && event.target.id === "dm-input") {
    event.preventDefault();
    sendDm();
  }
});

window.addEventListener("hashchange", onRoute);
window.addEventListener("pagehide", () => { if (S.session) saveSession(S.session); });

boot();

async function boot() {
  S.settings = loadSettings();
  applyTheme(S.settings.theme);
  try {
    S.roster = await loadCharacters();
    S.sessions = await loadSessions();
  } catch (error) {
    toast("Saved games could not be opened on this device.");
    console.error(error);
  }
  S.voices = await loadVoices();
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
  onRoute();
}

function onRoute() {
  const parts = (location.hash.replace(/^#/, "") || "/").split("/").filter(Boolean);
  S.editingId = null;
  S.reportId = null;
  closePanel();
  closeModal();
  if (parts[0] === "settings") S.route = "settings";
  else if (parts[0] === "roster" && parts[1]) {
    S.route = "edit";
    S.editingId = decodeURIComponent(parts[1]);
  } else if (parts[0] === "roster") S.route = "roster";
  else if (parts[0] === "new") S.route = "new";
  else if (parts[0] === "play") S.route = "play";
  else if (parts[0] === "history") S.route = "history";
  else if (parts[0] === "report" && parts[1]) {
    S.route = "report";
    S.reportId = decodeURIComponent(parts[1]);
  } else S.route = "home";
  if (S.route === "play") {
    const active = S.session?.status === "active" ? S.session : S.sessions.find((session) => session.status === "active");
    if (!active) {
      toast("No session is in progress.");
      go("#/");
      return;
    }
    S.session = active;
  } else S.playKey = "";
  if (S.route === "edit") {
    const found = S.roster.find((character) => character.id === S.editingId);
    S.draft = found ? structuredClone(found) : null;
  }
  paint();
}

function go(hash) {
  const next = hash.startsWith("#") ? hash : `#${hash}`;
  if (location.hash === next) onRoute();
  else location.hash = next;
}

function paint() {
  if (S.route === "play") {
    if (S.playKey !== S.session?.id) paintPlay();
    else refreshPlay();
    return;
  }
  S.playKey = "";
  if (S.route === "home") paintHome();
  else if (S.route === "settings") paintSettings();
  else if (S.route === "roster") paintRoster();
  else if (S.route === "edit") paintEdit();
  else if (S.route === "new") paintWizard();
  else if (S.route === "history") paintHistory();
  else if (S.route === "report") paintReport();
}

function paintHome() {
  const active = S.sessions.find((session) => session.status === "active");
  app.replaceChildren(
    bar("Party of AI"),
    el("main", { class: "screen" }, [
      el("section", { class: "hero" }, [
        el("h1", {}, "Party of AI"),
        el("p", { class: "lede" }, "You are the dungeon master. Up to six AI characters play the party: they talk, argue, move, and ask for real dice."),
      ]),
      !S.settings.apiKey ? el("p", { class: "help" }, "Add a free Gemini key in Settings before the first scene. Characters, the map, and dice work without it.") : null,
      el("div", { class: "stack" }, [
        active ? el("button", { class: "btn primary block", type: "button", "data-act": "continue" }, `Continue · ${active.title}`) : null,
        el("button", { class: "btn block", type: "button", "data-act": "new-session" }, "New session"),
        el("button", { class: "btn block", type: "button", "data-act": "go", "data-to": "#/roster" }, "Roster"),
        el("button", { class: "btn block", type: "button", "data-act": "go", "data-to": "#/history" }, "Past sessions"),
        el("button", { class: "btn block", type: "button", "data-act": "go", "data-to": "#/settings" }, "Settings"),
      ]),
    ]),
  );
}

function paintSettings() {
  const key = S.settings.apiKey || "";
  app.replaceChildren(
    bar("Settings", true),
    el("main", { class: "screen" }, [
      el("section", { class: "card stack" }, [
        el("h2", {}, "Gemini"),
        el("p", { class: "help" }, "The key stays on this device and is sent only to Google. One request covers the whole party each round."),
        el("label", { for: "api-key" }, key ? `API key · saved, ends in ${key.slice(-4)}` : "API key"),
        el("input", { id: "api-key", class: "field", type: "password", autocomplete: "off", autocapitalize: "off", spellcheck: "false", placeholder: key ? "Paste a replacement key" : "Paste your key" }),
        el("div", { class: "row" }, [
          el("button", { class: "btn primary", type: "button", "data-act": "test-key" }, "Test key"),
          el("button", { class: "btn", type: "button", "data-act": "save-settings" }, "Save"),
          key ? el("button", { class: "btn ghost", type: "button", "data-act": "clear-key" }, "Clear key") : null,
        ]),
        el("label", { for: "model" }, "Model"),
        el("input", { id: "model", class: "field", value: S.settings.model || DEFAULT_MODEL, autocapitalize: "off", spellcheck: "false" }),
        el("div", { class: "chips" }, MODEL_CHOICES.map((model) => el("button", { class: "chip", type: "button", "data-act": "pick-model", "data-model": model }, model))),
        el("p", { class: "help" }, "Free-tier default is gemini-3.8-flash. If the daily limit hits, try gemini-3.5-flash-lite."),
      ]),
      el("section", { class: "card stack" }, [
        el("h2", {}, "Appearance"),
        el("div", { class: "seg" }, ["system", "light", "dark"].map((theme) => el("button", {
          type: "button",
          class: S.settings.theme === theme ? "on" : "",
          "data-act": "theme",
          "data-theme": theme,
        }, theme[0].toUpperCase() + theme.slice(1)))),
        el("p", { class: "help" }, S.settings.muted ? "Voices are muted. You can unmute from the session menu." : "Each character keeps a pitch and rate. Mute is in the session menu."),
      ]),
      el("section", { class: "card stack" }, [
        el("h2", {}, "Backup"),
        el("p", { class: "help" }, "Export characters and sessions as JSON. The API key is not included."),
        el("div", { class: "row" }, [
          el("button", { class: "btn", type: "button", "data-act": "export" }, "Export"),
          el("button", { class: "btn", type: "button", "data-act": "import-click" }, "Import"),
        ]),
        el("input", { id: "import-file", class: "file", type: "file", accept: "application/json,.json" }),
      ]),
      el("p", { class: "help" }, "Rules: D&D 5e, SRD 5.1 only. The rules live in a swappable pack so another system can be added later. Voices use this device today; the character record leaves room for a later voice engine."),
    ]),
  );
}

function paintRoster() {
  app.replaceChildren(
    bar("Roster", true),
    el("main", { class: "screen stack" }, [
      S.roster.length ? null : el("p", { class: "help" }, "No saved characters yet. Save someone from a session and they keep their sheet, voice, and a short memory."),
      ...S.roster.map((character) => el("article", { class: "card" }, [
        el("div", { class: "split" }, [
          el("div", { class: "who" }, [
            el("span", { class: "dot", style: `--who:${character.color}` }),
            el("span", {}, character.name),
          ]),
          el("button", { class: "btn tiny", type: "button", "data-act": "go", "data-to": `#/roster/${encodeURIComponent(character.id)}` }, "Edit"),
        ]),
        el("p", { class: "muted" }, `${character.race} ${character.className} ${character.level} · ${(character.memory || []).length} memories`),
        character.trait ? el("p", {}, character.trait) : null,
      ])),
    ]),
  );
}

function paintEdit() {
  if (!S.draft) {
    app.replaceChildren(bar("Roster", true), el("main", { class: "screen" }, [el("p", {}, "That character is not on this device.")]));
    return;
  }
  const character = S.draft;
  const rules = rulesPack();
  const derived = rules.derive(character);
  app.replaceChildren(
    bar(character.name, true),
    el("main", { class: "screen", id: "edit-form" }, [
      field("Name", el("input", { id: "ed-name", class: "field", "data-bind": "name", value: character.name })),
      selectField("Race", "raceId", rules.raceOptions, character.raceId),
      selectField("Class", "classId", rules.classOptions, character.classId),
      selectField("Background", "backgroundId", rules.backgroundOptions, character.backgroundId),
      field("Level", el("input", { class: "field", type: "number", min: "1", max: "20", "data-bind": "level", value: character.level })),
      el("p", { id: "ed-ac", class: "help" }, `AC ${derived.ac} · Speed ${derived.speed} ft · Proficiency ${signedPlain(derived.pb)}`),
      el("p", { class: "help" }, "Changing race or class updates the label. It does not rebuild equipment. Reroll from a new session for a fresh kit."),
      el("div", { class: "ability-grid" }, rules.abilities.map(([id, name]) => field(name, el("input", {
        class: "field", type: "number", min: "1", max: "20", "data-bind": `abilities.${id}`, value: character.abilities[id],
      })))),
      field("HP now", el("input", { class: "field", type: "number", "data-bind": "hp.current", value: character.hp.current })),
      field("HP max", el("input", { class: "field", type: "number", "data-bind": "hp.max", value: character.hp.max })),
      area("Appearance", "appearance", character.appearance),
      area("Trait", "trait", character.trait),
      area("Ideal", "ideal", character.ideal),
      area("Bond", "bond", character.bond),
      area("Flaw", "flaw", character.flaw),
      area("Quirks", "quirksText", (character.quirks || []).join("\n")),
      area("Secret goal", "secretGoal", character.secretGoal),
      area("Equipment, one item per line", "gearText", (character.equipment || []).join("\n")),
      el("button", { class: "btn primary block", type: "button", "data-act": "save-edit" }, "Save character"),
      el("button", { class: "btn danger block", type: "button", "data-act": "delete-character" }, "Delete from roster"),
    ]),
  );
}

function paintWizard() {
  if (!S.wizard) startWizard(false);
  const wizard = S.wizard;
  if (wizard.step === "count") {
    app.replaceChildren(
      bar("New session", true),
      el("main", { class: "screen" }, [
        el("section", { class: "card stack" }, [
          el("h2", {}, "How many players?"),
          el("div", { class: "row" }, [
            el("button", { class: "icon-btn", type: "button", "data-act": "wizard-size", "data-dir": "-1", "aria-label": "Fewer players" }, "−"),
            el("strong", { style: "font-size:32px; min-width:2ch; text-align:center" }, String(wizard.size)),
            el("button", { class: "icon-btn", type: "button", "data-act": "wizard-size", "data-dir": "1", "aria-label": "More players" }, "+"),
          ]),
          el("p", { class: "help" }, "One to six. You can lock a seat and reroll the others."),
          el("button", { class: "btn primary block", type: "button", "data-act": "wizard-next" }, "Meet the party"),
        ]),
      ]),
    );
    return;
  }
  const rules = rulesPack();
  app.replaceChildren(
    bar("The party", true),
    el("main", { class: "screen stack" }, [
      el("div", { class: "row" }, [
        el("button", { class: "btn tiny ghost", type: "button", "data-act": "wizard-back" }, "Party size"),
        el("button", { class: "btn tiny", type: "button", "data-act": "reroll-open" }, "Reroll unlocked"),
      ]),
      ...wizard.slots.map((slot, index) => wizardCard(slot, index, rules)),
      el("button", { class: "btn primary block", type: "button", "data-act": "begin" }, "Begin session"),
    ]),
  );
}

function wizardCard(slot, index, rules) {
  const character = slot.character;
  const derived = character ? rules.derive(character) : null;
  return el("article", { class: "card stack" }, [
    el("div", { class: "split" }, [
      el("div", { class: "who" }, [
        el("span", { class: "dot", style: `--who:${character?.color || rules.colors[index]}` }),
        el("strong", {}, character?.name || "Empty seat"),
      ]),
      el("button", { class: `btn tiny${slot.lock ? " primary" : ""}`, type: "button", "data-act": "slot-lock", "data-i": String(index) }, slot.lock ? "Locked" : "Lock"),
    ]),
    character ? el("p", { class: "muted" }, `${character.race} ${character.className} · HP ${character.hp.current}/${character.hp.max} · AC ${derived.ac}`) : null,
    el("div", { class: "seg" }, ["random", "saved", "custom"].map((source) => el("button", {
      type: "button",
      class: slot.source === source ? "on" : "",
      "data-act": "slot-source",
      "data-source": source,
      "data-i": String(index),
    }, source === "random" ? "Random" : source === "saved" ? "Saved" : "Custom"))),
    slot.source === "saved" ? savedPicker(slot, index) : null,
    slot.source === "custom" ? el("textarea", { "data-field": "custom", "data-i": String(index), placeholder: "A nervous halfling cleric who is secretly a coward" }, slot.customText) : null,
    slot.source === "custom" ? el("button", { class: "btn", type: "button", "data-act": "slot-build", "data-i": String(index) }, S.busy ? "Building…" : "Build character") : null,
    slot.source === "random" ? el("div", { class: "row" }, [
      el("button", { class: "btn tiny", type: "button", "data-act": "slot-reroll", "data-i": String(index), disabled: slot.lock }, "Reroll"),
      el("button", { class: "btn tiny", type: "button", "data-act": "slot-personality", "data-i": String(index), disabled: slot.lock }, "Personality only"),
    ]) : null,
    character ? el("p", {}, character.trait) : null,
    character ? el("p", { class: "secret" }, `Secret: ${character.secretGoal}`) : null,
    character ? el("button", { class: "btn tiny", type: "button", "data-act": "slot-open", "data-id": character.id }, "Sheet") : null,
  ]);
}

function savedPicker(slot, index) {
  const options = [el("option", { value: "" }, "Choose a saved character"), ...S.roster.map((character) => el("option", {
    value: character.id,
    selected: slot.rosterId === character.id,
  }, `${character.name} · ${character.race} ${character.className}`))];
  return el("select", { class: "field", "data-act": "saved-pick", "data-i": String(index) }, options);
}

function paintPlay() {
  S.playKey = S.session.id;
  const session = S.session;
  app.replaceChildren(
    el("header", { class: "topbar" }, [
      el("button", { class: "icon-btn", type: "button", "data-act": "go", "data-to": "#/", "aria-label": "Home" }, "←"),
      el("input", { id: "session-title", class: "title-input", value: session.title, "aria-label": "Session title" }),
      el("button", { class: "btn tiny", type: "button", "data-act": "menu" }, "Menu"),
    ]),
    el("div", { class: "play" }, [
      el("div", { class: "log", id: "log", "aria-live": "polite" }, logNodes()),
      el("div", { class: "address", id: "address" }, addressNodes()),
      el("div", { class: "statusline", id: "statusline" }, statusNodes()),
      el("div", { class: "composer" }, [
        el("div", { class: "composer-row" }, [
          el("button", { id: "mic", class: "icon-btn", type: "button", "data-act": "mic", "aria-label": "Talk" }, "Mic"),
          el("textarea", { id: "dm-input", rows: "2", placeholder: "Describe what happens…" }),
          el("button", { id: "send", class: "btn primary", type: "button", "data-act": "send" }, "Send"),
        ]),
        el("div", { class: "toolrow" }, [
          el("button", { class: "btn", type: "button", "data-act": "open-panel", "data-panel": "dice" }, "Dice"),
          el("button", { class: "btn", type: "button", "data-act": "open-panel", "data-panel": "map" }, "Map"),
          el("button", { class: "btn", type: "button", "data-act": "open-panel", "data-panel": "party" }, "Party"),
        ]),
      ]),
    ]),
  );
  const log = document.getElementById("log");
  if (log) log.scrollTop = log.scrollHeight;
}

function refreshPlay() {
  const log = document.getElementById("log");
  if (!log || S.route !== "play") return;
  const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
  log.replaceChildren(...logNodes());
  if (stick) log.scrollTop = log.scrollHeight;
  document.getElementById("address")?.replaceChildren(...addressNodes());
  document.getElementById("statusline")?.replaceChildren(...statusNodes());
  const send = document.getElementById("send");
  if (send) send.disabled = S.busy;
  document.getElementById("mic")?.classList.toggle("hot", Boolean(S.listening));
}

function logNodes() {
  if (!S.session.log.length) {
    return [el("p", { class: "help" }, "Describe the scene. The party answers in character, one after another.")];
  }
  return S.session.log.map(renderEntry);
}

function renderEntry(entry) {
  if (entry.type === "dm") return el("article", { class: "bubble dm" }, entry.text);
  if (entry.type === "system") return el("article", { class: "bubble system" }, entry.text);
  if (entry.type === "roll") {
    const klass = `bubble roll${entry.roll?.crit ? " crit" : ""}${entry.roll?.fumble ? " fumble" : ""}`;
    return el("article", { class: klass }, [
      el("div", {}, entry.text),
      entry.heal && !entry.applied ? el("button", {
        class: "btn tiny",
        type: "button",
        "data-act": "apply-heal",
        "data-amount": String(entry.heal),
        "data-log": entry.id,
      }, `Apply ${entry.heal} HP`) : null,
    ]);
  }
  return el("article", {
    class: `bubble player${entry.speaking ? " speaking" : ""}`,
    style: `--who:${entry.color || "var(--accent)"}`,
    dataset: { speaker: entry.characterId || "" },
  }, [
    el("div", { class: "who" }, [
      el("span", { class: "dot" }),
      entry.name,
    ]),
    entry.text ? el("p", {}, entry.text) : null,
    entry.action ? el("p", { class: "action" }, entry.action) : null,
  ]);
}

function addressNodes() {
  const chips = [el("button", {
    class: `chip${S.session.addressId ? "" : " on"}`,
    type: "button",
    "data-act": "address",
    "data-id": "",
  }, "Everyone")];
  for (const character of S.session.characters) {
    chips.push(el("button", {
      class: `chip${S.session.addressId === character.id ? " on" : ""}`,
      type: "button",
      "data-act": "address",
      "data-id": character.id,
    }, character.name.split(" ")[0]));
  }
  return chips;
}

function statusNodes() {
  return [
    el("span", { id: "status" }, S.status),
    S.busy ? el("button", { id: "stop-round", class: "btn tiny", type: "button", "data-act": "stop-round" }, "Stop") : null,
    S.speaking ? el("button", { id: "skip-speak", class: "btn tiny", type: "button", "data-act": "skip-speak" }, "Skip voices") : null,
  ];
}

function paintHistory() {
  app.replaceChildren(
    bar("Past sessions", true),
    el("main", { class: "screen stack" }, [
      S.sessions.length ? null : el("p", { class: "help" }, "Ended sessions and their report cards land here."),
      ...S.sessions.map((session) => el("article", { class: "card stack" }, [
        el("div", { class: "split" }, [
          el("strong", {}, session.title || "Session"),
          el("span", { class: "muted" }, session.report ? `${session.report.score}/100` : session.status === "active" ? "In progress" : "Ended"),
        ]),
        el("p", { class: "muted" }, `${formatWhen(session.updatedAt)} · ${(session.characters || []).map((character) => character.name.split(" ")[0]).join(", ")}`),
        el("div", { class: "row" }, [
          session.status === "active" ? el("button", { class: "btn tiny primary", type: "button", "data-act": "resume", "data-id": session.id }, "Resume") : null,
          session.report ? el("button", { class: "btn tiny", type: "button", "data-act": "open-report", "data-id": session.id }, "Report card") : null,
          el("button", { class: "btn tiny danger", type: "button", "data-act": "delete-session", "data-id": session.id }, "Delete"),
        ]),
      ])),
    ]),
  );
}

function paintReport() {
  const session = S.sessions.find((item) => item.id === S.reportId) || (S.session?.id === S.reportId ? S.session : null);
  if (!session?.report) {
    app.replaceChildren(bar("Report", true), el("main", { class: "screen" }, [el("p", {}, "That report is not on this device.")]));
    return;
  }
  const report = session.report;
  const categories = [
    ["Pacing", report.pacing],
    ["Spotlight balance", report.spotlight],
    ["Description & immersion", report.description],
    ["Rules fairness", report.fairness],
    ["Player agency", report.agency],
    ["Fun", report.fun],
  ];
  const maxCount = Math.max(1, ...report.counts.map((row) => row.count));
  app.replaceChildren(
    bar(session.title, true),
    el("main", { class: "screen" }, [
      el("p", { class: "score" }, String(report.score)),
      el("p", { class: "muted" }, report.source === "ai" ? "Out of 100, with notes from the table." : "Out of 100, from the session notes on this device."),
      el("section", { class: "card stack" }, categories.map(([label, value]) => el("div", { class: "split" }, [
        el("span", {}, label),
        stars(value),
      ]))),
      el("section", { class: "card stack" }, [
        el("h2", {}, "Who spoke"),
        el("div", { class: "bars" }, report.counts.map((row) => el("div", { class: "bar-row" }, [
          el("span", {}, row.name.split(" ")[0]),
          el("div", { class: "bar" }, [el("span", { style: `width:${Math.round((row.count / maxCount) * 100)}%` })]),
          el("span", {}, String(row.count)),
        ]))),
        el("p", { class: "help" }, "Spotlight uses these counts, not the model's opinion."),
      ]),
      el("section", { class: "card stack" }, [
        el("h2", {}, "In their words"),
        ...report.funNotes.map((note) => el("div", {}, [
          el("div", { class: "split" }, [el("strong", {}, note.name), stars(note.stars)]),
          el("p", {}, `“${note.quote}”`),
        ])),
      ]),
      el("section", { class: "card" }, [
        el("h2", {}, "Do more of this"),
        el("ul", {}, report.doMore.map((item) => el("li", {}, item))),
      ]),
      el("section", { class: "card" }, [
        el("h2", {}, "Try this next time"),
        el("ul", {}, report.tryNext.map((item) => el("li", {}, item))),
      ]),
      el("details", { class: "card" }, [
        el("summary", {}, "Read the log"),
        el("div", { class: "stack" }, (session.log || []).map(renderEntry)),
      ]),
    ]),
  );
}

function stars(value) {
  const n = clamp(Number(value) || 0, 0, 5);
  const node = el("span", { class: "stars", "aria-label": `${n} out of 5` });
  for (let i = 1; i <= 5; i++) node.append(el("span", { class: i <= n ? "on" : "" }, "★"));
  return node;
}

function bar(title, back) {
  return el("header", { class: "topbar" }, [
    back ? el("button", { class: "icon-btn", type: "button", "data-act": "go", "data-to": backTarget(), "aria-label": "Back" }, "←") : null,
    el("h1", { class: "brand grow" }, title),
  ]);
}

function backTarget() {
  if (S.route === "edit") return "#/roster";
  if (S.route === "report") return "#/history";
  return "#/";
}

function field(label, control) {
  return el("label", { class: "stack" }, [el("span", { class: "label" }, label), control]);
}

function area(label, bind, value) {
  return field(label, el("textarea", { "data-bind": bind }, value || ""));
}

function selectField(label, bind, options, current) {
  return field(label, el("select", { class: "field", "data-bind": bind }, options.map((option) => el("option", {
    value: option.id,
    selected: option.id === current,
  }, option.name))));
}

function rulesPack() {
  return getPack(S.session?.rulesId || S.settings.rulesId || "dnd5e");
}

function signedPlain(n) {
  return n >= 0 ? `+${n}` : `${n}`;
}

function setTheme(theme) {
  S.settings = saveSettings({ ...S.settings, theme });
  applyTheme(theme);
  paint();
}

function applyTheme(theme) {
  if (!theme || theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  const dark = theme === "dark" || (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#12110f" : "#0e6b62");
}

function saveSettingsFromForm() {
  const typed = document.getElementById("api-key")?.value.trim() || "";
  const model = document.getElementById("model")?.value.trim() || DEFAULT_MODEL;
  S.settings = saveSettings({
    ...S.settings,
    apiKey: typed || S.settings.apiKey,
    model,
  });
  toast("Settings saved on this device.");
  paintSettings();
}

async function testKey() {
  const typed = document.getElementById("api-key")?.value.trim() || "";
  const model = document.getElementById("model")?.value.trim() || DEFAULT_MODEL;
  const key = typed || S.settings.apiKey;
  if (!key) return toast("Paste a key first.");
  toast("Testing the key…");
  try {
    await testApiKey(key, model);
    S.settings = saveSettings({ ...S.settings, apiKey: key, model });
    toast("The key works.");
    paintSettings();
  } catch (error) {
    toast(friendlyAiError(error));
  }
}

function clearKey() {
  S.settings = saveSettings({ ...S.settings, apiKey: "" });
  toast("Key removed from this device.");
  paintSettings();
}

async function importFile(file) {
  try {
    const payload = parseImport(await readJsonFile(file));
    const ok = await ask(`Merge ${payload.characters.length} characters and ${payload.sessions.length} sessions into this device?`);
    if (!ok) return;
    for (const character of payload.characters) await saveCharacter(character);
    for (const session of payload.sessions) await saveSession(session);
    S.roster = await loadCharacters();
    S.sessions = await loadSessions();
    toast("Import finished.");
    paint();
  } catch (error) {
    toast(error.message || "Import failed.");
  }
}

function startWizard(navigate = true) {
  S.wizard = { step: "count", size: 4, slots: [] };
  if (navigate) go("#/new");
}

function setWizardSize(dir) {
  S.wizard.size = clamp((S.wizard.size || 4) + dir, 1, 6);
  paint();
}

function wizardNext() {
  ensureSlots();
  S.wizard.step = "party";
  paint();
}

function ensureSlots() {
  const wizard = S.wizard;
  while (wizard.slots.length < wizard.size) {
    const index = wizard.slots.length;
    const character = freshCharacter(index, wizard.slots.map((slot) => slot.character?.name));
    wizard.slots.push({ lock: false, source: "random", customText: "", rosterId: "", character });
  }
  while (wizard.slots.length > wizard.size) {
    const unlocked = wizard.slots.findIndex((slot) => !slot.lock);
    if (unlocked >= 0) wizard.slots.splice(unlocked, 1);
    else wizard.slots.pop();
  }
}

function styleCharacter(character, index, source) {
  const rules = rulesPack();
  const preset = rules.voicePresets[index % rules.voicePresets.length];
  character.color = rules.colors[index % rules.colors.length];
  character.voice = {
    engine: "system",
    voiceURI: character.voice?.voiceURI || "",
    lang: character.voice?.lang || "en-US",
    pitch: source === "custom" && character.voice ? character.voice.pitch : preset.pitch,
    rate: source === "custom" && character.voice ? character.voice.rate : preset.rate,
    preset: index,
  };
  return character;
}

function nameClash(name, existing) {
  const first = name.split(/\s+/)[0].toLowerCase();
  const full = name.toLowerCase();
  return existing.filter(Boolean).some((item) => {
    const other = item.toLowerCase();
    return other === full || other.split(/\s+/)[0] === first;
  });
}

function uniqueName(name, existing) {
  let candidate = name;
  let n = 2;
  while (nameClash(candidate, existing)) {
    const parts = name.split(/\s+/);
    candidate = [`${parts[0]}${n}`, ...parts.slice(1)].join(" ");
    n += 1;
  }
  return candidate;
}

function freshCharacter(index, existingNames) {
  const rules = rulesPack();
  let character = styleCharacter(rules.createRandomCharacter({ voicePreset: index }), index, "random");
  for (let attempt = 0; attempt < 12 && nameClash(character.name, existingNames); attempt += 1) {
    character = styleCharacter(rules.createRandomCharacter({ voicePreset: index }), index, "random");
  }
  character.name = uniqueName(character.name, existingNames);
  return character;
}

function setSlotSource(index, source) {
  const slot = S.wizard.slots[index];
  if (!slot || slot.lock) return;
  slot.source = source;
  if (source === "random" && !slot.character) {
    slot.character = freshCharacter(index, S.wizard.slots.filter((_, i) => i !== index).map((item) => item.character?.name));
  }
  if (source === "saved") slot.character = slot.rosterId ? slot.character : null;
  paint();
}

function rerollSlot(index, mode) {
  const slot = S.wizard.slots[index];
  if (!slot || slot.lock) return;
  const rules = rulesPack();
  if (mode === "personality" && slot.character) {
    const voice = slot.character.voice;
    const color = slot.character.color;
    slot.character = rules.rerollPersonality(slot.character);
    slot.character.voice = voice;
    slot.character.color = color;
  } else if (slot.source === "custom" && slot.customText.trim()) {
    slot.character = styleCharacter(rules.createFromConcept(slot.customText, cryptoRng, { voicePreset: index }), index, "custom");
  } else {
    slot.source = "random";
    slot.character = freshCharacter(index, S.wizard.slots.filter((_, i) => i !== index).map((item) => item.character?.name));
  }
  paint();
}

function rerollUnlocked() {
  S.wizard.slots.forEach((slot, index) => { if (!slot.lock) rerollSlot(index, "all"); });
}

function toggleLock(index) {
  const slot = S.wizard.slots[index];
  if (!slot) return;
  slot.lock = !slot.lock;
  paint();
}

function pickSaved(select) {
  const slot = S.wizard.slots[Number(select.dataset.i)];
  const found = S.roster.find((character) => character.id === select.value);
  slot.rosterId = select.value;
  slot.source = "saved";
  slot.character = found ? structuredClone(found) : null;
  if (slot.character) slot.character.rosterId = found.id;
  paint();
}

async function buildCustom(index) {
  const slot = S.wizard.slots[index];
  if (!slot || slot.lock) return;
  const text = (slot.customText || "").trim();
  if (!text) return toast("Describe the character first.");
  const rules = rulesPack();
  S.busy = true;
  paint();
  try {
    if (!S.settings.apiKey) {
      slot.character = styleCharacter(rules.createFromConcept(text, cryptoRng, { voicePreset: index }), index, "custom");
      slot.source = "custom";
      toast("Built on this device from your description. A Gemini key lets the model interpret it.");
    } else {
      const spec = await generateJson({
        apiKey: S.settings.apiKey,
        model: S.settings.model || DEFAULT_MODEL,
        system: "Build one original level-1 SRD 5e character that matches the description. Use only the allowed race, class, and background ids. Do not copy published character text.",
        prompt: text,
        schema: rules.conceptSchema(),
        temperature: 0.8,
        maxOutputTokens: 800,
      });
      const local = rules.specFromConceptLocal(text);
      slot.character = rules.createCharacter({
        ...local,
        ...spec,
        name: spec.name || local.name || undefined,
        quirks: Array.isArray(spec.quirks) && spec.quirks.length ? spec.quirks.slice(0, 2) : local.quirks,
        concept: text,
        voiceHint: spec.voiceHint || text,
        voicePreset: index,
      });
      styleCharacter(slot.character, index, "custom");
      slot.source = "custom";
    }
    slot.character.name = uniqueName(slot.character.name, S.wizard.slots.filter((_, i) => i !== index).map((item) => item.character?.name));
  } catch (error) {
    slot.character = styleCharacter(rules.createFromConcept(text, cryptoRng, { voicePreset: index }), index, "custom");
    slot.source = "custom";
    toast(`${friendlyAiError(error)} Built a local match instead.`);
  } finally {
    S.busy = false;
    paint();
  }
}

async function beginSession() {
  const slots = S.wizard?.slots || [];
  if (slots.some((slot) => !slot.character)) return toast("Every seat needs a character.");
  const names = slots.map((slot) => slot.character.name.toLowerCase());
  const firsts = slots.map((slot) => slot.character.name.split(" ")[0].toLowerCase());
  if (new Set(names).size !== names.length || new Set(firsts).size !== firsts.length) {
    return toast("Give every player a different first name so the table can tell them apart.");
  }
  const characters = slots.map((slot) => structuredClone(slot.character));
  S.session = createSession(characters, { rulesId: S.settings.rulesId || "dnd5e", title: `Session ${new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" })}` });
  await saveSession(S.session);
  S.sessions = await loadSessions();
  S.session = S.sessions.find((session) => session.id === S.session.id) || S.session;
  go("#/play");
}

function continueSession() {
  const active = S.sessions.find((session) => session.status === "active");
  if (!active) return;
  S.session = active;
  go("#/play");
}

function resumeSession(id) {
  const session = S.sessions.find((item) => item.id === id);
  if (!session) return;
  S.session = session;
  go("#/play");
}

async function removeSession(id) {
  const session = S.sessions.find((item) => item.id === id);
  if (!session) return;
  const ok = await ask(`Delete “${session.title}”?`);
  if (!ok) return;
  await deleteSession(id);
  if (S.session?.id === id) S.session = null;
  S.sessions = await loadSessions();
  paint();
}

function toggleMic() {
  if (S.listening) {
    S.listening.stop();
    S.listening = null;
    refreshPlay();
    return;
  }
  if (!canListen()) return toast("This browser has no speech recognition. Typing works.");
  unlockSpeech();
  const box = document.getElementById("dm-input");
  S.micBase = box?.value || "";
  S.listening = startListening({
    onPartial: (text) => { if (box) box.value = `${S.micBase} ${text}`.trim(); },
    onFinal: (text) => { if (box) box.value = `${S.micBase} ${text}`.trim(); },
    onError: (message) => toast(message),
    onEnd: () => { S.listening = null; refreshPlay(); },
  });
  refreshPlay();
}

async function sendDm() {
  if (!S.session || S.busy) return;
  const box = document.getElementById("dm-input");
  const text = box?.value.trim() || "";
  if (!text) return;
  if (!S.settings.apiKey) {
    toast("Add a free Gemini API key in Settings. Your line is still in the box.");
    return;
  }
  box.value = "";
  unlockSpeech();
  S.busy = true;
  S.skipSpeaking = false;
  S.cancelRound = false;
  addLog(S.session, { type: "dm", name: "DM", text });
  refreshPlay();
  const abort = new AbortController();
  S.roundAbort = abort;
  setStatus("The party is listening…");
  try {
    const prompt = buildRoundPrompt(S.session, text, S.session.addressId);
    let data;
    try {
      data = await askModel({
        system: PLAYER_SYSTEM,
        prompt,
        schema: ROUND_SCHEMA,
        temperature: 0.95,
        maxOutputTokens: 2500,
        signal: abort.signal,
      });
    } catch (error) {
      if (!error.raw || abort.signal.aborted) throw error;
      setStatus("The reply was messy. Asking once more…");
      data = await askModel({
        system: PLAYER_SYSTEM,
        prompt: `${prompt}\n\nYour previous reply was not valid JSON. Return only the schema.`,
        schema: ROUND_SCHEMA,
        temperature: 0.4,
        maxOutputTokens: 2500,
        signal: abort.signal,
      });
    }
    if (S.cancelRound) return;
    S.session.summary = takeSummary(data, S.session.summary);
    const turns = normalizeTurns(data, S.session.characters, S.session.addressId);
    await playTurns(turns);
  } catch (error) {
    if (error.name !== "AbortError") toast(friendlyAiError(error));
  } finally {
    S.busy = false;
    S.speaking = false;
    S.roundAbort = null;
    setStatus("");
    await saveSession(S.session);
    refreshPlay();
  }
}

async function askModel(options) {
  return generateJson({
    apiKey: S.settings.apiKey,
    model: S.settings.model || DEFAULT_MODEL,
    onRetry: ({ attempt, wait, max }) => setStatus(`The free limit paused the table. Trying again in ${Math.round(wait / 1000)}s (${attempt} of ${max})…`),
    ...options,
  });
}

async function playTurns(turns) {
  for (const turn of turns) {
    if (S.cancelRound) break;
    const character = turn.character;
    if (turn.dialogue || turn.action) {
      const entry = addLog(S.session, {
        type: "player",
        name: character.name,
        characterId: character.id,
        text: turn.dialogue,
        action: turn.action,
        color: character.color,
      });
      refreshPlay();
      if (turn.dialogue && !S.settings.muted && !S.skipSpeaking) {
        S.speaking = true;
        entry.speaking = true;
        refreshPlay();
        setStatus(`${character.name} is speaking…`);
        await speakQueue([{ text: turn.dialogue, voice: character.voice }]);
        entry.speaking = false;
        S.speaking = false;
        refreshPlay();
      }
    }
    if (S.cancelRound) break;
    if (turn.moveTo) {
      const token = S.session.map.tokens.find((item) => item.characterId === character.id);
      if (token) {
        const moved = requestMove(S.session.map, token, turn.moveTo, movementBudget(character));
        if (moved.text) addLog(S.session, { type: "system", text: moved.text });
        S.mapView?.render();
        refreshPlay();
      }
    }
    if (turn.roll) {
      const result = rulesPack().resolveRoll(character, turn.roll);
      if (result?.announceOnly) addLog(S.session, { type: "system", text: result.headline });
      else if (result) await commitRoll(result, { public: true, heal: result.heal });
      refreshPlay();
    }
  }
}

async function commitRoll(result, { public: isPublic, heal }) {
  if (isPublic) await animateRoll(result);
  const stored = {
    headline: result.headline,
    total: result.total,
    natural: result.natural,
    crit: Boolean(result.crit),
    fumble: Boolean(result.fumble),
    label: result.label,
    kind: result.kind,
    secret: !isPublic,
    t: nowIso(),
  };
  if (isPublic) {
    const entry = addLog(S.session, {
      type: "roll",
      name: result.who,
      text: result.headline,
      color: "",
      roll: stored,
      heal: heal ? result.total : 0,
    });
    stored.logId = entry.id;
    S.session.rolls.push(stored);
  } else {
    S.session.privateRolls.push(stored);
    await animateRoll(result);
  }
}

function stopRound() {
  S.cancelRound = true;
  S.skipSpeaking = true;
  S.roundAbort?.abort();
  stopSpeaking();
  setStatus("Stopped.");
}

function setStatus(text) {
  S.status = text;
  const node = document.getElementById("status");
  if (node) node.textContent = text;
  else refreshPlay();
}

function animateRoll(result) {
  return new Promise((resolve) => {
    if (!result?.faces?.length) {
      resolve();
      return;
    }
    const reduced = prefersReducedMotion();
    const root = el("div", { class: "die-overlay" });
    const row = el("div", { class: "die-row" });
    const faces = result.faces.map((face) => {
      const node = el("div", { class: "die-face" }, "?");
      row.append(node);
      return { node, sides: face.sides };
    });
    const banner = el("p", { class: "die-banner" });
    const caption = el("p", { class: "die-caption" }, "Rolling…");
    root.append(row, banner, caption);
    dieRoot.replaceChildren(root);
    const started = performance.now();
    let raf = 0;
    let timer = 0;
    let closed = false;
    const finish = () => {
      if (closed) return;
      closed = true;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      dieRoot.replaceChildren();
      resolve();
    };
    root.addEventListener("click", finish);
    const frame = (now) => {
      if (closed) return;
      if (S.cancelRound) return finish();
      if (!reduced && now - started < 680) {
        for (const face of faces) face.node.textContent = String(1 + Math.floor(Math.random() * face.sides));
        raf = requestAnimationFrame(frame);
        return;
      }
      result.faces.forEach((face, index) => { faces[index].node.textContent = String(face.value); });
      if (result.crit) root.classList.add("crit");
      if (result.fumble) root.classList.add("fumble");
      banner.textContent = result.crit ? "Natural 20" : result.fumble ? "Natural 1" : "";
      caption.textContent = result.headline;
      timer = setTimeout(finish, reduced ? 420 : 900);
    };
    raf = requestAnimationFrame(frame);
  });
}

function offerHeal(amount, logId) {
  if (!S.session) return;
  openModal("Apply healing", [
    el("p", {}, `Who regains ${amount} HP?`),
    ...S.session.characters.map((character) => el("button", {
      class: "btn",
      type: "button",
      "data-act": "pick-heal",
      "data-id": character.id,
      "data-amount": String(amount),
      "data-log": logId,
    }, `${character.name} · ${character.hp.current}/${character.hp.max}`)),
    el("button", { class: "btn ghost", type: "button", "data-act": "close-modal" }, "Not yet"),
  ]);
}

function applyHealTo(id, amount, logId) {
  const character = findCharacter(id);
  if (!character) return;
  character.hp.current = clamp(character.hp.current + amount, 0, character.hp.max);
  const entry = S.session?.log.find((item) => item.id === logId);
  if (entry) entry.applied = true;
  closeModal();
  scheduleSave();
  toast(`${character.name} is at ${character.hp.current}/${character.hp.max} HP.`);
  refreshPlay();
  if (S.panel) renderPanel();
}

async function rollDmDice() {
  if (!S.session) return;
  readDiceForm();
  const result = rollPool({
    who: "DM",
    sides: S.dice.sides,
    count: S.dice.count,
    modifier: S.dice.mod,
    mode: S.dice.mode,
    label: `${S.dice.count}d${S.dice.sides}`,
    secret: S.dice.secret,
  });
  await commitRoll(result, { public: !S.dice.secret, heal: false });
  if (S.panel === "dice") renderPanel();
  refreshPlay();
  scheduleSave();
}

async function rollInitiative() {
  if (!S.session || S.busy) return;
  S.busy = true;
  const rows = [];
  for (const character of S.session.characters) {
    const result = rulesPack().resolveRoll(character, { kind: "initiative", label: "Initiative" });
    await commitRoll(result, { public: true, heal: false });
    rows.push(`${character.name.split(" ")[0]} ${result.total}`);
    refreshPlay();
  }
  rows.sort((a, b) => Number(b.split(" ").pop()) - Number(a.split(" ").pop()));
  addLog(S.session, { type: "system", text: `Initiative: ${rows.join(", ")}` });
  S.busy = false;
  refreshPlay();
  scheduleSave();
}

function readDiceForm() {
  const count = document.getElementById("dice-count");
  const mod = document.getElementById("dice-mod");
  if (count) S.dice.count = clamp(Number(count.value) || 1, 1, 20);
  if (mod) S.dice.mod = clamp(Number(mod.value) || 0, -30, 30);
}

function stepDice(key, dir) {
  readDiceForm();
  if (key === "count") S.dice.count = clamp(S.dice.count + dir, 1, 20);
  if (key === "mod") S.dice.mod = clamp(S.dice.mod + dir, -30, 30);
  renderPanel();
}

function openMenu() {
  openModal("Session", [
    el("button", { class: "btn", type: "button", "data-act": "toggle-mute" }, S.settings.muted ? "Unmute voices" : "Mute voices"),
    el("button", { class: "btn danger", type: "button", "data-act": "end-session" }, "End session"),
    el("button", { class: "btn ghost", type: "button", "data-act": "go", "data-to": "#/settings" }, "Settings"),
    el("button", { class: "btn ghost", type: "button", "data-act": "close-modal" }, "Close"),
  ]);
}

async function endSession() {
  closeModal();
  if (!S.session || S.session.status === "ended") return;
  const ok = await ask("End the session and write the report card?");
  if (!ok) return;
  S.busy = true;
  setStatus("Writing the report card…");
  let report = localReport(S.session);
  if (S.settings.apiKey) {
    try {
      const ai = await askModel({
        system: REPORT_SYSTEM,
        prompt: buildReportPrompt(S.session),
        schema: REPORT_SCHEMA,
        temperature: 0.4,
        maxOutputTokens: 1800,
      });
      report = mergeReport(S.session, ai);
    } catch (error) {
      toast(`${friendlyAiError(error)} The score below uses the notes on this device.`);
    }
  }
  applyMemories(S.session, report);
  S.session.report = report;
  S.session.status = "ended";
  await saveSession(S.session);
  for (const character of S.session.characters) {
    if (!character.rosterId) continue;
    const copy = structuredClone(character);
    copy.id = character.rosterId;
    await saveCharacter(copy);
  }
  S.roster = await loadCharacters();
  S.sessions = await loadSessions();
  S.busy = false;
  const id = S.session.id;
  go(`#/report/${id}`);
}

function openSheet(id) {
  S.sheetId = id;
  openPanel("sheet");
}

function findCharacter(id) {
  return S.session?.characters?.find((character) => character.id === id)
    || S.wizard?.slots?.map((slot) => slot.character).find((character) => character?.id === id)
    || S.roster.find((character) => character.id === id)
    || null;
}

function openPanel(name) {
  S.panel = name;
  if (name !== "map") {
    S.mapView?.destroy();
    S.mapView = null;
  }
  renderPanel();
}

function closePanel() {
  S.panel = null;
  S.mapView?.destroy();
  S.mapView = null;
  clear(panelRoot);
  if (S.route === "new") paint();
  else if (S.route === "play") refreshPlay();
}

function renderPanel() {
  if (!S.panel) return;
  const titles = { map: "Map", dice: "Dice", party: "Party", sheet: "Character" };
  const body = el("div", { class: "panel-body", id: "panel-body" });
  if (S.panel === "map") body.append(...mapPanelNodes());
  else if (S.panel === "dice") body.append(...dicePanelNodes());
  else if (S.panel === "party") body.append(...partyPanelNodes());
  else if (S.panel === "sheet") body.append(...sheetNodes(findCharacter(S.sheetId)));
  panelRoot.replaceChildren(
    el("div", { class: "backdrop", "data-act": "close-panel" }),
    el("section", { class: `panel${S.panel === "map" ? " map-panel" : ""}`, role: "dialog", "aria-label": titles[S.panel] }, [
      el("div", { class: "panel-inner" }, [
        el("div", { class: "handle" }),
        el("div", { class: "panel-head" }, [
          el("strong", { class: "grow" }, titles[S.panel] || "Panel"),
          el("button", { class: "btn tiny ghost", type: "button", "data-act": "close-panel" }, "Close"),
        ]),
        body,
      ]),
    ]),
  );
  if (S.panel === "map") mountMap();
}

function mapPanelNodes() {
  const map = S.session.map;
  return [
    el("div", { class: "map-tools", id: "map-tools" }, [
      modeButton("pan", "Pan"),
      modeButton("wall", "Wall"),
      modeButton("erase", "Erase"),
      modeButton("place", "Place"),
      el("button", { class: "btn tiny", type: "button", "data-act": "map-zoom", "data-factor": "1.2" }, "+"),
      el("button", { class: "btn tiny", type: "button", "data-act": "map-zoom", "data-factor": "0.8" }, "−"),
      el("button", { class: "btn tiny", type: "button", "data-act": "map-reset" }, "Fit"),
    ]),
    el("div", { class: "row" }, [
      el("input", { class: "field", style: "flex:1", "data-token-field": "label", value: S.tokenDraft.label, "aria-label": "Token label" }),
      el("select", { class: "field", style: "flex:0 0 120px", "data-token-field": "kind" }, [
        el("option", { value: "monster", selected: S.tokenDraft.kind === "monster" }, "Monster"),
        el("option", { value: "object", selected: S.tokenDraft.kind === "object" }, "Object"),
      ]),
    ]),
    el("div", { class: "map-viewport", id: "map-viewport" }, [el("div", { class: "map-world", id: "map-world" })]),
    el("div", { class: "row" }, [
      el("select", { id: "map-size", class: "field", "aria-label": "Map size" }, [8, 10, 12, 16, 20].map((size) => el("option", {
        value: `${size}x${size}`,
        selected: map.cols === size && map.rows === size,
      }, `${size} × ${size}`))),
      el("button", { class: "btn", type: "button", "data-act": "map-clear" }, "Clear map"),
    ]),
    el("p", { class: "help" }, "Letters across, numbers down. Pinch to zoom. In Pan, drag a token. Players move around walls at 5 feet a square."),
  ];
}

function modeButton(mode, label) {
  return el("button", { class: `btn tiny${S.mapMode === mode ? " primary" : ""}`, type: "button", "data-act": "map-mode", "data-mode": mode }, label);
}

function mountMap() {
  const viewport = document.getElementById("map-viewport");
  const world = document.getElementById("map-world");
  if (!viewport || !world) return;
  S.mapView?.destroy();
  S.mapView = createMapView(viewport, world, {
    getMap: () => S.session.map,
    onChange: () => scheduleSave(),
    draft: () => S.tokenDraft,
    mode: S.mapMode,
  });
  S.mapView.setMode(S.mapMode);
}

function markMapModes() {
  document.querySelectorAll("[data-act='map-mode']").forEach((button) => {
    button.classList.toggle("primary", button.dataset.mode === S.mapMode);
  });
}

async function clearMap() {
  const ok = await ask("Clear walls and remove monster and object tokens?");
  if (!ok || !S.session) return;
  S.session.map.walls = [];
  S.session.map.tokens = S.session.map.tokens.filter((token) => token.kind === "player");
  S.mapView?.render();
  scheduleSave();
}

async function resizeMap(select) {
  const [cols, rows] = select.value.split("x").map(Number);
  if (!S.session || (S.session.map.cols === cols && S.session.map.rows === rows)) return;
  const ok = await ask(`Start a new ${cols} by ${rows} map? This clears the current one.`);
  if (!ok) {
    select.value = `${S.session.map.cols}x${S.session.map.rows}`;
    return;
  }
  const map = emptyMap(cols, rows);
  placeParty(map, S.session.characters);
  S.session.map = map;
  scheduleSave();
  S.mapView?.render();
}

function dicePanelNodes() {
  const dice = [4, 6, 8, 10, 12, 20, 100];
  const recent = [...(S.session.privateRolls || [])].slice(-6).reverse();
  return [
    el("div", { class: "chips" }, dice.map((sides) => el("button", {
      class: `chip${S.dice.sides === sides ? " on" : ""}`,
      type: "button",
      "data-act": "dice-sides",
      "data-sides": String(sides),
    }, `d${sides}`))),
    el("div", { class: "row" }, [
      el("span", {}, "Count"),
      el("button", { class: "icon-btn", type: "button", "data-act": "dice-step", "data-key": "count", "data-dir": "-1" }, "−"),
      el("input", { id: "dice-count", class: "field", style: "width:72px; text-align:center", type: "number", value: S.dice.count }),
      el("button", { class: "icon-btn", type: "button", "data-act": "dice-step", "data-key": "count", "data-dir": "1" }, "+"),
    ]),
    el("div", { class: "row" }, [
      el("span", {}, "Modifier"),
      el("button", { class: "icon-btn", type: "button", "data-act": "dice-step", "data-key": "mod", "data-dir": "-1" }, "−"),
      el("input", { id: "dice-mod", class: "field", style: "width:72px; text-align:center", type: "number", value: S.dice.mod }),
      el("button", { class: "icon-btn", type: "button", "data-act": "dice-step", "data-key": "mod", "data-dir": "1" }, "+"),
    ]),
    el("div", { class: "seg" }, ["normal", "advantage", "disadvantage"].map((mode) => el("button", {
      type: "button",
      class: S.dice.mode === mode ? "on" : "",
      "data-act": "dice-mode",
      "data-mode": mode,
    }, mode === "normal" ? "Normal" : mode === "advantage" ? "Advantage" : "Disadvantage"))),
    el("button", { class: `btn${S.dice.secret ? " primary" : ""}`, type: "button", "data-act": "dice-secret" }, S.dice.secret ? "Secret roll: on" : "Secret roll"),
    el("p", { class: "help" }, "A secret roll is shown to you and kept out of the party chat, so the players never hear the number."),
    el("button", { class: "btn primary block", type: "button", "data-act": "roll-dm" }, "Roll"),
    recent.length ? el("div", { class: "stack" }, recent.map((roll) => el("p", { class: "secret" }, roll.headline))) : null,
  ];
}

function partyPanelNodes() {
  return [
    el("button", { class: "btn block", type: "button", "data-act": "initiative" }, "Roll initiative"),
    ...S.session.characters.map((character) => {
      const derived = rulesPack().derive(character);
      return el("article", { class: "card stack" }, [
        el("div", { class: "who" }, [
          el("span", { class: "dot", style: `--who:${character.color}` }),
          el("span", {}, character.name),
        ]),
        el("p", { class: "muted" }, `${character.race} ${character.className} · AC ${derived.ac} · ${formatCoordOf(character)}`),
        hpRow(character),
        el("button", { class: "btn tiny", type: "button", "data-act": "slot-open", "data-id": character.id }, "Sheet"),
      ]);
    }),
  ];
}

function formatCoordOf(character) {
  const token = S.session.map.tokens.find((item) => item.characterId === character.id);
  return token ? formatCoord(token.x, token.y) : "off the map";
}

function sheetNodes(character) {
  if (!character) return [el("p", {}, "That character is not at the table.")];
  const rules = rulesPack();
  const derived = rules.derive(character);
  const voices = S.voices.length ? S.voices : (canSpeak() ? speechSynthesis.getVoices() : []);
  return [
    el("div", { class: "who" }, [
      el("span", { class: "dot", style: `--who:${character.color}` }),
      el("input", { class: "field", "data-rename": character.id, value: character.name, "aria-label": "Name" }),
    ]),
    el("p", { class: "muted" }, `${character.race} ${character.className}${character.subclass ? ` (${character.subclass})` : ""} ${character.level} · ${character.background}`),
    hpRow(character),
    el("p", {}, `AC ${derived.ac} (${derived.armorLabel}${derived.shield ? " + shield" : ""}) · Speed ${derived.speed} ft · Initiative ${signedPlain(derived.initiative)} · Passive Perception ${derived.passivePerception}`),
    derived.stealthDis ? el("p", { class: "help" }, "Armor gives disadvantage on Stealth.") : null,
    el("div", { class: "ability-grid" }, rules.abilities.map(([id, name]) => el("div", { class: "ability" }, [
      el("span", { class: "muted" }, name.slice(0, 3).toUpperCase()),
      el("b", {}, signedPlain(derived.mods[id])),
      el("span", {}, String(character.abilities[id])),
    ]))),
    el("div", {}, [
      el("span", { class: "label" }, "Saving throws"),
      el("ul", { class: "skill-list" }, derived.saves.map((save) => el("li", { class: save.proficient ? "proficient" : "" }, `${save.name} ${signedPlain(save.mod)}`))),
    ]),
    el("div", {}, [
      el("span", { class: "label" }, "Skills"),
      el("ul", { class: "skill-list" }, derived.skills.filter((skill) => skill.proficient).map((skill) => el("li", { class: "proficient" }, `${skill.name} ${signedPlain(skill.mod)}${skill.expert ? " (expertise)" : ""}`))),
    ]),
    character.spells ? spellBlock(character, derived) : null,
    el("p", {}, character.appearance),
    el("p", {}, character.trait),
    el("p", {}, `Ideal: ${character.ideal}`),
    el("p", {}, `Bond: ${character.bond}`),
    el("p", {}, `Flaw: ${character.flaw}`),
    el("p", {}, `Quirks: ${(character.quirks || []).join(" · ")}`),
    el("p", { class: "secret" }, `Secret goal: ${character.secretGoal}`),
    (character.memory || []).length ? el("div", {}, [
      el("span", { class: "label" }, "Memory"),
      ...(character.memory || []).slice(-3).map((memory) => el("p", { class: "help" }, memory.text)),
    ]) : null,
    el("p", { class: "help" }, (character.features || []).join(" · ")),
    el("p", { class: "help" }, `Weapons: ${character.weapon?.name || "none"} ${character.weapon?.damage || ""}. Gear: ${(character.equipment || []).slice(0, 8).join(", ")}`),
    el("div", { class: "row" }, [
      el("button", { class: "btn tiny", type: "button", "data-act": "rest", "data-id": character.id }, "Rest"),
      el("button", { class: "btn tiny", type: "button", "data-act": "save-roster", "data-id": character.id }, character.rosterId ? "Update roster" : "Save to roster"),
    ]),
    el("label", { class: "label" }, "Voice"),
    el("select", { class: "field", "data-voice": "uri", "data-id": character.id }, [
      el("option", { value: "" }, "Device default"),
      ...voices.map((voice) => el("option", { value: voice.voiceURI, selected: voice.voiceURI === character.voice?.voiceURI }, `${voice.name} (${voice.lang})`)),
    ]),
    field("Pitch", el("input", { type: "range", min: "0.6", max: "1.6", step: "0.02", value: character.voice?.pitch || 1, "data-voice": "pitch", "data-id": character.id })),
    field("Rate", el("input", { type: "range", min: "0.8", max: "1.25", step: "0.02", value: character.voice?.rate || 1, "data-voice": "rate", "data-id": character.id })),
    el("button", { class: "btn", type: "button", "data-act": "voice-test", "data-id": character.id }, "Play voice"),
  ];
}

function spellBlock(character, derived) {
  const slots = character.spells.slots?.[1];
  const pips = [];
  if (slots) {
    for (let i = 0; i < slots.max; i++) {
      pips.push(el("button", {
        class: `pip${i < slots.used ? " used" : ""}`,
        type: "button",
        "aria-label": i < slots.used ? "Slot used" : "Slot ready",
        "data-act": "slot",
        "data-id": character.id,
        "data-level": "1",
        "data-index": String(i),
      }));
    }
  }
  const prepared = character.spells.prepared?.length ? character.spells.prepared : character.spells.known;
  return el("div", { class: "stack" }, [
    el("p", {}, `Spellcasting ${derived.spellAbility ? derived.spellAbility.toUpperCase() : ""} · Attack ${derived.spellAttack == null ? "—" : signedPlain(derived.spellAttack)} · Save DC ${derived.spellSave ?? "—"}`),
    el("p", {}, `Cantrips: ${(character.spells.cantrips || []).join(", ") || "none"}`),
    el("p", {}, `${character.spells.mode === "known" ? "Known" : "Prepared"}: ${(prepared || []).join(", ") || "none"}`),
    slots ? el("div", { class: "row" }, [el("span", {}, "Level 1 slots"), el("div", { class: "pips" }, pips)]) : null,
    character.spells.note ? el("p", { class: "help" }, character.spells.note) : null,
  ]);
}

function hpRow(character) {
  return el("div", { class: "hp" }, [
    el("button", { class: "icon-btn", type: "button", "data-act": "hp", "data-id": character.id, "data-dir": "-1", "aria-label": "Lose HP" }, "−"),
    el("input", { class: "field", type: "number", value: character.hp.current, "data-hp-input": character.id, "aria-label": "Current HP" }),
    el("span", {}, `/ ${character.hp.max}`),
    el("button", { class: "icon-btn", type: "button", "data-act": "hp", "data-id": character.id, "data-dir": "1", "aria-label": "Heal HP" }, "+"),
  ]);
}

function changeHp(node) {
  const character = findCharacter(node.dataset.id);
  if (!character) return;
  const typed = [...document.querySelectorAll("[data-hp-input]")].find((input) => input.dataset.hpInput === character.id);
  if (typed) character.hp.current = clamp(Number(typed.value) || 0, 0, 999);
  character.hp.current = clamp(character.hp.current + Number(node.dataset.dir || 0), 0, 999);
  scheduleSave();
  if (S.panel) renderPanel();
}

function setHpFromInput(input) {
  const character = findCharacter(input.dataset.hpInput);
  if (!character) return;
  character.hp.current = clamp(Number(input.value) || 0, 0, 999);
  scheduleSave();
}

function restCharacter(id) {
  const character = findCharacter(id);
  if (!character) return;
  character.hp.current = character.hp.max;
  for (const slot of Object.values(character.spells?.slots || {})) slot.used = 0;
  scheduleSave();
  renderPanel();
  toast(`${character.name} rests. HP and spell slots are full.`);
}

function toggleSlot(node) {
  const character = findCharacter(node.dataset.id);
  const slot = character?.spells?.slots?.[node.dataset.level];
  if (!slot) return;
  const index = Number(node.dataset.index);
  slot.used = index < slot.used ? index : index + 1;
  scheduleSave();
  renderPanel();
}

async function saveToRoster(id) {
  const character = findCharacter(id);
  if (!character) return;
  syncTokenNames(S.session || { map: { tokens: [] } });
  if (!character.rosterId) character.rosterId = character.id;
  const copy = structuredClone(character);
  copy.id = character.rosterId;
  await saveCharacter(copy);
  S.roster = await loadCharacters();
  scheduleSave();
  toast(`${character.name} is on the roster.`);
}

function testVoice(id) {
  const character = findCharacter(id);
  if (!character) return;
  if (!canSpeak()) return toast("This device has no speech synthesis.");
  unlockSpeech();
  stopSpeaking();
  speakQueue([{ text: `Hello. I'm ${character.name}.`, voice: character.voice }]);
}

function bindVoice(target) {
  const character = findCharacter(target.dataset.id);
  if (!character) return;
  character.voice = character.voice || { engine: "system", pitch: 1, rate: 1, lang: "en-US" };
  if (target.dataset.voice === "uri") {
    character.voice.voiceURI = target.value;
    const match = (S.voices || []).find((voice) => voice.voiceURI === target.value);
    if (match) character.voice.lang = match.lang;
  }
  if (target.dataset.voice === "pitch") character.voice.pitch = Number(target.value);
  if (target.dataset.voice === "rate") character.voice.rate = Number(target.value);
  scheduleSave();
}

document.body.addEventListener("change", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || !target.dataset.rename) return;
  const character = findCharacter(target.dataset.rename);
  if (!character) return;
  const name = target.value.trim().slice(0, 48);
  if (!name) return;
  character.name = name;
  if (S.session) syncTokenNames(S.session);
  scheduleSave();
  S.mapView?.render();
});

function bindDraft(target) {
  const path = target.dataset.bind;
  let value = target.type === "number" ? Number(target.value) : target.value;
  if (path === "quirksText") {
    S.draft.quirks = String(value).split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 4);
  } else if (path === "gearText") {
    S.draft.equipment = String(value).split("\n").map((line) => line.trim()).filter(Boolean);
    const armor = S.draft.equipment.map((item) => item.toLowerCase()).find((item) => /leather armor|studded leather|hide armor|chain shirt|scale mail|breastplate|half plate|ring mail|chain mail|splint armor|plate armor/.test(item));
    if (armor) S.draft.armorName = armor;
    S.draft.shield = S.draft.equipment.some((item) => /shield/i.test(item));
  } else if (path.includes(".")) {
    const [parent, key] = path.split(".");
    S.draft[parent][key] = value;
  } else if (path === "level") S.draft.level = clamp(value || 1, 1, 20);
  else S.draft[path] = value;
  const ac = document.getElementById("ed-ac");
  if (ac) {
    const derived = rulesPack().derive(S.draft);
    ac.textContent = `AC ${derived.ac} · Speed ${derived.speed} ft · Proficiency ${signedPlain(derived.pb)}`;
  }
}

async function saveEdit() {
  if (!S.draft) return;
  S.draft.name = (S.draft.name || "Unnamed").trim().slice(0, 48);
  S.draft.hp.max = Math.max(1, Number(S.draft.hp.max) || 1);
  S.draft.hp.current = clamp(Number(S.draft.hp.current) || 0, 0, 999);
  S.draft.updatedAt = nowIso();
  await saveCharacter(S.draft);
  S.roster = await loadCharacters();
  toast("Character saved.");
}

async function deleteCurrentCharacter() {
  if (!S.draft) return;
  const ok = await ask(`Delete ${S.draft.name} from the roster?`, "Delete");
  if (!ok) return;
  await deleteCharacter(S.draft.id);
  S.roster = await loadCharacters();
  go("#/roster");
}

function openModal(title, children) {
  modalRoot.replaceChildren(
    el("div", { class: "backdrop", "data-act": "close-modal" }),
    el("div", { class: "modal", role: "dialog" }, [el("strong", {}, title), ...children]),
  );
}

function closeModal() {
  if (S.confirmResolve) settleConfirm(false);
  else clear(modalRoot);
}

function ask(message, okLabel = "Confirm") {
  if (S.confirmResolve) S.confirmResolve(false);
  return new Promise((resolve) => {
    S.confirmResolve = resolve;
    modalRoot.replaceChildren(
      el("div", { class: "backdrop", "data-act": "confirm-no" }),
      el("div", { class: "modal", role: "dialog" }, [
        el("p", {}, message),
        el("div", { class: "row" }, [
          el("button", { class: "btn ghost", type: "button", "data-act": "confirm-no" }, "Cancel"),
          el("button", { class: "btn primary", type: "button", "data-act": "confirm-yes" }, okLabel),
        ]),
      ]),
    );
  });
}

function settleConfirm(value) {
  const resolve = S.confirmResolve;
  S.confirmResolve = null;
  clear(modalRoot);
  resolve?.(value);
}

let saveTimer = 0;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (S.session) saveSession(S.session); }, 250);
}

let toastTimer = 0;
function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 4200);
}
