import { describe, expect, it } from "vitest";
import {
  INITIAL_WINDOWS_STATE, MENUS, WINDOW_IDS, WINDOW_META, WINDOW_NAV_KEY,
  anyOpen, closeWindow, isOpen, isWindowId, openWindow, resolveSection, resolveSub,
  type WindowsState,
} from "../app/windowsModel";
import { NAV_ALLOWED } from "../app/navModel";

const S0 = INITIAL_WINDOWS_STATE;

describe("windowsModel — ouverture", () => {
  it("part sans fenêtre ouverte", () => {
    expect(anyOpen(S0)).toBe(false);
    expect(S0.current).toBeNull();
  });

  it("ouvre une fenêtre et incrémente l'époque de montage", () => {
    const s = openWindow(S0, { id: "settings", section: "ffmpeg" });
    expect(s.current).toEqual({ id: "settings", section: "ffmpeg", anchor: undefined });
    expect(s.seq).toBe(S0.seq + 1);
    expect(anyOpen(s)).toBe(true);
    expect(isOpen(s, "settings")).toBe(true);
    expect(isOpen(s, "logs")).toBe(false);
  });

  it("ne modifie pas l'état d'entrée (immuable)", () => {
    const before = JSON.stringify(S0);
    openWindow(S0, { id: "logs" });
    expect(JSON.stringify(S0)).toBe(before);
  });

  it("une section inconnue est ignorée (la fenêtre s'ouvre quand même)", () => {
    const s = openWindow(S0, { id: "encoding", section: "nope" });
    expect(s.current?.id).toBe("encoding");
    expect(s.current?.section).toBeUndefined();
  });

  it("un id inconnu ne change rien (même objet)", () => {
    const s = openWindow(S0, { id: "home" as never });
    expect(s).toBe(S0);
  });

  it("Logs n'a pas de section : celle demandée est ignorée", () => {
    expect(openWindow(S0, { id: "logs", section: "all" }).current?.section).toBeUndefined();
  });
});

describe("windowsModel — remplacement (une seule fenêtre à la fois)", () => {
  it("ouvrir une autre fenêtre remplace la courante", () => {
    const a = openWindow(S0, { id: "encoding", section: "audio" });
    const b = openWindow(a, { id: "renaming", section: "preview" });
    expect(b.current?.id).toBe("renaming");
    expect(isOpen(b, "encoding")).toBe(false);
    expect(b.seq).toBe(a.seq + 1);
  });

  it("même fenêtre, même section affichée : aucun changement (même objet, rien de remonté)", () => {
    const a = openWindow(S0, { id: "settings", section: "discord" });
    expect(openWindow(a, { id: "settings", section: "discord" }, "discord")).toBe(a);
  });

  it("même fenêtre sans section demandée : aucun changement", () => {
    const a = openWindow(S0, { id: "stats", section: "historique" });
    expect(openWindow(a, { id: "stats" }, "historique")).toBe(a);
  });

  it("même fenêtre, autre section que celle affichée : remontage (seq + 1), fenêtre conservée", () => {
    const a = openWindow(S0, { id: "encoding", section: "presets" });
    const b = openWindow(a, { id: "encoding", section: "verify" }, "presets");
    expect(b.current).toMatchObject({ id: "encoding", section: "verify" });
    expect(b.seq).toBe(a.seq + 1);
  });

  it("l'utilisateur a changé de section dans la page : redemander l'ancienne la restaure", () => {
    const a = openWindow(S0, { id: "encoding", section: "presets" });
    // La page affiche maintenant « audio » (navMemory) alors que l'état garde « presets ».
    const b = openWindow(a, { id: "encoding", section: "presets" }, "audio");
    expect(b.seq).toBe(a.seq + 1);
  });

  it("une section invalide sur la même fenêtre ne remonte rien", () => {
    const a = openWindow(S0, { id: "renaming", section: "format" });
    expect(openWindow(a, { id: "renaming", section: "zzz" }, "format")).toBe(a);
  });

  it("l'ancre seule met à jour la demande sans remonter la page", () => {
    const a = openWindow(S0, { id: "settings", section: "appearance" });
    const b = openWindow(a, { id: "settings", anchor: "Densité" }, "appearance");
    expect(b.current).toMatchObject({ id: "settings", section: "appearance", anchor: "Densité" });
    expect(b.seq).toBe(a.seq);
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
    expect(closeWindow(open, "settings")).toBe(open);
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

describe("windowsModel — cohérence avec la navigation", () => {
  it("isWindowId", () => {
    for (const id of WINDOW_IDS) expect(isWindowId(id)).toBe(true);
    expect(isWindowId("home")).toBe(false);
    expect(isWindowId(undefined)).toBe(false);
  });

  it("chaque fenêtre a ses dimensions par défaut", () => {
    for (const id of WINDOW_IDS) {
      const m = WINDOW_META[id];
      expect(m.title.length).toBeGreaterThan(0);
      expect(m.width).toBeGreaterThanOrEqual(m.minWidth);
      expect(m.height).toBeGreaterThanOrEqual(m.minHeight);
    }
  });

  it("les clés navMemory des fenêtres existent dans NAV_ALLOWED", () => {
    for (const key of Object.values(WINDOW_NAV_KEY)) expect(NAV_ALLOWED).toHaveProperty(key!);
  });

  it("resolveSection valide contre NAV_ALLOWED (stats → dashboard)", () => {
    expect(resolveSection("stats", "fichiers")).toBe("fichiers");
    expect(resolveSection("stats", "audio")).toBeUndefined();
    expect(resolveSection("settings", "about")).toBeUndefined(); // « about » a quitté Paramètres (lot 7)
    expect(resolveSection("about", "about")).toBeUndefined(); // la fenêtre À propos n'a pas de sections
    expect(resolveSection("logs", "all")).toBeUndefined();
  });
});

describe("windowsModel — menus", () => {
  it("5 menus dans l'ordre validé", () => {
    expect(MENUS.map((m) => m.label)).toEqual(["Encodage", "Nommage", "Statistiques", "Paramètres", "Aide"]);
  });

  it("chaque entrée de fenêtre vise une fenêtre connue et une section valide", () => {
    for (const m of MENUS) {
      for (const e of m.entries) {
        if (e.action.kind !== "window") continue;
        expect(isWindowId(e.action.id), `${m.label} › ${e.label}`).toBe(true);
        if (e.action.section !== undefined) {
          expect(resolveSection(e.action.id, e.action.section), `${m.label} › ${e.label}`).toBe(e.action.section);
        }
      }
    }
  });

  it("les menus d'outils couvrent toutes les sections (rien d'inaccessible), à part « about » (Aide)", () => {
    const reached = new Map<string, Set<string>>();
    for (const m of MENUS) for (const e of m.entries) {
      if (e.action.kind !== "window" || !e.action.section) continue;
      const key = WINDOW_NAV_KEY[e.action.id]!;
      (reached.get(key) ?? reached.set(key, new Set()).get(key)!).add(e.action.section);
    }
    for (const key of ["renaming", "encoding", "dashboard", "settings"] as const) {
      for (const sec of NAV_ALLOWED[key]) {
        expect(reached.get(key)?.has(sec), `${key}/${sec} sans entrée de menu`).toBe(true);
      }
    }
  });

  it("libellés uniques par menu", () => {
    for (const m of MENUS) expect(new Set(m.entries.map((e) => e.label)).size).toBe(m.entries.length);
  });

  it("les cibles de la visite guidée (data-tour) : une valeur menu-* par menu", () => {
    expect(MENUS.filter((m) => m.dataTour).map((m) => m.dataTour)).toEqual(["menu-encoding", "menu-renaming", "menu-stats", "menu-settings", "menu-help"]);
  });
});

describe("windowsModel — sous-onglet Discord et ancres (lot 3)", () => {
  it("resolveSub : valide seulement pour Paramètres et un sous-onglet connu", () => {
    expect(resolveSub("settings", "notifs")).toBe("notifs");
    expect(resolveSub("settings", "bot")).toBe("bot");
    expect(resolveSub("settings", "nope")).toBeUndefined();
    expect(resolveSub("settings", undefined)).toBeUndefined();
    expect(resolveSub("encoding", "bot")).toBeUndefined();
  });

  it("même section, autre sous-onglet : le contenu est remonté", () => {
    const a = openWindow(S0, { id: "settings", section: "discord", sub: "bot" });
    const b = openWindow(a, { id: "settings", section: "discord", sub: "notifs" }, "discord", "bot");
    expect(b).not.toBe(a);
    expect(b.seq).toBe(a.seq + 1);
  });

  it("même section, même sous-onglet : pas de remontage (l'ancre suffit)", () => {
    const a = openWindow(S0, { id: "settings", section: "discord", sub: "notifs" });
    const b = openWindow(a, { id: "settings", section: "discord", sub: "notifs", anchor: "Erreur" }, "discord", "notifs");
    expect(b.seq).toBe(a.seq);
    expect(b.current?.anchor).toBe("Erreur");
  });

  it("un sous-onglet inconnu est ignoré", () => {
    const a = openWindow(S0, { id: "settings", section: "discord" });
    expect(openWindow(a, { id: "settings", section: "discord", sub: "nope" }, "discord", "bot")).toBe(a);
  });
});
