// ─────────────────────────────────────────────────────────────────────────────
// opensubtitlesMenuModel.ts — contenu du sous-menu « Paramètres › OpenSubtitles ▸ ». Logique pure, testable (aucune
// dépendance Svelte / Tauri / DOM) : MenuBar fournit l'état des réglages et reçoit les lignes à dessiner.
// Modèle : `detectionMenuModel.ts`.
//
// Lignes : état en lecture seule · case « Activer la recherche OpenSubtitles » · séparateur ·
//   « Identifiants ▸ » (présence de la clé / de l'identifiant / du mot de passe, Saisir / Modifier…, Tester la connexion) ·
//   « Quota ▸ » (restant, Actualiser) · « Langues préférées ▸ » (une case par langue) · séparateur · « Ouvrir OpenSubtitles… ».
//
// SECRETS : jamais la clé ni le mot de passe, seulement leur présence. « Saisir les identifiants… » ouvre la fenêtre sur
// leur ligne (il faut les taper). « Supprimer les identifiants » n'est PAS dans le menu : il demande une confirmation
// (pied de la fenêtre).
// ─────────────────────────────────────────────────────────────────────────────

import { activationStatus, languageEntries, languageLabel, quotaLine, resetIn, type Quota } from "../prefs/opensubtitlesModel";

export interface OpenSubtitlesMenuInput {
  /** Valeurs ENREGISTRÉES (jamais le brouillon de la fenêtre). */
  enabled: boolean;
  hasApiKey: boolean;
  username: string;
  hasPassword: boolean;
  /** Langues préférées enregistrées, par ordre de préférence. */
  languages: readonly string[];
  /** Réglages lus (sinon les cases n'agissent pas encore). */
  loaded: boolean;
  /** Une écriture de config est en cours. */
  saving: boolean;
  testing: boolean;
  quotaLoading: boolean;
  /** Dernier test de connexion, ou `null`. */
  testResult: { ok: boolean; message: string } | null;
  quota: Quota | null;
  quotaError: string | null;
  /** Saisie en cours dans la fenêtre, non enregistrée : permet de tester sans enregistrer (présence seulement). */
  typed: { apiKey: boolean; username: boolean; password: boolean };
  /** Horloge du menu (pour « Réinitialisation : dans 3 h »). */
  now: number;
}

export interface OpenSubtitlesAction { label: string; disabled: boolean }

export interface OpenSubtitlesLanguageRow { id: string; label: string; checked: boolean; disabled: boolean }

export interface OpenSubtitlesMenuModel {
  /** Valeur à droite de « OpenSubtitles ▸ » : « Activée », « Incomplète » ou « Désactivée ». */
  value: string;
  /** Ligne d'état (lecture seule), mêmes mots que la page. */
  statusLine: string;
  toggle: { label: string; checked: boolean; disabled: boolean };
  credentials: {
    heading: string;
    /** Valeur à droite de « Identifiants ▸ » : « Complets » ou « Incomplets ». */
    value: string;
    keyLine: string;
    userLine: string;
    passLine: string;
    /** « Saisir les identifiants… » / « Modifier les identifiants… » : ouvre la fenêtre sur le groupe Identifiants. */
    edit: { label: string; anchor: string };
    test: OpenSubtitlesAction;
    testResult: { text: string; tone: "success" | "danger" } | null;
  };
  quota: {
    heading: string;
    /** Valeur à droite de « Quota ▸ » : « 12 téléchargements » ou « — ». */
    value: string;
    line: string;
    resetLine: string | null;
    errorLine: string | null;
    refresh: OpenSubtitlesAction;
  };
  languages: {
    heading: string;
    /** Valeur à droite de « Langues préférées ▸ » : « FR, EN » ou « Aucune ». */
    value: string;
    rows: OpenSubtitlesLanguageRow[];
    /** « Ordre : Français, Anglais » (l'ordre se change dans la fenêtre), ou « Aucune langue sélectionnée ». */
    orderLine: string;
  };
  openLabel: string;
  /** Ancres des groupes de la fenêtre (titres de `SettingGroup`). */
  anchors: { credentials: string; languages: string };
}

export const OS_CREDENTIALS_ANCHOR = "Identifiants";
export const OS_LANGUAGES_ANCHOR = "Langues préférées";

/** Clé, identifiant et mot de passe enregistrés. */
export const credentialsComplete = (i: Pick<OpenSubtitlesMenuInput, "hasApiKey" | "username" | "hasPassword">): boolean =>
  i.hasApiKey && i.username.trim() !== "" && i.hasPassword;

export function openSubtitlesValue(i: Pick<OpenSubtitlesMenuInput, "enabled" | "hasApiKey" | "username" | "hasPassword">): string {
  if (!i.enabled) return "Désactivée";
  return credentialsComplete(i) ? "Activée" : "Incomplète";
}

export function buildOpenSubtitlesMenu(i: OpenSubtitlesMenuInput): OpenSubtitlesMenuModel {
  const complete = credentialsComplete(i);
  const busy = i.saving || i.testing;
  // Un test est possible avec ce qui est enregistré OU saisi dans la fenêtre (même règle que le bouton de la page).
  const testable = (i.hasApiKey || i.typed.apiKey) && (i.username.trim() !== "" || i.typed.username) && (i.hasPassword || i.typed.password);
  const anyCredential = i.hasApiKey || i.username.trim() !== "" || i.hasPassword;
  const reset = resetIn(i.quota?.reset_at ?? null, i.now);
  return {
    value: openSubtitlesValue(i),
    statusLine: activationStatus(i.enabled, i.enabled && !complete),
    toggle: { label: "Activer la recherche OpenSubtitles", checked: i.enabled, disabled: !i.loaded || i.saving },
    credentials: {
      heading: "Identifiants",
      value: complete ? "Complets" : "Incomplets",
      keyLine: i.hasApiKey ? "Clé API : enregistrée (chiffrée sur ce PC)" : "Clé API : aucune",
      userLine: i.username.trim() !== "" ? `Identifiant : ${i.username.trim()}` : "Identifiant : aucun",
      passLine: i.hasPassword ? "Mot de passe : enregistré (chiffré sur ce PC)" : "Mot de passe : aucun",
      edit: { label: anyCredential ? "Modifier les identifiants…" : "Saisir les identifiants…", anchor: OS_CREDENTIALS_ANCHOR },
      test: { label: i.testing ? "Test en cours…" : "Tester la connexion", disabled: busy || !testable },
      testResult: i.testResult ? { text: i.testResult.message, tone: i.testResult.ok ? "success" : "danger" } : null,
    },
    quota: {
      heading: "Quota",
      value: i.quotaLoading ? "…" : quotaLine(i.quota),
      line: `Quota restant : ${i.quotaLoading ? "…" : quotaLine(i.quota)}`,
      resetLine: reset ? `Réinitialisation : ${reset}` : null,
      errorLine: i.quotaError,
      refresh: { label: i.quotaLoading ? "Actualisation…" : "Actualiser le quota", disabled: i.quotaLoading || !complete },
    },
    languages: {
      heading: "Langues préférées",
      value: i.languages.length === 0 ? "Aucune" : i.languages.map((c) => c.toUpperCase()).join(", "),
      rows: languageEntries(i.languages).map((l) => ({
        id: l.code,
        label: l.label,
        checked: i.languages.includes(l.code),
        disabled: !i.loaded || i.saving,
      })),
      orderLine: i.languages.length === 0 ? "Aucune langue sélectionnée" : `Ordre : ${i.languages.map(languageLabel).join(", ")}`,
    },
    openLabel: "Ouvrir OpenSubtitles…",
    anchors: { credentials: OS_CREDENTIALS_ANCHOR, languages: OS_LANGUAGES_ANCHOR },
  };
}
