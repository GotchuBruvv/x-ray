import type { When } from "./hubTypes.ts";

const between = (v: number, max: number) => Number.isInteger(v) && v >= 0 && v <= max;
export function checkWhen(w: When): When {
  if (w?.every === "once" && typeof w.at === "string" && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)?$/.test(w.at) && Number.isFinite(Date.parse(w.at)) && new Date(w.at.slice(0, 10)).toISOString().startsWith(w.at.slice(0, 10))) return { every: "once", at: new Date(w.at).toISOString() };
  if (w?.every === "hour" && between(w.minute, 59)) return { every: "hour", minute: w.minute };
  if (w && "time" in w && typeof w.time === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(w.time)) {
    const { every, time } = w;
    if (every === "day" || every === "weekdays") return { every, time };
    if (every === "week" && Array.isArray(w.days) && w.days.length && w.days.length <= 7 && w.days.every(d => between(d, 6))) return { every, time, days: [...new Set(w.days)] };
    if (every === "month" && between(w.day, 31) && w.day) return { every, time, day: w.day };
  }
  throw new Error("Choose a valid date and time.");
}

/** Local calendar days, skipping absent times and taking a repeated daily time only once. */
export function nextRun(when: When, now: Date = new Date()): string | null {
  const w = checkWhen(when);
  if (w.every === "once") return Date.parse(w.at) > +now ? w.at : null;
  if (w.every === "hour") {
    for (let t = Math.floor(+now / 60000) * 60000 + 60000; t <= +now + 10800000; t += 60000)
      if (new Date(t).getMinutes() === w.minute) return new Date(t).toISOString();
    return null;
  }
  const [h, m] = w.time.split(":").map(Number);
  for (let i = 0; i < 70; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, h, m);
    if (d <= now || d.getHours() !== h || d.getMinutes() !== m) continue;
    if (w.every === "weekdays" && !(d.getDay() >= 1 && d.getDay() <= 5)) continue;
    if (w.every === "week" && !w.days.includes(d.getDay())) continue;
    if (w.every === "month" && w.day !== d.getDate()) continue;
    return d.toISOString();
  }
  return null;
}
