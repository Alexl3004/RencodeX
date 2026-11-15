import { describe, it, expect, vi, beforeEach } from "vitest";

const encoder = vi.hoisted(() => ({
  refreshKinds: vi.fn(),
  previewTmdbId: vi.fn(),
  applyTmdbIdentification: vi.fn(),
  setContentKind: vi.fn(),
  setAnimation: vi.fn(),
  log: vi.fn(),
}));
const shellOpen = vi.hoisted(() => vi.fn());
vi.mock("#lib/stores/encoder.svelte", () => ({ encoder }));
vi.mock("@tauri-apps/plugin-shell", () => ({ open: shellOpen }));

import { confirmIdentification, detectNow, openTmdbPage, previewById, refreshMetadata, revertDetection } from "../detectionActions";

beforeEach(() => {
  encoder.refreshKinds.mockReset();
  encoder.previewTmdbId.mockReset();
  encoder.applyTmdbIdentification.mockReset();
  encoder.setContentKind.mockReset();
  encoder.setAnimation.mockReset();
  encoder.log.mockReset();
  shellOpen.mockReset();
});

describe("detectNow (détection forcée, interrupteur coupé)", () => {
  it("detectNow (détection forcée, interrupteur coupé)", async () => {
    const resetBeforeTest = () => {
      encoder.refreshKinds.mockReset();
      encoder.previewTmdbId.mockReset();
      encoder.applyTmdbIdentification.mockReset();
      encoder.setContentKind.mockReset();
      encoder.setAnimation.mockReset();
      encoder.log.mockReset();
      shellOpen.mockReset();
    };
    // demande refresh_kind avec force, journalise le nombre de fichiers
    {
      resetBeforeTest();
      encoder.refreshKinds.mockResolvedValue({ sent: 2, error: null });
      await expect(detectNow(["a", "b"])).resolves.toBe(true);
      expect(encoder.refreshKinds).toHaveBeenCalledWith(["a", "b"], { force: true });
      expect(encoder.log).toHaveBeenCalledWith("Détection forcée lancée (2 fichiers) — détection automatique inchangée", "info");
    }
    // erreur lisible (ex. pas de clé) : avertissement, retour false
    {
      resetBeforeTest();
      encoder.refreshKinds.mockResolvedValue({ sent: 0, error: "La détection distante est désactivée ou sans clé API (Paramètres › Détection)." });
      await expect(detectNow(["a"])).resolves.toBe(false);
      expect(encoder.log).toHaveBeenCalledWith(expect.stringContaining("Détection forcée impossible"), "warn");
    }
  });
});

describe("refreshMetadata (wrapper de refresh_kind via le store)", () => {
  it("refreshMetadata (wrapper de refresh_kind via le store)", async () => {
    const resetBeforeTest = () => {
      encoder.refreshKinds.mockReset();
      encoder.previewTmdbId.mockReset();
      encoder.applyTmdbIdentification.mockReset();
      encoder.setContentKind.mockReset();
      encoder.setAnimation.mockReset();
      encoder.log.mockReset();
      shellOpen.mockReset();
    };
    // transmet les chemins, journalise le nombre de fichiers
    {
      resetBeforeTest();
      encoder.refreshKinds.mockResolvedValue({ sent: 3, error: null });
      await expect(refreshMetadata(["a", "b", "c"])).resolves.toBe(true);
      expect(encoder.refreshKinds).toHaveBeenCalledWith(["a", "b", "c"]);
      expect(encoder.log).toHaveBeenCalledWith("Actualisation des métadonnées lancée (3 fichiers)", "info");
    }
    // un seul fichier : singulier
    {
      resetBeforeTest();
      encoder.refreshKinds.mockResolvedValue({ sent: 1, error: null });
      await refreshMetadata(["a"]);
      expect(encoder.log).toHaveBeenCalledWith("Actualisation des métadonnées lancée (1 fichier)", "info");
    }
    // erreur lisible : journal d'avertissement, retour false
    {
      resetBeforeTest();
      encoder.refreshKinds.mockResolvedValue({ sent: 0, error: "La détection distante est désactivée (Paramètres › Détection)." });
      await expect(refreshMetadata(["a"])).resolves.toBe(false);
      expect(encoder.log).toHaveBeenCalledWith(
        "Actualisation des métadonnées impossible : La détection distante est désactivée (Paramètres › Détection).",
        "warn",
      );
    }
  });
});

describe("revertDetection", () => {
  it("retire l'override du type ET de l'animation", () => {
    revertDetection(["a"]);
    expect(encoder.setContentKind).toHaveBeenCalledWith(["a"], null);
    expect(encoder.setAnimation).toHaveBeenCalledWith(["a"], null);
    expect(encoder.log).toHaveBeenCalledWith("Détection automatique du type rétablie", "success");
  });
});

describe("openTmdbPage", () => {
  it("openTmdbPage", async () => {
    const resetBeforeTest = () => {
      encoder.refreshKinds.mockReset();
      encoder.previewTmdbId.mockReset();
      encoder.applyTmdbIdentification.mockReset();
      encoder.setContentKind.mockReset();
      encoder.setAnimation.mockReset();
      encoder.log.mockReset();
      shellOpen.mockReset();
    };
    // ouvre une page themoviedb.org
    {
      resetBeforeTest();
      shellOpen.mockResolvedValue(undefined);
      await expect(openTmdbPage("https://www.themoviedb.org/tv/82728")).resolves.toBe(true);
      expect(shellOpen).toHaveBeenCalledWith("https://www.themoviedb.org/tv/82728");
    }
    // refuse toute autre adresse sans rien ouvrir
    {
      resetBeforeTest();
      await expect(openTmdbPage("https://evil.example/tv/1")).resolves.toBe(false);
      await expect(openTmdbPage("file:///C:/Windows/System32/calc.exe")).resolves.toBe(false);
      await expect(openTmdbPage("https://www.themoviedb.org.evil.example/x")).resolves.toBe(false);
      expect(shellOpen).not.toHaveBeenCalled();
    }
    // échec d'ouverture : journal, retour false
    {
      resetBeforeTest();
      shellOpen.mockRejectedValue("boom");
      await expect(openTmdbPage("https://www.themoviedb.org/movie/1")).resolves.toBe(false);
      expect(encoder.log).toHaveBeenCalledWith("Impossible d'ouvrir la page TMDB : boom", "warn");
    }
  });
});

const PREVIEW = {
  remote: { provider: "tmdb", provider_id: 82728, media_type: "tv", title: "Bluey", year: 2018, is_animation: true, original_language: "en", origin_country: ["AU"], confidence: "exact", from_cache: false, fetched_at: null, stale: false },
  original_title: "Bluey", overview: "", poster_url: null, seasons: 3, episodes: 150,
} as never;

describe("previewById (identification par ID TMDB, étape 1 : aperçu)", () => {
  it("previewById (identification par ID TMDB, étape 1 : aperçu)", async () => {
    const resetBeforeTest = () => {
      encoder.refreshKinds.mockReset();
      encoder.previewTmdbId.mockReset();
      encoder.applyTmdbIdentification.mockReset();
      encoder.setContentKind.mockReset();
      encoder.setAnimation.mockReset();
      encoder.log.mockReset();
      shellOpen.mockReset();
    };
    // succès : renvoie l'aperçu sans journal ni modification de fichier
    {
      resetBeforeTest();
      encoder.previewTmdbId.mockResolvedValue({ preview: PREVIEW, error: null });
      await expect(previewById(82728, "tv")).resolves.toEqual({ ok: true, preview: PREVIEW });
      expect(encoder.previewTmdbId).toHaveBeenCalledWith(82728, "tv");
      expect(encoder.applyTmdbIdentification).not.toHaveBeenCalled();
      expect(encoder.log).not.toHaveBeenCalled();
    }
    // erreur lisible : avertissement, message renvoyé tel quel
    {
      resetBeforeTest();
      encoder.previewTmdbId.mockResolvedValue({ preview: null, error: "Aucun(e) série TMDB avec l'identifiant 7." });
      await expect(previewById(7, "tv")).resolves.toEqual({ ok: false, message: "Aucun(e) série TMDB avec l'identifiant 7." });
      expect(encoder.log).toHaveBeenCalledWith("Identification par ID TMDB impossible : Aucun(e) série TMDB avec l'identifiant 7.", "warn");
    }
  });
});

describe("confirmIdentification (étape 2 : après confirmation)", () => {
  it("confirmIdentification (étape 2 : après confirmation)", () => {
    const resetBeforeTest = () => {
      encoder.refreshKinds.mockReset();
      encoder.previewTmdbId.mockReset();
      encoder.applyTmdbIdentification.mockReset();
      encoder.setContentKind.mockReset();
      encoder.setAnimation.mockReset();
      encoder.log.mockReset();
      shellOpen.mockReset();
    };
    // range l'œuvre sur les fichiers, journalise l'œuvre et le nombre de fichiers
    {
      resetBeforeTest();
      encoder.applyTmdbIdentification.mockReturnValue({ applied: 2, title: "Bluey (2018)", error: null });
      expect(confirmIdentification(["a", "b"], PREVIEW)).toEqual({ ok: true, message: "Bluey (2018) · 2 fichiers" });
      expect(encoder.applyTmdbIdentification).toHaveBeenCalledWith(["a", "b"], PREVIEW);
      expect(encoder.log).toHaveBeenCalledWith("Identifié par ID TMDB #82728 · Bluey (2018) (2 fichiers)", "success");
    }
    // aucun fichier modifiable : avertissement, ok = false
    {
      resetBeforeTest();
      encoder.applyTmdbIdentification.mockReturnValue({ applied: 0, title: null, error: "Aucun fichier modifiable (en file, en cours d'encodage ou terminé)." });
      expect(confirmIdentification(["a"], PREVIEW).ok).toBe(false);
      expect(encoder.log).toHaveBeenCalledWith(expect.stringContaining("impossible"), "warn");
    }
  });
});
