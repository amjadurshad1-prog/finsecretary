// Speech to text for the search box. It uses the browser's own speech recognition.
//
// Where the browser can recognise speech on this device, the voice never leaves it. Where it
// cannot, Chrome sends the audio to Google and Edge to Microsoft. The firewall cannot see that
// traffic, so the caller must ask first and say so.
const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

export const voiceSupported = () => !!Recognition;

/** "local", "download" (local after a one-time download), "cloud" or "none". */
export async function voiceMode(lang) {
  if (!Recognition) return "none";
  if (typeof Recognition.available === "function") {
    try {
      const state = await Recognition.available({ langs: [lang], processLocally: true });
      if (state === "available") return "local";
      if (state === "downloadable" || state === "downloading") return "download";
    } catch { /* an older form of the API: fall through */ }
  }
  return "cloud";
}

/** Fetch the on-device language pack. Resolves true when local recognition is ready. */
export async function installLocal(lang) {
  try { return !!(await Recognition.install({ langs: [lang], processLocally: true })); } catch { return false; }
}

/**
 * Listen once. Calls onText with each partial result and resolves with the final text.
 * :param local: true to require on-device recognition.
 */
export function listen({ lang, local, onText = () => {} }) {
  return new Promise((resolve, reject) => {
    const r = new Recognition();
    r.lang = lang; r.interimResults = true; r.maxAlternatives = 1; r.continuous = false;
    if (local) r.processLocally = true;
    let text = "";
    r.onresult = (e) => {
      text = [...e.results].map((x) => x[0].transcript).join(" ").trim();
      onText(text);
    };
    r.onerror = (e) => reject(new Error(e.error === "not-allowed" ? "The microphone is blocked for this site." : e.error === "no-speech" ? "No speech was heard." : `Voice search failed (${e.error}).`));
    r.onend = () => resolve(text);
    r.start();
    listen.stop = () => r.stop();
  });
}
