/**
 * Browser speech only.
 * character.voice.engine === "system" uses speechSynthesis.
 * registerVoiceEngine() is the hook for a future AI voice.
 */

const engines = new Map();

export function registerVoiceEngine(name, speakFn) {
  engines.set(name, speakFn);
}

export function canListen() {
  return Boolean(globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition);
}

export function canSpeak() {
  return Boolean(globalThis.speechSynthesis);
}

export function loadVoices() {
  if (!canSpeak()) return Promise.resolve([]);
  const existing = speechSynthesis.getVoices();
  if (existing.length) return Promise.resolve(existing);
  return new Promise((resolve) => {
    const finish = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener("voiceschanged", finish, { once: true });
    setTimeout(finish, 800);
  });
}

export function unlockSpeech() {
  if (!canSpeak()) return;
  try {
    const blip = new SpeechSynthesisUtterance(" ");
    blip.volume = 0;
    speechSynthesis.speak(blip);
  } catch {
    /* ignore */
  }
}

let keepAlive = 0;
function armKeepAlive() {
  if (keepAlive) return;
  keepAlive = window.setInterval(() => {
    if (speechSynthesis.speaking) speechSynthesis.resume();
  }, 4000);
}

let active = null;

export function stopSpeaking() {
  active?.cancel();
}

/**
 * Speak lines one at a time. Each line: { text, voice, onstart }.
 * Resolves when the queue finishes or is skipped.
 */
export function speakQueue(lines) {
  stopSpeaking();
  if (!canSpeak() || !lines?.length) return Promise.resolve();
  armKeepAlive();
  let cancelled = false;
  let finish = () => {};
  const promise = new Promise((resolve) => {
    finish = () => {
      finish = () => {};
      resolve();
    };
    const step = (index) => {
      if (cancelled || index >= lines.length) {
        finish();
        return;
      }
      const line = lines[index];
      const text = String(line.text || "").trim();
      if (!text) {
        step(index + 1);
        return;
      }
      const engine = line.voice?.engine && line.voice.engine !== "system" ? engines.get(line.voice.engine) : null;
      line.onstart?.();
      if (engine) {
        Promise.resolve(engine(text, line.voice))
          .catch(() => {})
          .then(() => { if (!cancelled) step(index + 1); else finish(); });
        return;
      }
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = speechSynthesis.getVoices();
      const match = voices.find((voice) => voice.voiceURI === line.voice?.voiceURI);
      if (match) utterance.voice = match;
      utterance.pitch = Number(line.voice?.pitch) || 1;
      utterance.rate = Number(line.voice?.rate) || 1;
      utterance.lang = line.voice?.lang || match?.lang || "en-US";
      utterance.onend = () => step(index + 1);
      utterance.onerror = () => step(index + 1);
      speechSynthesis.speak(utterance);
    };
    step(0);
  });
  active = {
    cancel() {
      cancelled = true;
      if (canSpeak()) speechSynthesis.cancel();
      finish();
    },
  };
  return promise;
}

export function startListening({ onPartial, onFinal, onError, onEnd }) {
  const Ctor = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  if (!Ctor) {
    onError?.("This browser has no speech recognition. Typing works.");
    return { stop() {} };
  }
  const recognition = new Ctor();
  recognition.lang = "en-US";
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;
  let settled = false;
  recognition.onresult = (event) => {
    let interim = "";
    let finalText = "";
    for (let i = 0; i < event.results.length; i++) {
      const piece = event.results[i][0]?.transcript || "";
      if (event.results[i].isFinal) finalText += piece;
      else interim += piece;
    }
    if (finalText) onFinal?.(finalText.trim());
    else onPartial?.(interim.trim());
  };
  recognition.onerror = (event) => {
    settled = true;
    const code = event.error || "error";
    if (code === "aborted" || code === "no-speech") onEnd?.();
    else if (code === "not-allowed") onError?.("The mic is blocked. Allow the microphone, or type instead.");
    else onError?.("The mic stopped. You can type instead.");
  };
  recognition.onend = () => {
    if (!settled) onEnd?.();
    settled = true;
  };
  try {
    recognition.start();
  } catch {
    onError?.("The mic is already in use.");
  }
  return {
    stop() {
      try { recognition.stop(); } catch { /* ignore */ }
    },
  };
}
