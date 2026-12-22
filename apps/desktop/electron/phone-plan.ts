import type { When } from "@xray/engine";

export function planWhen(old?: When, time?: string): When {
  if (time) return { every: old?.every === "weekdays" ? "weekdays" : "day", time };
  if (!old) throw new Error("Enter a time.");
  return old;
}

export function phoneWhen(w: When) {
  switch (w.every) {
    case "once": return { when: "Once at " + new Date(w.at).toLocaleString() };
    case "hour": return { when: "Every hour at :" + String(w.minute).padStart(2, "0") };
    case "week": return { when: "Every " + w.days.map(d => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ") + " at " + w.time };
    case "month": return { when: "Every month on day " + w.day + " at " + w.time };
    case "day": return { when: "Every day at " + w.time, repeat: "daily" as const, time: w.time };
    case "weekdays": return { when: "Every weekday at " + w.time, repeat: "weekdays" as const, time: w.time };
  }
}
