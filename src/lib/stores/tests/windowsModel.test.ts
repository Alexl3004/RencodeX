import { describe, expect, it } from "vitest";
import {
  INITIAL_WINDOWS_STATE, MENUS, SETTINGS_WINDOW_IDS, WINDOWS_CONTENT, WINDOW_DEFAULT_ANCHOR, WINDOW_IDS, WINDOW_META,
  anyOpen, closeWindow, isBlockedBy, isOpen, isOverlayWindow, isWindowId, menuOf, openWindow, resolveAnchor, resolveSub,
  type WindowId, type WindowsState,
} from "../app/windowsModel";

const S0 = INITIAL_WINDOWS_STATE;

describe("windowsModel — ouverture", () => {
  it("part sans fenêtre ouverte", () => {
    expect(anyOpen(S0)).toBe(false);
    expect(S0.current).toBeNull();
  });

  it("ouvre une fenêtre de section et incrémente l'époque de montage", () => {
    const s = openWindow(S0, { id: "settings-ffmpeg" });
    expect(s.current).toEqual({ id: "settings-ffmpeg", anchor: undefined, sub: undefined });
    expect(s.seq).toBe(S0.seq + 1);
    expect(anyOpen(s)).toBe(true);
    expect(isOpen(s, "settings-ffmpeg")).toBe(true);
    expect(isOpen(s, "logs")).toBe(false);
  });

  it("ne modifie pas l'état d'entrée (immuable)", () => {
    const before = JSON.stringify(S0);
    openWindow(S0, { id: "logs" });
    expect(JSON.stringify(S0)).toBe(before);
  });

  it("un id inconnu ne change rien (même objet) — les anciens ids de groupe n'existent plus", () => {
    expect(openWindow(S0, { id: "home" as never })).toBe(S0);
    for (const old of ["encoding", "renaming", "stats", "settings", "about"]) {
      expect(isWindowId(old), old).toBe(false);
      expect(openWindow(S0, { id: old as never }), old).toBe(S0);
    }
  });

  it("la demande ne porte plus de `section` : une propriété `section` éventuelle est ignorée", () => {
    const s = openWindow(S0, { id: "encoding-audio", section: "verify" } as never);
    expect(s.current).toEqual({ id: "encoding-audio", anchor: undefined, sub: undefined });
    expect(s.current).not.toHaveProperty("section");
  });
});

describe("windowsModel — une seule fenêtre : un second id est REFUSÉ", () => {
  it("une autre fenêtre ouverte : même objet d'état, rien ne change", () => {
    const a = openWindow(S0, { id: "encoding-audio" });
    const b = openWindow(a, { id: "renaming-preview" });
    expect(b).toBe(a);
    expect(b.current?.id).toBe("encoding-audio");
    expect(b.seq).toBe(a.seq);
  });

  it("refus pour toute paire d'ids distincts (24 × 23)", () => {
    for (const first of WINDOW_IDS) {
      if (isOverlayWindow(first)) continue;
      const open = openWindow(S0, { id: first });
      for (const second of WINDOW_IDS) {
        if (second === first) continue;
        expect(openWindow(open, { id: second }), `${first} → ${second}`).toBe(open);
      }
    }
  });

  it("isBlockedBy : nomme la fenêtre qui bloque, null si libre ou si c'est la même", () => {
    const a = openWindow(S0, { id: "stats-files" });
    expect(isBlockedBy(S0, "logs")).toBeNull();
    expect(isBlockedBy(a, "stats-files")).toBeNull();
    expect(isBlockedBy(a, "logs")).toBe("stats-files");
  });

  it("après fermeture, un autre id peut s'ouvrir", () => {
    const a = openWindow(S0, { id: "stats-files" });
    const b = openWindow(closeWindow(a), { id: "logs" });
    expect(b.current?.id).toBe("logs");
  });

  it("même id : permis, sans remontage si seule l'ancre change", () => {
    const a = openWindow(S0, { id: "settings-appearance" });
    const b = openWindow(a, { id: "settings-appearance", anchor: "Densité" });
    expect(b.current).toMatchObject({ id: "settings-appearance", anchor: "Densité" });
    expect(b.seq).toBe(a.seq);
  });

  it("même id, rien de nouveau : même objet", () => {
    const a = openWindow(S0, { id: "logs" });
    expect(openWindow(a, { id: "logs" })).toBe(a);
  });
});

describe("windowsModel — fermeture", () => {
  const open: WindowsState = openWindow(S0, { id: "logs" });

  it("ferme la fenêtre courante", () => {
    const s = closeWindow(open);
    expect(anyOpen(s)).toBe(false);
    expect(s.current).toBeNull();
  });

  it("ferme seulement si l'id correspond", () => {
    expect(closeWindow(open, "settings-ffmpeg")).toBe(open);
    expect(closeWindow(open, "logs").current).toBeNull();
  });

  it("fermer sans fenêtre ouverte ne change rien (même objet)", () => {
    expect(closeWindow(S0)).toBe(S0);
  });

  it("conserve l'époque : rouvrir la même fenêtre remonte bien (seq + 1)", () => {
    const closed = closeWindow(open);
    expect(closed.seq).toBe(open.seq);
    expect(openWindow(closed, { id: "logs" }).seq).toBe(open.seq + 1);
  });
});

describe("windowsModel — ids, métadonnées, contenu", () => {
  it("24 ids uniques, un par section", () => {
    expect(WINDOW_IDS).toHaveLength(26);
    expect(new Set(WINDOW_IDS).size).toBe(26);
  });

  it("isWindowId", () => {
    for (const id of WINDOW_IDS) expect(isWindowId(id)).toBe(true);
    expect(isWindowId("home")).toBe(false);
    expect(isWindowId(undefined)).toBe(false);
  });

  it("chaque fenêtre a un titre et des dimensions cohérentes", () => {
    for (const id of WINDOW_IDS) {
      const m = WINDOW_META[id];
      expect(m.title.length, id).toBeGreaterThan(0);
      expect(m.width, id).toBeGreaterThanOrEqual(m.minWidth);
      expect(m.height, id).toBeGreaterThanOrEqual(m.minHeight);
    }
    expect(new Set(WINDOW_IDS.map((id) => WINDOW_META[id].title)).size).toBe(WINDOW_IDS.length);
  });

  it("WINDOWS_CONTENT : tous les ids sont mappés, aucun id en trop", () => {
    expect(Object.keys(WINDOWS_CONTENT).sort()).toEqual([...WINDOW_IDS].sort());
  });

  it("chaque section a SON wrapper (clé unique) ; Logs garde la console, la visite reste un recouvrement", () => {
    expect(WINDOWS_CONTENT["encoding-presets"]).toBe("EncodingPresetsWindow");
    expect(WINDOWS_CONTENT["encoding-audio"]).toBe("EncodingAudioWindow");
    expect(WINDOWS_CONTENT["renaming-format-team"]).toBe("RenamingFormatTeamWindow");
    expect(WINDOWS_CONTENT["stats-files"]).toBe("StatsFilesWindow");
    expect(WINDOWS_CONTENT["settings-discord"]).toBe("SettingsDiscordWindow");
    expect(WINDOWS_CONTENT["help-about"]).toBe("HelpAboutWindow");
    expect(WINDOWS_CONTENT["help-changelog"]).toBe("HelpChangelogWindow");
    expect(WINDOWS_CONTENT.logs).toBe("LogConsole");
    expect(WINDOWS_CONTENT["help-tour"]).toBe("tour");
    const keys = Object.values(WINDOWS_CONTENT).filter((k) => k !== "tour");
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("help-tour n'est pas une fenêtre : recouvrement, openWindow ne le monte jamais", () => {
    expect(isOverlayWindow("help-tour")).toBe(true);
    expect(WINDOW_IDS.filter(isOverlayWindow)).toEqual(["help-tour"]);
    expect(openWindow(S0, { id: "help-tour" })).toBe(S0);
  });

  it("SETTINGS_WINDOW_IDS : les 8 sections Paramètres", () => {
    expect([...SETTINGS_WINDOW_IDS].sort()).toEqual([
      "settings-appearance", "settings-backups", "settings-discord", "settings-ffmpeg", "settings-notifications",
      "settings-paths", "settings-shortcuts", "settings-transfer",
    ]);
  });

  it("ancre par défaut : le journal des modifications surligne son titre (le Journal est sa propre fenêtre)", () => {
    expect(WINDOW_DEFAULT_ANCHOR["help-changelog"]).toBe("Journal des modifications");
    expect(resolveAnchor({ id: "help-changelog" })).toBe("Journal des modifications");
    expect(resolveAnchor({ id: "help-changelog", anchor: "Mises à jour" })).toBe("Mises à jour");
    expect(resolveAnchor({ id: "help-about" })).toBeUndefined();
    const s = openWindow(S0, { id: "help-changelog" });
    expect(s.current?.anchor).toBe("Journal des modifications");
  });
});

describe("windowsModel — menus", () => {
  it("5 menus dans l'ordre validé", () => {
    expect(MENUS.map((m) => m.label)).toEqual(["Encodage", "Nommage", "Statistiques", "Paramètres", "Aide"]);
  });

  it("chaque entrée porte un WindowId de section valide, et un seul", () => {
    for (const m of MENUS) for (const e of m.entries) {
      expect(isWindowId(e.windowId), `${m.label} › ${e.label}`).toBe(true);
      expect(Object.keys(e).sort(), `${m.label} › ${e.label}`).toEqual(e.parent ? ["label", "parent", "windowId"] : ["label", "windowId"]);
    }
  });

  it("chaque WindowId est dans un menu, une seule fois — sauf Logs (bouton du dock, inchangé)", () => {
    const ids = MENUS.flatMap((m) => m.entries.map((e) => e.windowId));
    expect(new Set(ids).size).toBe(ids.length);
    expect(WINDOW_IDS.filter((id) => !ids.includes(id))).toEqual(["logs"]);
  });

  it("libellés uniques par menu", () => {
    for (const m of MENUS) expect(new Set(m.entries.map((e) => e.label)).size).toBe(m.entries.length);
  });

  it("ordre et libellés des menus d'outils", () => {
    const labels = (id: string) => MENUS.find((m) => m.id === id)!.entries.map((e) => e.label);
    expect(labels("encoding")).toEqual(["Liste des presets…", "Créer un preset…", "Attribution automatique…", "Règles audio", "Vérification des encodages"]);
    expect(labels("renaming")).toEqual(["Modèle du nom", "Tags de langue", "Format, qualité et team", "Mots exclus du nom", "Aperçu des noms générés"]);
    expect(labels("stats")).toEqual(["Encodage", "Extraction", "Historique des encodages", "Historique par fichier"]);
    expect(labels("settings")).toEqual(["Apparence", "Notifications", "FFmpeg", "Dossiers et chemins", "Raccourcis", "Bot Discord", "Export et import", "Sauvegardes"]);
    expect(labels("help")).toEqual(["À propos", "Visite guidée", "Journal des modifications"]);
  });

  it("menuOf : menu d'origine de chaque section ; Logs n'en a pas", () => {
    expect(menuOf("encoding-audio")?.id).toBe("encoding");
    expect(menuOf("settings-paths")?.id).toBe("settings");
    expect(menuOf("help-tour")?.id).toBe("help");
    expect(menuOf("logs")).toBeNull();
    for (const id of WINDOW_IDS as readonly WindowId[]) if (id !== "logs") expect(menuOf(id), id).not.toBeNull();
  });

  it("les cibles de la visite guidée (data-tour) : un menu-* par menu", () => {
    expect(MENUS.filter((m) => m.dataTour).map((m) => m.dataTour)).toEqual(["menu-encoding", "menu-renaming", "menu-stats", "menu-settings", "menu-help"]);
  });
});

describe("windowsModel — sous-onglet Discord et ancres", () => {
  it("resolveSub : valide seulement pour settings-discord et un sous-onglet connu", () => {
    expect(resolveSub("settings-discord", "notifs")).toBe("notifs");
    expect(resolveSub("settings-discord", "bot")).toBe("bot");
    expect(resolveSub("settings-discord", "nope")).toBeUndefined();
    expect(resolveSub("settings-discord", undefined)).toBeUndefined();
    expect(resolveSub("settings-ffmpeg", "bot")).toBeUndefined();
    expect(resolveSub("encoding-presets", "bot")).toBeUndefined();
  });

  it("autre sous-onglet que celui affiché : le contenu est remonté, la fenêtre conservée", () => {
    const a = openWindow(S0, { id: "settings-discord", sub: "bot" });
    const b = openWindow(a, { id: "settings-discord", sub: "notifs" });
    expect(b).not.toBe(a);
    expect(b.seq).toBe(a.seq + 1);
    expect(b.current).toMatchObject({ id: "settings-discord", sub: "notifs" });
  });

  it("`shownSub` (sous-onglet réellement affiché) prime sur le dernier demandé", () => {
    const a = openWindow(S0, { id: "settings-discord", sub: "notifs" });
    expect(openWindow(a, { id: "settings-discord", sub: "notifs" }, "bot").seq).toBe(a.seq + 1);
    expect(openWindow(a, { id: "settings-discord", sub: "notifs" }, "notifs")).toBe(a);
  });

  it("même sous-onglet : pas de remontage (l'ancre suffit)", () => {
    const a = openWindow(S0, { id: "settings-discord", sub: "notifs" });
    const b = openWindow(a, { id: "settings-discord", sub: "notifs", anchor: "Erreur" });
    expect(b.seq).toBe(a.seq);
    expect(b.current?.anchor).toBe("Erreur");
  });

  it("un sous-onglet inconnu est ignoré", () => {
    const a = openWindow(S0, { id: "settings-discord", sub: "bot" });
    expect(openWindow(a, { id: "settings-discord", sub: "nope" })).toBe(a);
  });

  it("sans sous-onglet demandé, celui de la fenêtre est conservé", () => {
    const a = openWindow(S0, { id: "settings-discord", sub: "notifs" });
    const b = openWindow(a, { id: "settings-discord", anchor: "Erreur" });
    expect(b.current?.sub).toBe("notifs");
  });
});