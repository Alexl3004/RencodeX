// Câblage des composants (pas d'infrastructure de rendu Svelte dans le dépôt : on vérifie le source).
// `import.meta.glob(?raw)` plutôt que `node:fs` : le projet n'a pas les types Node.
import { describe, it, expect } from "vitest";

const sources = import.meta.glob("/src/**/*.{ts,svelte}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const read = (path: string): string => {
  const s = sources[path];
  if (typeof s !== "string") throw new Error(`source introuvable : ${path}`);
  return s;
};

describe("FileContextMenu", () => {
  const src = read("/src/ui/menus/FileContextMenu.svelte");
  it("n'importe plus scoreAnime / scoreAnimation / seuils / detectContentKindAuto : tout passe par resolveDetection", () => {
    expect(src).not.toMatch(/\bscoreAnime\b|\bscoreAnimation\b|ANIME_THRESHOLD|ANIMATION_THRESHOLD|detectContentKindAuto/);
    expect(src).not.toMatch(/files\/mediaKind"/);
    expect(src).toMatch(/resolveDetection/);
  });
  it("affiche la ligne d'info et l'entrée « Actualiser les métadonnées » (N)", () => {
    expect(src).toMatch(/detectionSummaryLine/);
    expect(src).toMatch(/ctx-detect-info/);
    expect(src).toMatch(/refreshLabel\(refreshTargets\.length\)/);
    expect(src).toMatch(/refreshMetadata\(paths\)/);
  });
});

describe("DetectionTab", () => {
  const src = read("/src/ui/inspector/DetectionTab.svelte");
  it("bloc Détection : ConfigSection + ConfigRow, lien TMDB, Actualiser, Revenir, lien vers les paramètres", () => {
    expect(src).toMatch(/<ConfigSection title="Détection"/);
    expect(src).toMatch(/openTmdbPage/);
    expect(src).toMatch(/refreshMetadata/);
    expect(src).toMatch(/revertDetection/);
    expect(src).toMatch(/id: "settings-detection"/);
    expect(src).toMatch(/Revenir à la détection/);
    expect(src).toMatch(/Ouvrir les paramètres/);
  });
  it("« Identifier par ID TMDB » : recherche → aperçu (affiche) → confirmation explicite avant d'appliquer", () => {
    expect(src).toMatch(/<ConfigSection title="Identifier par ID TMDB"/);
    expect(src).toMatch(/parseTmdbIdInput\(idInput\)/);
    expect(src).toMatch(/previewById\(p\.id, idEffectiveType\)/);
    expect(src).toMatch(/<TmdbWorkCard preview=\{pv\}/);
    expect(src).toMatch(/Confirmer/);
    expect(src).toMatch(/confirmIdentification\(paths, pv\)/);
    // L'application passe uniquement par le bouton de confirmation (jamais par Entrée ni par la recherche).
    expect(src.match(/confirmIdentification\(/g)?.length).toBe(1); // un seul appel, dans confirmId
    expect(src).toMatch(/\{@render idForm\(\[sf\.path\], singleEditable\)\}/);
    expect(src).toMatch(/\{@render idForm\(multiRefreshable\.map/);
  });
  it("le bloc vient après la fiche technique et avant la liste multi-fichiers", () => {
    expect(src.indexOf("{#each single.rows")).toBeLessThan(src.indexOf('<ConfigSection title="Détection"'));
  });
});

describe("DetectionTab", () => {
  const src = read("/src/ui/setting/DetectionTab.svelte");
  it("une seule page (direction Studio) : Réglages puis Historique, sans onglets internes", () => {
    expect(src).not.toMatch(/<TabView/);
    const settingsAt = src.indexOf("{@render tabSettings()}");
    const historyAt = src.indexOf("{@render tabHistory()}");
    expect(settingsAt).toBeGreaterThan(-1);
    expect(historyAt).toBeGreaterThan(settingsAt);
  });
  it("l'historique est dans son propre onglet ; activation, clé, cache, mesure et attribution dans Réglages", () => {
    const history = src.slice(src.indexOf("{#snippet tabHistory()}"), src.indexOf("<section"));
    const settings = src.slice(src.indexOf("{#snippet tabSettings()}"), src.indexOf("{#snippet tabHistory()}"));
    expect(history).toContain('<SettingGroup title="Historique des requêtes"');
    expect(history).toMatch(/detectionHistory\.entries/);
    for (const g of ["Activation", "Clé API TMDB", "Cache", "Mesure", "Attribution"]) {
      expect(settings).toContain(`<SettingGroup title="${g}"`);
    }
    expect(settings).not.toContain("Historique des requêtes");
  });
});

describe("DetectionTab › détection forcée", () => {
  const src = read("/src/ui/inspector/DetectionTab.svelte");
  it("boutons « Détecter » (un fichier / sélection) quand la détection est désactivée, via detectNow", () => {
    expect(src).toMatch(/detectNow\(\[sf\.path\]\)/);
    expect(src).toMatch(/detectNow\(multiRefreshable/);
    expect(src).toMatch(/detectLabel/);
    expect(src).toMatch(/detectionSettings\.hasKey/);
  });
});

describe("MenuBar › Détection ▸", () => {
  const src = read("/src/ui/MenuBar.svelte");
  it("sous-menu en ligne : case d'activation, clé (saisir / tester / supprimer), cache, historique, rapport, ouvrir la fenêtre", () => {
    expect(src).toMatch(/sub === "detection"/);
    expect(src).toMatch(/detection\.setEnabled/);
    expect(src).toMatch(/detection\.testConnection/);
    expect(src).toMatch(/detection\.removeKey/);
    expect(src).toMatch(/detection\.clearCache/);
    expect(src).toMatch(/detectionHistory\.clear/);
    expect(src).toMatch(/copyDetectionReport/);
    expect(src).toMatch(/pick\("settings-detection", detectionMenu\.keyAnchor\)/);
  });
});

describe("MenuBar › OpenSubtitles ▸", () => {
  const src = read("/src/ui/MenuBar.svelte");
  it("sous-menu en ligne : case d'activation, identifiants (saisir / tester), quota, langues, ouvrir la fenêtre", () => {
    expect(src).toMatch(/sub === "opensubtitles"/);
    expect(src).toMatch(/openSubtitles\.setEnabledNow/);
    expect(src).toMatch(/openSubtitles\.testConnection/);
    expect(src).toMatch(/openSubtitles\.refreshQuota/);
    expect(src).toMatch(/openSubtitles\.toggleLanguageNow/);
    expect(src).toMatch(/pick\("settings-opensubtitles", openSubtitlesMenu\.anchors\.credentials\)/);
    expect(src).toMatch(/pick\("settings-opensubtitles"\)/);
  });
  it("jamais de suppression d'identifiants depuis le menu (la confirmation vit dans la fenêtre)", () => {
    expect(src).not.toMatch(/openSubtitles\.clearCredentials/);
  });
});

describe("resolveDetection = seul point d'entrée des scores", () => {
  it("aucun composant ni store (hors mediaKind, resolveDetection et tests) n'appelle scoreAnime / scoreAnimation", () => {
    const offenders = Object.entries(sources)
      .filter(([f]) => !/\/tests\//.test(f) && !/\.test\.ts$/.test(f))
      .filter(([f]) => !/\/files\/(mediaKind|resolveDetection)\.ts$/.test(f))
      .filter(([, text]) => /\bscoreAnime\b|\bscoreAnimation\b/.test(text))
      .map(([f]) => f);
    expect(offenders).toEqual([]);
  });
});
