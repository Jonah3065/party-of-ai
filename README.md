# Party of AI

You are the dungeon master. Up to six AI characters play a D&D 5e party: they talk, argue, move on a map, and ask for dice. The app rolls the dice. The players never decide the outcome.

It is a single folder of HTML, CSS, and JavaScript. There is no build step, no account, and no server of your own. Characters and sessions stay on the device. The only network call, besides loading the page, is to Google when you use your own Gemini key.

## Play it on this computer

Modules and the microphone need a normal web address. Opening `index.html` as a file will not run the app.

From this folder:

```bash
python3 -m http.server 8080
```

Or double-click `play.command` on a Mac. Then open [http://localhost:8080](http://localhost:8080).

## Get a free Gemini key

1. Open [Google AI Studio](https://aistudio.google.com/apikey) and sign in.
2. Create an API key.
3. In the app, open **Settings**, paste the key, and tap **Test key**.
4. Leave the model as `gemini-3.8-flash`. If the free daily limit runs out, switch to `gemini-3.5-flash-lite`.

The key is saved only in this browser (`localStorage`). **Export** writes characters and sessions and leaves the key out. The app sends the key to Google in a header, not in the page address.

Each round is one request. Google returns every player's line as JSON. If the free tier says to slow down, the table waits and tries again (about 2s, then 5s, 12s, and 30s).

## Put it on GitHub Pages

1. Create a public repository and put these files at the root: `index.html`, `manifest.webmanifest`, `sw.js`, `css/`, `js/`, and `icons/`.
2. On GitHub, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, branch `main`, folder **/ (root)**.
4. Open `https://YOUR-NAME.github.io/YOUR-REPO/`.

Paths are relative, so a project site (`/your-repo/`) and a user site both work. A file named `.nojekyll` is included so GitHub does not rewrite the folder.

## Add it to the iPhone Home Screen

1. Open the GitHub Pages address in **Safari**.
2. Tap **Share**, then **Add to Home Screen**.
3. The name is Party of AI. The icon is the teal square with six colored dots.

Tap to talk works in Safari. A Home Screen app on iOS often cannot use the microphone. Typing still works, and the players still speak with the phone's built-in voices. Each character keeps its own pitch and rate. Lines are read one after another.

## What is saved

| Where | What |
| --- | --- |
| IndexedDB `party-of-ai` | Characters and sessions. If IndexedDB fails, the same lists fall back to `localStorage`. |
| `localStorage` key `poa.settings` | API key, model, theme, mute, and the rules pack. |
| Export JSON | Characters and sessions only. |

**Settings → Export** downloads a file. **Import** merges it by id. You can rename, edit, or delete roster characters. At the end of a session each character gets a short memory of that adventure.

## How a session works

1. **New session**: pick 1–6 players. Each seat is a random character, someone from the roster, or a short description you type ("a nervous halfling cleric who is secretly a coward"). Lock a seat to keep them while you reroll the others.
2. Narrate by typing or by the mic. **Send** posts the line. Enter does not send; Command-Enter or Control-Enter does.
3. The party answers in character. You can name one player or talk to everyone. They can talk to each other. They do not narrate results, speak for your NPCs, or invent the dice.
4. The map is a letter-and-number grid (C4). Paint walls, erase, and drop tokens. Pinch to zoom. A move request walks the token around walls, 5 feet a square, up to that character's speed.
5. When a player asks to roll, the app rolls with `crypto.getRandomValues` and reads the modifier off the sheet. A natural 20 and a natural 1 flash. Your own dice tray can roll in secret; those results stay off the chat the players see.
6. **End session** writes a DM report card (score out of 100, stars, three things to keep, three things to try) and saves it under **Past sessions**.

Hit points on a sheet are yours to change. A healing roll offers an **Apply** button and does not change HP until you pick who receives it.

## Rules

The built-in pack is D&D 5th Edition, level 1, using only the System Reference Document 5.1: core races, classes, and the six SRD backgrounds. Subclasses appear only where the SRD grants them at level 1.

This work includes material from the System Reference Document 5.1 by Wizards of the Coast, available under the [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/).

`js/rules.js` is the place another rules pack would register (for example Blade Runner). `js/voice.js` speaks with `speechSynthesis` today and has a `registerVoiceEngine` hook for a later voice.

## Checks

```bash
node --test test/core.test.mjs
```
