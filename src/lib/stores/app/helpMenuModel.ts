// ─────────────────────────────────────────────────────────────────────────────
// helpMenuModel.ts — contenu du sous-menu « Aide › À propos ▸ ». Logique pure, testable (aucune dépendance Svelte /
// Tauri / DOM) : MenuBar fournit l'état de `about` (version, vérification de mise à jour) et reçoit les lignes à dessiner.
//
// Lignes : version installée (lecture seule) · « Rechercher des mises à jour » · ligne de résultat · « Mise à jour vX… »
// (seulement si une version est disponible) · séparateur · « Ouvrir À propos… ». L'INSTALLATION reste dans la fenêtre
// (elle relance l'application : les notes de version doivent être lues avant).
// ─────────────────────────────────────────────────────────────────────────────

/** Sous-ensemble de `UpdateStatus` (about.svelte.ts), recopié ici pour garder ce module sans dépendance Tauri. */
export type AboutStatus = "idle" | "checking" | "uptodate" | "available" | "downloading" | "installing" | "error";

export interface AboutMenuInput {
  version: string | null;
  status: AboutStatus;
  latestVersion: string | null;
  /** Horodatage (ms) de la dernière vérification, `null` si jamais vérifié. */
  lastCheckedAt: number | null;
}

export type ResultTone = "neutral" | "success" | "warning" | "danger";

export interface AboutMenuModel {
  /** « Version installée : 1.5.2 » (ligne d'information, non cliquable). */
  versionLine: string;
  check: {
    label: string;
    /** Vérification ou installation en cours : l'entrée reste affichée mais n'agit plus. */
    disabled: boolean;
  };
  /** Ligne de résultat (lecture seule), `null` tant qu'aucune vérification n'a eu lieu. */
  result: { text: string; tone: ResultTone } | null;
  /** « Mise à jour v1.5.3… » : `null` sans version disponible. Ouvre la fenêtre À propos (notes de version). */
  update: { label: string } | null;
  openLabel: string;
  /** Valeur courante à droite de « À propos ▸ » : la version, ou `undefined` (la pastille de mise à jour la remplace). */
  value: string | undefined;
}

export const ABOUT_CHECK_LABEL = "Rechercher des mises à jour";
export const ABOUT_OPEN_LABEL = "Ouvrir À propos…";

/** « 14:32 » (heure locale, 24 h). */
export function formatClock(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function buildAboutMenu(input: AboutMenuInput): AboutMenuModel {
  const { version, status, latestVersion, lastCheckedAt } = input;
  const busy = status === "checking" || status === "downloading" || status === "installing";

  let result: AboutMenuModel["result"] = null;
  switch (status) {
    case "uptodate":
      result = { text: lastCheckedAt !== null ? `À jour (vérifié à ${formatClock(lastCheckedAt)})` : "À jour", tone: "success" };
      break;
    case "available":
      result = { text: latestVersion ? `Version ${latestVersion} disponible` : "Nouvelle version disponible", tone: "warning" };
      break;
    case "downloading":
    case "installing":
      result = { text: "Installation en cours…", tone: "neutral" };
      break;
    case "error":
      result = { text: "Échec de la vérification", tone: "danger" };
      break;
    // « idle » et « checking » : pas de résultat (le libellé de l'entrée dit « Vérification… »).
  }

  const update = status === "available" ? { label: latestVersion ? `Mise à jour v${latestVersion}…` : "Mise à jour…" } : null;

  return {
    versionLine: `Version installée : ${version ?? "—"}`,
    check: { label: status === "checking" ? "Vérification…" : ABOUT_CHECK_LABEL, disabled: busy },
    result,
    update,
    openLabel: ABOUT_OPEN_LABEL,
    value: status === "available" || !version ? undefined : `v${version}`,
  };
}
