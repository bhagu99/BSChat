// Works out which language a message is in, by fixed rules (script ranges and
// common words of Hindi and Gujarati typed in Latin letters), so the model can
// be told to answer in that language and script. No model is involved.

export interface Language {
  /** English name of the language, or null when only "not English" is known. */
  name: string | null;
  /** Script to answer in. */
  script: string | null;
  /** True when the message was typed in Latin letters. */
  romanized: boolean;
}

// Words that almost never appear in English text count double.
const HINDI_STRONG = /\b(kaise|kaisa|kaisi|kya|kyon|kyun|kyu|nahi|nahin|mujhe|mujhko|batao|bataiye|chahiye|kahan|kaun|kitna|kitne|samjhao|hoon|karna|karu|karun|kare|karein|hota|hoti|sakta|sakte|sakti)\b/gi;
const HINDI_WEAK = /\b(hai|hain|aap|tum|mera|meri|mere|mein|karo|accha|achha|theek|kab|matlab|aur|lekin|bhi|wala|wali|raha|rahi|tha|thi|abhi|bahut|thoda)\b/gi;
const GUJARATI_STRONG = /\b(chhe|kem|shu|tamne|tamaru|nathi|kevi|kevu|joie|joiye|karvu|karvi|karvanu|kaho|aapo|kyare|ketla|ketlu|mari|maru|tame|bhai\s+kem|chho|thay|thai)\b/gi;
const GUJARATI_WEAK = /\b(che|mane|ane|pan|rite|kai|su|hu|ema|aa|te)\b/gi;

const count = (text: string, re: RegExp): number => text.match(re)?.length ?? 0;

export function detectLanguage(text: string): Language | null {
  const t = text.slice(0, 2000);
  const letters = count(t, /\p{L}/gu);
  if (letters < 2) return null;
  const devanagari = count(t, /[\u0900-\u097F]/g);
  const gujarati = count(t, /[\u0A80-\u0AFF]/g);
  if (gujarati / letters >= 0.3) return { name: "Gujarati", script: "Gujarati", romanized: false };
  if (devanagari / letters >= 0.3) return { name: "Hindi", script: "Devanagari", romanized: false };
  const latin = count(t, /\p{Script=Latin}/gu);
  if ((letters - latin) / letters >= 0.3) return { name: null, script: null, romanized: false };
  const hi = 2 * count(t, HINDI_STRONG) + count(t, HINDI_WEAK);
  const gu = 2 * count(t, GUJARATI_STRONG) + count(t, GUJARATI_WEAK);
  if (gu >= 2 && gu > hi) return { name: "Gujarati", script: "Gujarati", romanized: true };
  if (hi >= 2) return { name: "Hindi", script: "Devanagari", romanized: true };
  return null;
}

/** The instruction given to the model so that it answers in the user's language. */
export function languageInstruction(l: Language): string {
  if (!l.name) return "Reply in the same language the user wrote in, in simple, clear words.";
  return `The user is writing in ${l.name}${l.romanized ? ", typed in Latin letters" : ""}. Reply only in ${l.name}, written in ${l.script} script, in simple, clear words. Do not reply in English.`;
}
