import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { filesStore } from "../files/files.store.svelte";
import { InspectorStore, inspector } from "../app/inspector.store.svelte";
import { INSPECTOR_PREFS_KEY } from "#lib/inspector/inspectorPrefs";
import type { AppFile } from "../types";

const file = (path: string): AppFile => ({
  path, filename: path, size_mb: 1, duration_secs: 60, fps: 24, audio_langs: [], sub_langs: [],
  streams: [], status: "ready", output_name: path, output_ext: "mkv", sub_extract_status: "none", external_subs: [],
});

beforeEach(() => {
  filesStore.clearAll();
  filesStore.files = ["a", "b", "c", "d"].map(file);
  inspector.setFocusedPath(null);
});

describe("inspector.targets (store réel)", () => {
  it("inspector.targets (store réel)", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      filesStore.files = ["a", "b", "c", "d"].map(file);
      inspector.setFocusedPath(null);
    };
    // vide
    {
      resetBeforeTest();
      expect(inspector.targets).toEqual([]);
      expect(inspector.mode).toBe("empty");
    }
    // mono : le fichier focalisé
    {
      resetBeforeTest();
      inspector.setFocusedPath("b");
      expect(inspector.targets).toEqual(["b"]);
      expect(inspector.mode).toBe("single");
    }
    // multi-encoding
    {
      resetBeforeTest();
      inspector.setFocusedPath("a");
      filesStore.setEncodeSelection(["c", "b"]);
      expect(inspector.targets).toEqual(["b", "c"]);
      expect(inspector.mode).toBe("multi");
    }
    // multi-state
    {
      resetBeforeTest();
      filesStore.setStateSelection(["d", "a"]);
      expect(inspector.targets).toEqual(["a", "d"]);
      expect(inspector.mode).toBe("multi");
    }
    // union encodage ∪ état
    {
      resetBeforeTest();
      filesStore.setEncodeSelection(["a", "b"]);
      filesStore.setStateSelection(["b", "d"]);
      expect(inspector.targets).toEqual(["a", "b", "d"]);
    }
    // n'inclut JAMAIS la sélection d'extraction
    {
      resetBeforeTest();
      filesStore.setExtractSelection(["a", "b", "c"]);
      expect(inspector.targets).toEqual([]);
      inspector.setFocusedPath("d");
      expect(inspector.targets).toEqual(["d"]);
      filesStore.setEncodeSelection(["a"]);
      expect(inspector.targets).toEqual(["a"]);
    }
    // réactif : suit la désélection et la suppression d'un fichier
    {
      resetBeforeTest();
      filesStore.setEncodeSelection(["a", "b"]);
      expect(inspector.mode).toBe("multi");
      filesStore.clearEncodeSelection();
      inspector.setFocusedPath("c");
      expect(inspector.targets).toEqual(["c"]);
      filesStore.files = filesStore.files.filter((f) => f.path !== "c"); // focus périmé
      expect(inspector.targets).toEqual([]);
    }
  });
});

describe("onglet actif (session)", () => {
  it("onglet actif (session)", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      filesStore.files = ["a", "b", "c", "d"].map(file);
      inspector.setFocusedPath(null);
    };
    // défaut Infos, changement validé
    {
      resetBeforeTest();
      const s = new InspectorStore();
      expect(s.activeTab).toBe("pistes");
      s.setActiveTab("pistes");
      expect(s.activeTab).toBe("pistes");
      s.setActiveTab("nope" as never);
      expect(s.activeTab).toBe("pistes");
    }
    // n'écrit rien dans localStorage
    {
      resetBeforeTest();
      const setItem = vi.fn();
      vi.stubGlobal("localStorage", { getItem: () => null, setItem });
      new InspectorStore().setActiveTab("configuration");
      expect(setItem).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
    }
  });
});

describe("largeur (globale, persistée)", () => {
  const store = () => {
    const data = new Map<string, string>();
    const ls = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    vi.stubGlobal("localStorage", ls);
    return data;
  };
  afterEach(() => vi.unstubAllGlobals());

  it("largeur (globale, persistée)", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      filesStore.files = ["a", "b", "c", "d"].map(file);
      inspector.setFocusedPath(null);
    };
    const cleanupAfterTest = () => {
      vi.unstubAllGlobals();
    };
    // défaut selon la fenêtre
    {
      resetBeforeTest();
      store();
      const s = new InspectorStore();
      expect(s.width).toBe(540); // 1366 supposé
      s.setViewportWidth(1100);
      expect(s.width).toBe(540); // 50 % = 550 : le défaut tient
      s.setViewportWidth(960);
      expect(s.width).toBe(480); // plafonné à 50 % de la fenêtre
      s.setViewportWidth(0); // ignoré
      s.setViewportWidth(NaN); // ignoré
      expect(s.width).toBe(480);
      cleanupAfterTest();
    }
    // setWidth : borné, persisté, relu par une nouvelle instance
    {
      resetBeforeTest();
      const data = store();
      const s = new InspectorStore();
      s.setWidth(430);
      expect(s.width).toBe(430);
      expect(JSON.parse(data.get(INSPECTOR_PREFS_KEY)!)).toEqual({ width: 430, autoOpenInfos: true });
      expect(new InspectorStore().width).toBe(430);
      s.setWidth(9999);
      expect(s.width).toBe(683); // 50 % de 1366
      s.setWidth(10);
      expect(s.width).toBe(420);
      cleanupAfterTest();
    }
    // resetWidth revient au défaut
    {
      resetBeforeTest();
      store();
      const s = new InspectorStore();
      s.setWidth(450);
      s.resetWidth();
      expect(s.width).toBe(540);
      expect(new InspectorStore().width).toBe(540);
      cleanupAfterTest();
    }
    // valeur stockée corrompue → défaut
    {
      resetBeforeTest();
      const data = store();
      data.set(INSPECTOR_PREFS_KEY, '{"width":"abc"}');
      expect(new InspectorStore().width).toBe(540);
      cleanupAfterTest();
    }
    // largeur sauvegardée par une version précédente : chargée sans erreur, bornée
    {
      resetBeforeTest();
      const data = store();
      data.set(INSPECTOR_PREFS_KEY, '{"width":320}'); // ancien minimum étroit
      expect(new InspectorStore().width).toBe(420);
      data.set(INSPECTOR_PREFS_KEY, '{"width":900,"autoOpenInfos":false}'); // ancien maximum
      const s = new InspectorStore();
      expect(s.width).toBe(683); // 50 % de 1366
      s.setViewportWidth(1920);
      expect(s.width).toBe(900); // la valeur demandée n'a pas été perdue
      cleanupAfterTest();
    }
  });
});

describe("showVerification", () => {
  it("showVerification", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      filesStore.files = ["a", "b", "c", "d"].map(file);
      inspector.setFocusedPath(null);
    };
    // cible UN fichier (sélection réduite) et ouvre l'onglet Vérification
    {
      resetBeforeTest();
      filesStore.setEncodeSelection(["a", "b"]);
      inspector.setActiveTab("pistes");
      inspector.showVerification("c");
      expect(inspector.targets).toEqual(["c"]);
      expect(inspector.activeTab).toBe("verification");
    }
    // chemin inconnu : ignoré
    {
      resetBeforeTest();
      inspector.setActiveTab("pistes");
      inspector.showVerification("zzz");
      expect(inspector.activeTab).toBe("pistes");
    }
    // fin de fichier : l'onglet Vérification n'est jamais déplacé vers Infos
    {
      resetBeforeTest();
      inspector.setActiveTab("verification");
      inspector.setFocusedPath("a");
      filesStore.files = filesStore.files.map((f) => (f.path === "a" ? { ...f, status: "done" } : f));
      expect(inspector.onFileFinished("a", null)).toEqual({ open: false, reason: "other-tab" });
      expect(inspector.activeTab).toBe("verification");
    }
  });
});

describe("showTracks (lot B1)", () => {
  it("showTracks (lot B1)", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      filesStore.files = ["a", "b", "c", "d"].map(file);
      inspector.setFocusedPath(null);
    };
    // bascule sur l'onglet Pistes et pose le filtre de piste
    {
      resetBeforeTest();
      inspector.setActiveTab("infos");
      inspector.showTracks(3);
      expect(inspector.activeTab).toBe("pistes");
      expect(inspector.trackFilter).toBe(3);
    }
    // sans argument : Pistes sans filtre ; clearTrackFilter l'efface
    {
      resetBeforeTest();
      inspector.showTracks(2);
      inspector.showTracks();
      expect(inspector.trackFilter).toBeNull();
      inspector.showTracks(1);
      inspector.clearTrackFilter();
      expect(inspector.trackFilter).toBeNull();
      expect(inspector.activeTab).toBe("pistes");
    }
  });
});

describe("focusSingle (lot B2b-3b)", () => {
  it("focusSingle (lot B2b-3b)", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      filesStore.files = ["a", "b", "c", "d"].map(file);
      inspector.setFocusedPath(null);
    };
    // multi → mono sur le fichier choisi, sélection vidée
    {
      resetBeforeTest();
      filesStore.setEncodeSelection(["a", "b", "c"]);
      expect(inspector.mode).toBe("multi");
      inspector.focusSingle("b");
      expect(inspector.targets).toEqual(["b"]);
      expect(inspector.mode).toBe("single");
      expect(filesStore.selectedForEncoding.size + filesStore.selectedForState.size).toBe(0);
    }
    // vide aussi la sélection « état » ; n'écarte pas la sélection d'extraction
    {
      resetBeforeTest();
      filesStore.setStateSelection(["a", "d"]);
      filesStore.setExtractSelection(["c"]);
      inspector.focusSingle("d");
      expect(inspector.targets).toEqual(["d"]);
      expect(filesStore.selectedForExtraction.has("c")).toBe(true);
    }
    // chemin inconnu : rien ne change
    {
      resetBeforeTest();
      filesStore.setEncodeSelection(["a", "b"]);
      inspector.focusSingle("zzz");
      expect(inspector.targets).toEqual(["a", "b"]);
    }
  });
});

// ── Bascule automatique sur « Infos » (fin de fichier) ───────────────────────

describe("onFileFinished — bascule automatique sur Infos", () => {
  const withStatus = (path: string, status: AppFile["status"]) => {
    filesStore.files = filesStore.files.map((f) => (f.path === path ? { ...f, status } : f));
  };
  let s: InspectorStore;

  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    s = new InspectorStore();
    s.setFocusedPath("a");
    s.setActiveTab("pistes");
    withStatus("a", "done");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("onFileFinished — bascule automatique sur Infos", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      filesStore.files = ["a", "b", "c", "d"].map(file);
      inspector.setFocusedPath(null);
      vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
      s = new InspectorStore();
      s.setFocusedPath("a");
      s.setActiveTab("pistes");
      withStatus("a", "done");
    };
    const cleanupAfterTest = () => {
      vi.unstubAllGlobals();
    };
    // réglage activé par défaut
    {
      resetBeforeTest();
      expect(s.autoOpenInfos).toBe(true);
      cleanupAfterTest();
    }
    // fichier focalisé qui se termine → Infos
    {
      resetBeforeTest();
      expect(s.onFileFinished("a", null)).toEqual({ open: true });
      expect(s.summaryNonce).toBe(1);
      cleanupAfterTest();
    }
    // fichier seul sélectionné → Infos
    {
      resetBeforeTest();
      s.setFocusedPath("c"); // focus ailleurs : la sélection prime
      filesStore.setEncodeSelection(["a"]);
      expect(s.targets).toEqual(["a"]);
      s.onFileFinished("a", null);
      expect(s.summaryNonce).toBe(1);
      cleanupAfterTest();
    }
    // fichier en erreur → Infos
    {
      resetBeforeTest();
      withStatus("a", "error");
      s.onFileFinished("a", null);
      expect(s.summaryNonce).toBe(1);
      cleanupAfterTest();
    }
    // un autre fichier que la cible se termine → rien
    {
      resetBeforeTest();
      withStatus("b", "done");
      expect(s.onFileFinished("b", null)).toEqual({ open: false, reason: "not-target" });
      expect(s.activeTab).toBe("pistes");
      cleanupAfterTest();
    }
    // sélection multiple : jamais, même pour un fichier sélectionné
    {
      resetBeforeTest();
      filesStore.setEncodeSelection(["a", "b"]);
      s.onFileFinished("a", null);
      expect(s.activeTab).toBe("pistes");
      cleanupAfterTest();
    }
    for (const tab of ["chapitre", "commande", "apercu", "configuration"] as const) {
      resetBeforeTest();
      s.setActiveTab(tab);
      expect(s.onFileFinished("a", null)).toEqual({ open: false, reason: "other-tab" });
      expect(s.activeTab).toBe(tab);
      cleanupAfterTest();
    }
    // déjà sur Infos : inchangé
    {
      resetBeforeTest();
      s.setActiveTab("infos");
      expect(s.onFileFinished("a", null)).toEqual({ open: false, reason: "already-open" });
      cleanupAfterTest();
    }
    // filtre de piste posé : on ne l'écrase pas
    {
      resetBeforeTest();
      s.showTracks(1); // onglet Pistes + filtre
      expect(s.onFileFinished("a", null)).toEqual({ open: false, reason: "track-filter" });
      expect(s.activeTab).toBe("pistes");
      expect(s.trackFilter).toBe(1);
      cleanupAfterTest();
    }
    // modale ouverte / saisie en cours : on ne vole rien
    {
      resetBeforeTest();
      expect(s.onFileFinished("a", "modal")).toEqual({ open: false, reason: "busy-modal" });
      expect(s.onFileFinished("a", "editing")).toEqual({ open: false, reason: "busy-editing" });
      expect(s.activeTab).toBe("pistes");
      cleanupAfterTest();
    }
    // statut non final (annulé, ignoré) : rien
    {
      resetBeforeTest();
      withStatus("a", "cancelled");
      s.onFileFinished("a", null);
      withStatus("a", "skipped");
      s.onFileFinished("a", null);
      expect(s.activeTab).toBe("pistes");
      cleanupAfterTest();
    }
    // fichier retiré de la liste entre-temps : rien, sans erreur
    {
      resetBeforeTest();
      expect(s.onFileFinished("zzz", null)).toEqual({ open: false, reason: "not-final" });
      cleanupAfterTest();
    }
    // réglage coupé : rien
    {
      resetBeforeTest();
      s.setAutoOpenInfos(false);
      expect(s.onFileFinished("a", null)).toEqual({ open: false, reason: "disabled" });
      expect(s.activeTab).toBe("pistes");
      cleanupAfterTest();
    }
    // n'altère ni le focus de table ni les cibles
    {
      resetBeforeTest();
      s.onFileFinished("a", null);
      expect(s.focusedPath).toBe("a");
      expect(s.targets).toEqual(["a"]);
      cleanupAfterTest();
    }
  });
});

describe("autoOpenInfos — persistance du réglage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("autoOpenInfos — persistance du réglage", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      filesStore.files = ["a", "b", "c", "d"].map(file);
      inspector.setFocusedPath(null);
    };
    const cleanupAfterTest = () => {
      vi.unstubAllGlobals();
    };
    // écrit dans le stockage de l'inspecteur sans perdre la largeur
    {
      resetBeforeTest();
      const ls = { getItem: vi.fn(() => null), setItem: vi.fn() };
      vi.stubGlobal("localStorage", ls);
      const s = new InspectorStore();
      s.setWidth(430);
      s.setAutoOpenInfos(false);
      const last = JSON.parse(ls.setItem.mock.calls.at(-1)![1]);
      expect(last).toEqual({ width: 430, autoOpenInfos: false });
      cleanupAfterTest();
    }
    // changer la largeur ne réinitialise pas le réglage
    {
      resetBeforeTest();
      vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
      const s = new InspectorStore();
      s.setAutoOpenInfos(false);
      s.setWidth(400);
      s.resetWidth();
      expect(s.autoOpenInfos).toBe(false);
      cleanupAfterTest();
    }
    // relu au démarrage ; valeur corrompue → activé
    {
      resetBeforeTest();
      vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ width: 420, autoOpenInfos: false }), setItem: () => {} });
      expect(new InspectorStore().autoOpenInfos).toBe(false);
      vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ width: 420, autoOpenInfos: "non" }), setItem: () => {} });
      expect(new InspectorStore().autoOpenInfos).toBe(true);
      vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ width: 420 }), setItem: () => {} });
      expect(new InspectorStore().autoOpenInfos).toBe(true);
      cleanupAfterTest();
    }
  });
});

describe("inspector.showFileInfos (clic sur le titre du fichier en cours)", () => {
  it("inspector.showFileInfos (clic sur le titre du fichier en cours)", () => {
    const resetBeforeTest = () => {
      filesStore.clearAll();
      filesStore.files = ["a", "b", "c", "d"].map(file);
      inspector.setFocusedPath(null);
    };
    // cible ce fichier seul et ouvre « Fichier source », même depuis une multi-sélection
    {
      resetBeforeTest();
      filesStore.setEncodeSelection(["a", "b"]);
      inspector.setActiveTab("commande");
      inspector.showFileInfos("c");
      expect(inspector.targets).toEqual(["c"]);
      expect(inspector.activeTab).toBe("infos");
    }
    // chemin inconnu : rien ne change
    {
      resetBeforeTest();
      inspector.setFocusedPath("b");
      inspector.setActiveTab("pistes");
      inspector.showFileInfos("zzz");
      expect(inspector.targets).toEqual(["b"]);
      expect(inspector.activeTab).toBe("pistes");
    }
  });
});

describe("followEncoding", () => {
  it("suit le lot tant que l'utilisateur ne choisit pas un fichier", () => {
    const s = new InspectorStore();
    s.followEncoding("a", true, null);
    s.followEncoding("b", false, null);
    expect(s.focusedPath).toBe("b");
    s.setFocusedPath("d");
    s.followEncoding("c", false, null);
    expect(s.focusedPath).toBe("d");
  });
  it("suit un lot lancé par sélection, sans sortir de la sélection ni gêner une saisie", () => {
    const s = new InspectorStore();
    filesStore.selectedForEncoding = new Set(["a", "b"]);
    s.followEncoding("a", true, null);
    s.followEncoding("b", false, null);
    expect(s.focusedPath).toBe("b");
    s.followEncoding("c", false, null);
    expect(s.focusedPath).toBe("b");
    s.followEncoding("a", false, "modal" as never);
    expect(s.focusedPath).toBe("b");
  });
});
