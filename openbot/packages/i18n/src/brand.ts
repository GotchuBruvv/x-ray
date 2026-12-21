/**
 * The app is a fork of OpenBot with the name X-RAY. Its texts keep the original catalogs, so that updates of OpenBot can
 * be merged, and the name changes when a text is shown. Services that OpenBot itself runs keep their real name.
 */
const SERVICES = /OpenBot(?! (?:first|account|accounts|app|apps|extension|servers|Commercial|GitHub|Telegram|bot|service|support|team|credits?|licen[cs]e)\b)/gu;

/** What a person pays for or signs up to is OpenBot's own offer, so those texts name OpenBot. */
const OPENBOT_OFFERS = new RegExp(
  [
    "^(?:billing|credits|license|referral|extension|sitePage|webClient)\\.",
    "^mobile\\.",
    "^app\\.(?:socialFollow|githubStar|rail\\.website)",
    "^account\\.login\\.(?:connecting|signIn|unavailable|stillUnreachable|loadFailed|company)",
    "^settings\\.(?:mobileConnect|profile\\.(?:email|deletion|sessions)|tab\\.hostedServers)",
    "^settings\\.notification(?:Matrix\\.updateServer|Rules\\.olderServers)",
    "^server\\.(?:update|compatibility)",
    "^onboarding\\.(?:existing|setup\\.(?:remote|description))",
  ].join("|"),
  "u",
);

export function withAppName(text: string, key = ""): string {
  if (OPENBOT_OFFERS.test(key)) return text;
  return text.includes("OpenBot") ? text.replace(SERVICES, "X-RAY") : text;
}
