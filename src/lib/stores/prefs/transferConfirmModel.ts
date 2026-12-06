// ─────────────────────────────────────────────────────────────────────────────
// transferConfirmModel.ts — contenu de la modale de confirmation d'un export / import de configuration : quelles
// sections sont (ou ne sont pas) concernées, avec leur résumé, et les garanties à connaître avant de continuer.
// Logique pure, testable (aucune dépendance Svelte / Tauri / DOM) ; la modale (ConfigTransferModal) ne fait que dessiner.
// ─────────────────────────────────────────────────────────────────────────────

import type { SectionId, SectionPreview } from "./configTransfer";

export type TransferMode = "export" | "import";

export interface TransferRow {
  id: SectionId;
  label: string;
  /** Résumé du contenu (« 12 presets ») ou raison de l'exclusion. */
  summary: string;
  /** Avertissement sous la ligne (chemins locaux, token Discord…). */
  hint?: string;
  /** Ligne cochée : exportée / importée. Sinon : montrée grisée, pour savoir ce qui reste de côté. */
  included: boolean;
  /** Absente du fichier (ancien export, export partiel) : la case est désactivée. */
  available: boolean;
}

export interface TransferConfirmModel {
  mode: TransferMode;
  title: string;
  /** Phrase d'introduction (« 12 sections seront exportées. »). */
  headline: string;
  rows: TransferRow[];
  includedCount: number;
  /** Garanties (sauvegarde préalable, token, redémarrage…). */
  notes: string[];
  /** Points d'attention (token en clair dans le fichier). */
  warnings: string[];
  confirmLabel: string;
  cancelLabel: string;
  /** Les cases sont modifiables (« Tout cocher / décocher » compris). */
  togglable: true;
}

export interface TransferContext {
  /** Import : « Exportée le 03/09/2026 14:32 · schéma v2 », déjà formaté. */
  sourceLine?: string;
  /** Import : le fichier contient un token Discord en clair. */
  plainToken?: boolean;
  /** Import d'une sauvegarde de la liste (« Restaurer ») : la modale porte ce nom, pas « Importer ». */
  restore?: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

/** « 3 sections seront exportées. » / « 1 section sera importée. » */
export function headline(mode: TransferMode, n: number): string {
  const verb = mode === "export" ? "exporté" : "importé";
  if (n === 0) return `Aucune section à ${mode === "export" ? "exporter" : "importer"}.`;
  return n > 1 ? `${n} sections seront ${verb}es.` : `1 section sera ${verb}e.`;
}

const EXCLUDED_PATHS = "non inclus : propres à cet ordinateur";

/** Sélection de départ : ce qui est coché par défaut et présent dans le fichier (`defaultSelection`), + les chemins si demandé. */
export type TransferSelection = Partial<Record<SectionId, boolean>>;

export function buildTransferConfirm(
  mode: TransferMode,
  previews: readonly SectionPreview[],
  selection: Readonly<TransferSelection>,
  ctx: TransferContext = {},
): TransferConfirmModel {
  const all: TransferRow[] = previews.map((p) => {
    const included = !!selection[p.id] && p.available;
    const summary = !included && p.available && mode === "export" && p.id === "paths" ? EXCLUDED_PATHS : p.summary;
    return { id: p.id, label: p.label, summary, ...(p.hint ? { hint: p.hint } : {}), included, available: p.available };
  });
  // Ordre d'origine conservé : une ligne ne saute pas quand on la coche ou la décoche.
  const rows = all;
  const n = rows.filter((r) => r.included).length;

  const notes: string[] = [];
  const warnings: string[] = [];
  if (mode === "export") {
    notes.push("Le token Discord n'est jamais exporté.");
    notes.push(selection.paths && previews.some((p) => p.id === "paths" && p.available)
      ? "Les chemins locaux sont inclus : le fichier convient à cet ordinateur, pas à un autre."
      : "Les chemins locaux sont exclus : le fichier peut être importé sur un autre ordinateur.");
  } else {
    if (ctx.sourceLine) notes.push(ctx.sourceLine);
    notes.push("Préréglages déjà présents à l'identique : ignorés. Même nom mais contenu différent : les deux sont conservés (« Nom (2) »). Vos chemins locaux ne sont pas modifiés.");
    notes.push(`Une sauvegarde de votre configuration actuelle est créée avant ${ctx.restore ? "la restauration" : "l'import"}, puis l'application redémarre.`);
    if (ctx.plainToken) warnings.push("Ce fichier contient un token Discord en clair : il sera ignoré (celui de cet ordinateur est conservé).");
  }

  return {
    mode,
    title: mode === "export" ? "Exporter la configuration" : ctx.restore ? "Restaurer la sauvegarde" : "Importer la configuration",
    headline: headline(mode, n),
    rows,
    includedCount: n,
    notes,
    warnings,
    confirmLabel: mode === "export" ? "Choisir le fichier…" : ctx.restore ? "Restaurer" : "Importer",
    cancelLabel: "Annuler",
    togglable: true,
  };
}
