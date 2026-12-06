const money = new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" });

/** Prices are stored in sen. */
export function rm(sen: number): string {
  return money.format(sen / 100).replace("MYR", "RM").replace(/ /g, " ");
}

export function timeAgo(unixSeconds: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(unixSeconds * 1000).toLocaleDateString("en-MY", { day: "numeric", month: "short" });
}

export function clock(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleTimeString("en-MY", { hour: "numeric", minute: "2-digit" });
}

export function day(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" });
}
