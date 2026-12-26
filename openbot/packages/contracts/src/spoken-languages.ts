import type { WhisperLanguage } from "./ipc-voice";

/**
 * X-RAY: what people speak beside English, by the country that Windows is set to. The most spoken one comes first.
 * Many people outside of English-speaking countries use Windows in English, so its own language says little.
 */
const BY_COUNTRY: Readonly<Record<string, readonly WhisperLanguage[]>> = {
  IN: ["hi", "ta", "te", "bn", "mr", "gu", "kn", "ml", "pa", "ur"],
  PK: ["ur", "pa"], BD: ["bn"], LK: ["si", "ta"], NP: ["ne", "hi"], AF: ["fa"], IR: ["fa"], MM: ["my"], TH: ["th"], KH: ["km"], LA: ["lo"],
  VN: ["vi"], ID: ["id", "jw", "su"], MY: ["ms", "zh", "ta"], BN: ["ms"], SG: ["zh", "ms", "ta"], PH: ["tl"], CN: ["zh"], TW: ["zh"], HK: ["yue", "zh"], MO: ["yue", "zh"],
  JP: ["ja"], KR: ["ko"], MN: ["mn"], KZ: ["kk", "ru"], UZ: ["uz", "ru"], KG: ["ru"], TJ: ["ru"], AZ: ["az", "ru"], AM: ["hy", "ru"], GE: ["ka"],
  SA: ["ar"], AE: ["ar", "hi", "ur"], QA: ["ar", "hi"], KW: ["ar"], BH: ["ar"], OM: ["ar"], YE: ["ar"], IQ: ["ar"], SY: ["ar"], JO: ["ar"], LB: ["ar", "fr"], PS: ["ar"], EG: ["ar"], LY: ["ar"], SD: ["ar"],
  MA: ["ar", "fr"], DZ: ["ar", "fr"], TN: ["ar", "fr"], IL: ["he", "ar", "ru"], TR: ["tr"], CY: ["el", "tr"], GR: ["el"],
  ET: ["am"], KE: ["sw"], TZ: ["sw"], UG: ["sw"], ZA: ["af"], NA: ["af"], SN: ["fr"], CI: ["fr"], CM: ["fr"], CD: ["fr", "sw"], MG: ["fr"], AO: ["pt"], MZ: ["pt"],
  DE: ["de", "tr"], AT: ["de"], CH: ["de", "fr", "it"], LI: ["de"], LU: ["fr", "de"], FR: ["fr"], BE: ["nl", "fr"], NL: ["nl"], IT: ["it"], ES: ["es", "ca", "gl", "eu"], PT: ["pt"], AD: ["ca", "es"], MT: ["mt"],
  PL: ["pl"], CZ: ["cs"], SK: ["sk"], HU: ["hu"], RO: ["ro"], MD: ["ro", "ru"], BG: ["bg"], SI: ["sl"], HR: ["hr"], BA: ["bs", "sr", "hr"], RS: ["sr"], ME: ["sr"], MK: ["mk"], AL: ["sq"], XK: ["sq"],
  UA: ["uk", "ru"], BY: ["ru", "be"], RU: ["ru"], LT: ["lt"], LV: ["lv", "ru"], EE: ["et", "ru"], FI: ["fi", "sv"], SE: ["sv"], NO: ["no"], DK: ["da"], IS: ["is"],
  BR: ["pt"], MX: ["es"], AR: ["es"], CO: ["es"], CL: ["es"], PE: ["es"], VE: ["es"], EC: ["es"], BO: ["es"], PY: ["es"], UY: ["es"], CR: ["es"], PA: ["es"], GT: ["es"], HN: ["es"], NI: ["es"], SV: ["es"], DO: ["es"], CU: ["es"], PR: ["es"], GQ: ["es"], HT: ["fr"],
};

/** What to listen for: the language of the app first, then those of the country, and always English, which people mix into all of them. */
export function regionalLanguages(own: WhisperLanguage | null, country: string): WhisperLanguage[] {
  const there = BY_COUNTRY[country.toUpperCase()] ?? [];
  return [...new Set([...(own ? [own] : []), ...there, "en" as const])];
}

/** Commands that are complete as they stand, in any region. They run without a model (diveInstant.ts). */
export const SHORT_COMMAND =
  /^(?:please )?(?:(?:scroll|page) (?:up|down)|scroll (?:up|down) (?:a (?:little|bit|lot)|more)|again|more|a (?:little|bit) more|keep (?:going|scrolling)|next tab|previous tab|new tab|close (?:this |the )?tab|go back|go forward|reload|refresh|undo|zoom (?:in|out)|stop|press (?:enter|escape|tab|space))$/iu;

/** An English sentence around names from another language, such as "Play Tum Hi Ho". */
export const ENGLISH_ORDER =
  /^(?:(?:please|hey|ok|okay|now|and|can you|could you|i want to|let'?s)[ ,]+)*(?:play|open|search|find|show|send|message|call|write|type|click|press|go|close|start|turn|order|book|buy|add|make|create|look|tell|read|watch|download|set|switch|put|scroll|pause|skip|next|google)\b/iu;

const STOP_WORDS = [
  // Hindi and Urdu, also in Latin letters, and other languages of India
  "रुको", "रुक जाओ", "रोको", "रोक दो", "बंद करो", "बन्द करो", "बंद कर दो", "बस", "बस करो", "رکو", "رک جاؤ", "بند کرو", "بس", "بس کرو", "ruko", "ruk jao", "roko", "rok do", "band karo", "band kar do", "bas", "bas karo",
  "நிறுத்து", "நிறுத்துங்கள்", "ఆపు", "ఆపండి", "থামো", "থামুন", "বন্ধ করো", "थांब", "थांबा", "बंद कर", "થોભો", "બંધ કરો", "ನಿಲ್ಲಿಸು", "ನಿಲ್ಲಿಸಿ", "നിർത്തൂ", "നിർത്തുക", "ਰੁਕੋ", "ਬੰਦ ਕਰੋ",
  // elsewhere
  "para", "pare", "parar", "detente", "alto", "arrête", "arrête ça", "arrêtez", "stopp", "halt", "hör auf", "aufhören", "ferma", "fermati", "basta", "berhenti", "hentikan", "hentikan itu", "dur", "durdur", "стоп", "остановись", "хватит", "стій",
  "توقف", "قف", "עצור", "停", "停止", "停下", "止まって", "止めて", "ストップ", "やめて", "멈춰", "그만", "정지", "dừng lại", "dừng", "หยุด", "simama", "tigil",
];
const STOP = new Set(STOP_WORDS);
/** "Stop" and nothing else, in the languages above. What asks to stop one thing, such as "gaana band karo", is a wish like any other. */
export function saysStop(text: string): boolean {
  return STOP.has(text.trim().toLowerCase().normalize("NFC").replace(/[\s.!?,।۔。！]+$/u, "").trim());
}

/** Said while OpenDive works. Only the ways to stop count: a yes must be pressed, because a video could say it too. */
export function meansStop(text: string): boolean {
  if (saysStop(text)) return true;
  // "no, the other one", "wait, not yet" and "stop scrolling" change the work and do not end it: the model hears them.
  return /^(?:(?:please|no|nope|okay|ok|hey|wait|just|now),? )*(?:stop|cancel|halt|abort|quit)(?:,? (?:stop|it|that|this|now|please|everything|all|working|right now|open ?dive))*[\s.!]*$/iu.test(
    text.trim(),
  );
}
