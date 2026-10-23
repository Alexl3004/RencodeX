// windowMetrics.ts — OUTIL DE MESURE JETABLE (dev uniquement : importé derrière `import.meta.env.DEV`, absent du build).
//
// Usage (npm run tauri dev) : ouvrir chaque fenêtre ; elle est mesurée toute seule à l'ouverture. Puis, dans la console :
//   copy(__rxTable())      → tableau Markdown de toutes les fenêtres ouvertes depuis le lancement
//   __rxMetrics            → données brutes
//   __rxReset()            → vide la collecte (à faire quand on change de taille d'écran / de zoom)
// Mesure : hauteur NATURELLE (densité d'origine), hauteur APRÈS compactage, plafond du viewport courant, dépassement, groupes.

import { heightCap } from "$lib/ui/windowSizing";

export interface GroupMetric { name: string; height: number }
export interface WindowMetric {
  id: string;
  viewport: string;
  natural: number;
  compact: number;
  cap: number;
  overflows: boolean;
  groups: GroupMetric[];
}

const GROUP_SELECTOR = ".sg, .ed-block, .content-section > section, .content-section > .mention-box";

/** Nom d'un groupe : titre h3/h2 s'il existe, sinon début de texte. */
function groupName(el: Element): string {
  const h = el.querySelector("h3, h2, .mention-title, legend");
  return (h?.textContent ?? el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40) || "(sans titre)";
}

export function formatTable(rows: readonly WindowMetric[]): string {
  const head = "| Fenêtre | Viewport | Hauteur naturelle | Hauteur après compactage | Plafond | Dépasse ? | Groupes (nom + hauteur) |\n|---|---|---|---|---|---|---|";
  const body = rows.map((r) =>
    `| ${r.id} | ${r.viewport} | ${r.natural} | ${r.compact} | ${Math.round(r.cap)} | ${r.overflows ? "oui" : "non"} | ${r.groups.map((g) => `${g.name} (${g.height})`).join(" ; ") || "—"} |`);
  return [head, ...body].join("\n");
}

/** Hauteur du cadre quand le contenu n'est pas contraint (même mode que l'auto-size). */
function naturalHeight(modal: HTMLElement): number {
  modal.dataset.winMeasuring = "";
  try { return modal.offsetHeight; } finally { delete modal.dataset.winMeasuring; }
}

export function measureWindow(id: string, host: HTMLElement, modal: HTMLElement, vp: { width: number; height: number }): WindowMetric {
  const compact = naturalHeight(modal);
  // Densité d'origine : on retire le marqueur le temps de la lecture (les variables compactes ne s'appliquent plus).
  host.removeAttribute("data-surface");
  const natural = naturalHeight(modal);
  host.setAttribute("data-surface", "window");
  const cap = heightCap(vp.height);
  const groups = [...host.querySelectorAll(GROUP_SELECTOR)].map((el) => ({ name: groupName(el), height: Math.round((el as HTMLElement).offsetHeight) }));
  return { id, viewport: `${vp.width}×${vp.height}@${window.devicePixelRatio}`, natural, compact, cap, overflows: compact > cap, groups };
}

const store: WindowMetric[] = [];

/** Mesure à l'ouverture (après le premier rendu, contenu asynchrone inclus) ; remplace la ligne précédente de la même fenêtre. */
export function recordWindow(id: string, host: HTMLElement, modal: HTMLElement, vp: { width: number; height: number }): void {
  const w = window as unknown as Record<string, unknown>;
  w.__rxMetrics = store;
  w.__rxTable = () => formatTable(store);
  w.__rxReset = () => { store.length = 0; };
  setTimeout(() => {
    if (!host.isConnected) return;
    const m = measureWindow(id, host, modal, vp);
    const i = store.findIndex((r) => r.id === id && r.viewport === m.viewport);
    if (i >= 0) store[i] = m; else store.push(m);
    console.info("[rxMeasure]", m);
  }, 1200);
}
