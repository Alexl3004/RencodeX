// ─────────────────────────────────────────────────────────────────────────────
// ffmpegMenuModel.ts — contenu de « Paramètres › FFmpeg ▸ ». Logique pure, testable (aucune dépendance Svelte / Tauri /
// DOM) : MenuBar fournit l'état lu dans `ffmpegSetup` et reçoit les lignes à dessiner.
//
// Ligne d'état (lecture seule) · « Relire l'état de FFmpeg » · séparateur · « Rechercher une mise à jour » + ligne de
// résultat (lecture seule) · séparateur · « FFmpeg… » (fenêtre complète : chemin, téléchargement, test NVENC).
// Rien n'est installé depuis le menu : une mise à jour disponible renvoie vers la fenêtre.
// ─────────────────────────────────────────────────────────────────────────────

export interface FfmpegMenuInput {
  /** Dernière détection (`null` : pas encore lue). */
  detection: { ready: boolean; version: string | null } | null;
  update: { status: "not_installed" | "up_to_date" | "update_available" | "unknown"; latestVersion: string | null } | null;
  updateChecking: boolean;
  updateError: string | null;
  /** Téléchargement / installation en cours (fenêtre FFmpeg) : les actions du menu attendent. */
  busy: boolean;
}

export interface FfmpegMenuModel {
  statusLine: string;
  refresh: { label: string; disabled: boolean };
  checkUpdate: { label: string; disabled: boolean };
  /** Résultat de la dernière recherche (lecture seule), `null` tant qu'aucune n'a été faite. */
  updateLine: string | null;
  manageLabel: string;
  /** Valeur à droite de « FFmpeg ▸ » : version, « Introuvable », ou `undefined` tant que l'état est inconnu. */
  value: string | undefined;
}

/** « 7.1-full_build-www.gyan.dev » → « 7.1 » : la valeur à droite reste courte. */
export function shortFfmpegVersion(v: string): string {
  return v.match(/^n?(\d+(?:\.\d+)*)/)?.[1] ?? v;
}

export function buildFfmpegMenu(i: FfmpegMenuInput): FfmpegMenuModel {
  const d = i.detection;
  const version = d?.version ? shortFfmpegVersion(d.version) : null;
  const statusLine = d === null ? "État de FFmpeg inconnu"
    : !d.ready ? "FFmpeg introuvable ou inutilisable"
    : version ? `FFmpeg ${version} · prêt` : "FFmpeg prêt";

  let updateLine: string | null = null;
  if (i.updateChecking) updateLine = "Recherche en cours…";
  else if (i.updateError) updateLine = "Vérification impossible";
  else if (i.update) {
    const u = i.update;
    updateLine = u.status === "up_to_date" ? "FFmpeg est à jour"
      : u.status === "update_available" ? `Mise à jour disponible${u.latestVersion ? ` : ${shortFfmpegVersion(u.latestVersion)}` : ""} (FFmpeg…)`
      : u.status === "not_installed" ? "FFmpeg n'est pas installé"
      : "Version la plus récente inconnue";
  }

  return {
    statusLine,
    refresh: { label: "Relire l'état de FFmpeg", disabled: i.busy },
    checkUpdate: { label: "Rechercher une mise à jour", disabled: i.busy || i.updateChecking },
    updateLine,
    manageLabel: "FFmpeg…",
    value: d === null ? undefined : !d.ready ? "Introuvable" : (version ?? "Prêt"),
  };
}
