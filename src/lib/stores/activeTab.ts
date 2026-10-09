// ─────────────────────────────────────────────────────────────────────────────
// activeTab.ts — mémorisation de l'onglet principal entre deux lancements.
// Logique pure (testable) : la valeur lue dans localStorage est validée avant
// d'être utilisée, une valeur inconnue ou corrompue retombe sur `fallback`.
// ─────────────────────────────────────────────────────────────────────────────

export const ACTIVE_TAB_KEY = "rencodex.activeTab";

export function restoreTab<T extends string>(
  raw: string | null,
  valid: readonly T[],
  fallback: T,
): T {
  return raw !== null && (valid as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

export function readSavedTab(): string | null {
  try { return localStorage.getItem(ACTIVE_TAB_KEY); } catch { return null; }
}

export function saveTab(id: string): void {
  try { localStorage.setItem(ACTIVE_TAB_KEY, id); } catch { /* ignoré */ }
}