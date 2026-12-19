// Request routing without loading a model: fixed rules pick a category from
// the user's text, then the first installed model of that category is used.
// Falls back to the general model, so "auto" always answers when any chat
// model is installed. Deliberately simple and predictable; a small classifier
// model can be added behind the same function later.
import type { Model, Registry } from "./registry.ts";
import { detectLanguage } from "./language.ts";

export type Category = "coding" | "math" | "reasoning" | "general";

export interface Route {
  model: string;
  category: Category;
  /** Which rule decided, for display and debugging. */
  reason: string;
  /** True when no installed model has the category and the general one answers. */
  fallback: boolean;
}

const CODE_FENCE = /```|^\s{4,}\S.*[;{}]\s*$/m;
const CODE_WORDS =
  /\b(python|javascript|typescript|java|kotlin|rust|golang|c\+\+|c#|php|sql|html|css|bash|shell script|regex|json|yaml|dockerfile|api endpoint|stack ?trace|traceback|compile|compiler|segfault|null ?pointer|unit test|refactor|debug|git (commit|rebase|merge|branch))\b/i;
const CODE_ASK = /\b(write|fix|debug|refactor|implement|optimi[sz]e|review|explain)\b[^.?!\n]{0,60}\b(code|function|class|method|script|program|query|bug|error|exception|algorithm)\b/i;
const CODE_SYNTAX = /(\bdef \w+\(|\bfunction \w*\(|=>|\bimport \w+|#include\s*<|\bconsole\.log\(|\bprint\(|;\s*$|\w+\.\w+\(.*\))/m;

const MATH_WORDS =
  /\b(solve|equation|integral|integrate|derivative|differentiate|limit of|matrix|determinant|eigenvalue|probability|factori[sz]e|polynomial|logarithm|trigonometr\w*|theorem|simplify|percent(age)? of|square root|prime factor\w*|gcd|lcm)\b/i;
const MATH_EXPR = /(\d\s*[-+*/^×÷]\s*\d|\d\s*=\s*\w|\b\w\s*\^\s*\d|\\frac|\\int|\\sum|√|∫|∑)/;
const MATH_ASK = /\b(calculate|compute|evaluate|how much is|what is)\b[^?\n]{0,40}\d/i;

const REASON_WORDS =
  /\b(step by step|think (it )?through|reason(ing)? (about|through)|prove that|logic puzzle|riddle|pros and cons|trade-?offs?|analy[sz]e|which is better|compare .+ (with|to|and)|what would happen if|plan (a|an|the|my)\b)/i;

/** True when the text is not English: another script, or Hindi or Gujarati typed in Latin letters. */
export function needsMultilingual(text: string): boolean {
  return detectLanguage(text) !== null;
}

export function classify(text: string): { category: Category; reason: string } {
  const t = text.slice(0, 4000);
  if (CODE_FENCE.test(t)) return { category: "coding", reason: "contains a code block" };
  if (CODE_ASK.test(t)) return { category: "coding", reason: "asks to work on code" };
  if (CODE_WORDS.test(t) && CODE_SYNTAX.test(t)) return { category: "coding", reason: "names a language and shows code" };
  if (MATH_WORDS.test(t)) return { category: "math", reason: "uses a mathematics term" };
  if (MATH_ASK.test(t) || MATH_EXPR.test(t)) return { category: "math", reason: "contains a calculation" };
  if (CODE_WORDS.test(t)) return { category: "coding", reason: "names a programming topic" };
  if (REASON_WORDS.test(t)) return { category: "reasoning", reason: "asks for step-by-step reasoning" };
  return { category: "general", reason: "no special rule matched" };
}

/** Registry order is preference order within a category. */
function firstInstalled(registry: Registry, category: string): Model | undefined {
  return registry.installedChatModels().find((m) => m.category === category);
}

export function route(text: string, registry: Registry, defaultModel: string | null = null): Route | null {
  const { category, reason } = classify(text);
  const general = (defaultModel ? registry.installedChatModels().find((m) => m.id === defaultModel) : undefined) ?? firstInstalled(registry, "general") ?? registry.installedChatModels()[0];
  if (!general) return null;
  if (category === "general") {
    // Small English-first models write nonsense in other languages; prefer one measured to cope.
    const lang = detectLanguage(text);
    if (lang) {
      // Hindi is handled by the quickest ranked model; other languages go to the wider list first.
      const rank = (m: Model): number | undefined => (lang.name === "Hindi" ? m.multilingual : m.multilingual_wide ?? (m.multilingual === undefined ? undefined : 100 + m.multilingual));
      const best = registry.installedChatModels().filter((m) => rank(m) !== undefined).sort((x, y) => rank(x)! - rank(y)!)[0];
      if (best) return { model: best.id, category, reason: `written in ${lang.name ?? "another language"}; using a model that handles it`, fallback: false };
    }
    return { model: general.id, category, reason, fallback: false };
  }
  const special = firstInstalled(registry, category);
  return special ? { model: special.id, category, reason, fallback: false } : { model: general.id, category, reason, fallback: true };
}
