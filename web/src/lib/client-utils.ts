export type ClientCurrency = "KRW" | "USD" | "EUR" | "JPY";

/** Escapes HTML special characters for safe template-literal DOM updates. */
export function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Dispatches an analytics event through global window.smTrack when present. */
export function trackEvent(name: string, params?: Record<string, unknown>): void {
  if (typeof window !== "undefined" && typeof window.smTrack === "function") {
    window.smTrack(name, params);
  }
}

/** Formats currency amounts consistently across interactive calculators and studios. */
export function fmtMoney(val: number, cur: ClientCurrency, isKo: boolean): string {
  if (!Number.isFinite(val)) return "—";
  if (cur === "KRW") {
    const s = new Intl.NumberFormat("ko-KR").format(Math.round(val));
    return isKo ? `${s}원` : `₩${s}`;
  }
  if (cur === "JPY") {
    const s = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(Math.round(val));
    return `¥${s}`;
  }
  const sym = cur === "EUR" ? "€" : "$";
  const s = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
  return `${sym}${s}`;
}
