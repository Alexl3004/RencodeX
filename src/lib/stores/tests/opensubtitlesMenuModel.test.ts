import { describe, it, expect } from "vitest";
import { buildOpenSubtitlesMenu, openSubtitlesValue, type OpenSubtitlesMenuInput } from "../app/opensubtitlesMenuModel";

const NOW = Date.parse("2026-11-05T12:00:00Z");
const base = (o: Partial<OpenSubtitlesMenuInput> = {}): OpenSubtitlesMenuInput => ({
  enabled: true, hasApiKey: true, username: "alice", hasPassword: true, languages: ["fr", "en"],
  loaded: true, saving: false, testing: false, quotaLoading: false,
  testResult: null, quota: { remaining: 12, reset_at: null }, quotaError: null,
  typed: { apiKey: false, username: false, password: false }, now: NOW, ...o,
});

describe("openSubtitlesValue", () => {
  it("Activée / Incomplète / Désactivée", () => {
    expect(openSubtitlesValue(base())).toBe("Activée");
    expect(openSubtitlesValue(base({ hasPassword: false }))).toBe("Incomplète");
    expect(openSubtitlesValue(base({ username: "  " }))).toBe("Incomplète");
    expect(openSubtitlesValue(base({ enabled: false }))).toBe("Désactivée");
  });
});

describe("buildOpenSubtitlesMenu", () => {
  it("buildOpenSubtitlesMenu", () => {
    // case d'activation : état courant, inactive tant que la config n'est pas lue ou pendant une écriture
    {
      expect(buildOpenSubtitlesMenu(base()).toggle).toMatchObject({ checked: true, disabled: false });
      expect(buildOpenSubtitlesMenu(base({ loaded: false })).toggle.disabled).toBe(true);
      expect(buildOpenSubtitlesMenu(base({ saving: true })).toggle.disabled).toBe(true);
      expect(buildOpenSubtitlesMenu(base({ enabled: false })).toggle.checked).toBe(false);
    }
    // ligne d'état : mêmes mots que la page (désactivée, incomplète, active)
    {
      expect(buildOpenSubtitlesMenu(base({ enabled: false })).statusLine).toMatch(/^Désactivée/);
      expect(buildOpenSubtitlesMenu(base({ hasApiKey: false })).statusLine).toMatch(/^Configuration incomplète/);
      expect(buildOpenSubtitlesMenu(base()).statusLine).toMatch(/^Active/);
    }
    // identifiants : présence seulement, jamais la clé ni le mot de passe ; Saisir / Modifier
    {
      const m = buildOpenSubtitlesMenu(base());
      expect(m.credentials.keyLine).toBe("Clé API : enregistrée (chiffrée sur ce PC)");
      expect(m.credentials.userLine).toBe("Identifiant : alice");
      expect(m.credentials.passLine).toContain("enregistré");
      expect(m.credentials.value).toBe("Complets");
      expect(m.credentials.edit).toEqual({ label: "Modifier les identifiants…", anchor: "Identifiants" });
      const empty = buildOpenSubtitlesMenu(base({ hasApiKey: false, username: "", hasPassword: false }));
      expect(empty.credentials.edit.label).toBe("Saisir les identifiants…");
      expect(empty.credentials.value).toBe("Incomplets");
      expect(empty.credentials.keyLine).toBe("Clé API : aucune");
      expect(empty.credentials.userLine).toBe("Identifiant : aucun");
    }
    // test de connexion : possible avec le enregistré OU la saisie en cours, pas pendant un test ; résultat avec ton
    {
      const none = { hasApiKey: false, username: "", hasPassword: false };
      expect(buildOpenSubtitlesMenu(base(none)).credentials.test.disabled).toBe(true);
      expect(buildOpenSubtitlesMenu(base({ ...none, typed: { apiKey: true, username: true, password: true } })).credentials.test.disabled).toBe(false);
      expect(buildOpenSubtitlesMenu(base({ ...none, typed: { apiKey: true, username: false, password: true } })).credentials.test.disabled).toBe(true);
      expect(buildOpenSubtitlesMenu(base()).credentials.test.disabled).toBe(false);
      expect(buildOpenSubtitlesMenu(base({ testing: true })).credentials.test).toMatchObject({ label: "Test en cours…", disabled: true });
      expect(buildOpenSubtitlesMenu(base({ testResult: { ok: false, message: "Clé refusée" } })).credentials.testResult).toEqual({ text: "Clé refusée", tone: "danger" });
      expect(buildOpenSubtitlesMenu(base({ testResult: { ok: true, message: "OK" } })).credentials.testResult?.tone).toBe("success");
    }
    // quota : valeur, remise à zéro connue ou non, erreur ; « Actualiser » inactif sans identifiants complets ou en cours
    {
      const m = buildOpenSubtitlesMenu(base());
      expect(m.quota.line).toBe("Quota restant : 12 téléchargements");
      expect(m.quota.value).toBe("12 téléchargements");
      expect(m.quota.resetLine).toBeNull();
      expect(m.quota.refresh.disabled).toBe(false);
      expect(buildOpenSubtitlesMenu(base({ quota: null })).quota.line).toBe("Quota restant : —");
      expect(buildOpenSubtitlesMenu(base({ quota: { remaining: 0, reset_at: "2026-11-05T15:00:00Z" } })).quota.resetLine).toBe("Réinitialisation : dans 3 h");
      expect(buildOpenSubtitlesMenu(base({ quotaError: "Réseau coupé" })).quota.errorLine).toBe("Réseau coupé");
      expect(buildOpenSubtitlesMenu(base({ quotaLoading: true })).quota.refresh).toMatchObject({ label: "Actualisation…", disabled: true });
      expect(buildOpenSubtitlesMenu(base({ hasPassword: false })).quota.refresh.disabled).toBe(true);
    }
    // langues : une case par langue proposée, cochées selon l'enregistré, ordre rappelé, code inconnu conservé
    {
      const m = buildOpenSubtitlesMenu(base());
      expect(m.languages.value).toBe("FR, EN");
      expect(m.languages.rows.find((r) => r.id === "fr")).toMatchObject({ label: "Français", checked: true, disabled: false });
      expect(m.languages.rows.find((r) => r.id === "de")?.checked).toBe(false);
      expect(m.languages.orderLine).toBe("Ordre : Français, Anglais");
      const odd = buildOpenSubtitlesMenu(base({ languages: ["nl"] }));
      expect(odd.languages.rows.find((r) => r.id === "nl")).toMatchObject({ label: "NL", checked: true });
      const none = buildOpenSubtitlesMenu(base({ languages: [] }));
      expect(none.languages.value).toBe("Aucune");
      expect(none.languages.orderLine).toBe("Aucune langue sélectionnée");
      expect(buildOpenSubtitlesMenu(base({ saving: true })).languages.rows.every((r) => r.disabled)).toBe(true);
      expect(buildOpenSubtitlesMenu(base({ loaded: false })).languages.rows.every((r) => r.disabled)).toBe(true);
    }
    // ouvrir la fenêtre : libellé et ancres correspondant aux groupes de la page
    {
      const m = buildOpenSubtitlesMenu(base());
      expect(m.openLabel).toBe("Ouvrir OpenSubtitles…");
      expect(m.anchors).toEqual({ credentials: "Identifiants", languages: "Langues préférées" });
    }
    // aucun secret dans le modèle
    {
      expect(JSON.stringify(buildOpenSubtitlesMenu(base()))).not.toMatch(/api_?key"?\s*:\s*"[^"]{6,}/i);
    }
  });
});
