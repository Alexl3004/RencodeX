// ─────────────────────────────────────────────────────────────────────────────
// inspectorSections.ts — sections empilées de l'inspecteur (direction « Studio »), logique pure.
//
// L'inspecteur n'a plus de barre d'onglets : ses onglets sont rangés dans 5 SECTIONS (une seule ouverte).
//   Détection · Pistes (Pistes + Sous-titres) · Sortie (Nom de sortie) · Vérification · Avancé
//   (Infos, Analyse, Chapitre, Commande, Configuration).
// Les ids d'onglet (store, raccourcis, préférences, `focusTab`) ne changent pas : la section ouverte est celle qui
// contient l'onglet actif. Seul l'affichage regroupe, comme le faisait déjà « Avancé ».
// ─────────────────────────────────────────────────────────────────────────────

import type { AppFile } from "#lib/stores/types";
import { VERIFY_STATUS_LABEL } from "#lib/stores/encoding/verify";
import { detectionMarker } from "#lib/fileTable/rowSignals";
import { ADVANCED_TABS, type InspectorTab } from "./inspectorModel";

export const INSPECTOR_SECTIONS = ["detection", "pistes", "sortie", "verification", "avance"] as const;
export type InspectorSectionId = (typeof INSPECTOR_SECTIONS)[number];

export const SECTION_LABELS: Record<InspectorSectionId, string> = {
  detection: "Détection",
  pistes: "Pistes",
  sortie: "Sortie",
  verification: "Vérification",
  avance: "Avancé",
};

/** Onglets de chaque section, dans l'ordre d'affichage (le premier est celui qu'on ouvre par défaut). */
export const SECTION_TABS: Record<InspectorSectionId, readonly InspectorTab[]> = {
  detection: ["detection"],
  pistes: ["pistes", "soustitres"],
  sortie: ["apercu"],
  verification: ["verification"],
  avance: ADVANCED_TABS,
};

/** Section qui contient un onglet. */
export function sectionOf(tab: InspectorTab): InspectorSectionId {
  for (const s of INSPECTOR_SECTIONS) if (SECTION_TABS[s].includes(tab)) return s;
  return "pistes";
}

/** Onglets visibles d'une section (sous-ensemble de `visible`, dans l'ordre de la section). */
export function sectionTabs(section: InspectorSectionId, visible: readonly InspectorTab[]): InspectorTab[] {
  return SECTION_TABS[section].filter((t) => visible.includes(t));
}

/**
 * Onglet à activer quand on ouvre une section : pour « Avancé », le dernier sous-onglet utilisé s'il est visible ;
 * sinon le premier onglet visible de la section ; `null` si la section n'a rien de visible (elle est alors grisée).
 */
export function tabToOpen(
  section: InspectorSectionId,
  visible: readonly InspectorTab[],
  lastAdvanced?: InspectorTab,
): InspectorTab | null {
  const tabs = sectionTabs(section, visible);
  if (section === "avance" && lastAdvanced && tabs.includes(lastAdvanced)) return lastAdvanced;
  return tabs[0] ?? null;
}

/** Fichier dont la détection ne laisse aucun doute : type confirmé par TMDB avec une fiche exacte. */
export function detectionSettled(file: Parameters<typeof detectionMarker>[0] & Pick<AppFile, "remote_kind">): boolean {
  return detectionMarker(file)?.icon === "confirmed" && file.remote_kind?.confidence === "exact";
}

/**
 * Divulgation progressive du rail : une section n'y figure que lorsqu'elle sert.
 *  - Vérification : seulement quand elle a du contenu (fichier encodé), au lieu d'une icône grisée.
 *  - Détection : seulement après l'analyse, et en cas de doute (fiche proche ou ambiguë, correction manuelle,
 *    TMDB injoignable, type estimé). Sans doute, elle reste accessible depuis la ligne TMDB du résumé.
 * La section ouverte n'est jamais masquée (elle ne disparaît pas sous les yeux). Les autres sections restent toujours
 * affichées, grisées si besoin.
 */
export function railSectionHidden(
  section: InspectorSectionId,
  visible: readonly InspectorTab[],
  files: readonly (Parameters<typeof detectionMarker>[0] & Pick<AppFile, "remote_kind">)[],
  open: InspectorSectionId | null,
): boolean {
  if (section === open) return false;
  if (section !== "verification" && section !== "detection") return false;
  if (!tabToOpen(section, visible)) return true;
  return section === "detection" && files.length > 0 && files.every(detectionSettled);
}

/** « 1 vidéo · 2 audio · 5 sous-titres » : composition du fichier source (résumé de la section Pistes). */
export function streamsSummary(streams: readonly { codec_type: string }[]): string {
  const n = (t: string) => streams.filter((s) => s.codec_type === t).length;
  const v = n("video");
  const a = n("audio");
  const s = n("subtitle");
  return [
    v > 0 ? `${v} vidéo` : "",
    a > 0 ? `${a} audio` : "",
    s > 0 ? `${s} sous-titre${s > 1 ? "s" : ""}` : "",
  ].filter(Boolean).join(" · ");
}

export type SummaryFile = Pick<AppFile, "filename" | "container" | "streams" | "duration_secs" | "output_name" | "output_ext" | "status" | "result">;

/**
 * Résumé affiché à droite de l'en-tête d'une section repliée (fichier unique seulement ; `null` en multi ou sans
 * fichier). Aucune nouvelle règle : uniquement des valeurs déjà calculées ailleurs (ligne technique, rapport de
 * vérification, nom de sortie).
 */
export function sectionSummary(section: InspectorSectionId, file: SummaryFile | null): string {
  if (!file) return "";
  switch (section) {
    case "detection":
      return "";
    case "pistes":
      return streamsSummary(file.streams);
    case "sortie": {
      if (!file.output_name) return "";
      const ext = file.output_ext ? (file.output_ext.startsWith(".") ? file.output_ext : `.${file.output_ext}`) : "";
      return file.output_name + ext;
    }
    case "verification": {
      const r = file.result?.verify;
      if (r) return VERIFY_STATUS_LABEL[r.status];
      return file.status === "done" ? "Non vérifié" : "Après l'encodage";
    }
    case "avance":
      return "Infos · Analyse · Chapitres · Commande · Configuration";
  }
}
