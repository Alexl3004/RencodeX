// Refactor nav (3/3) — recherche LOCALE par fenêtre : chaque fenêtre ne remonte que SES lignes.
import { beforeEach, describe, expect, it } from "vitest";
import { MENUS, WINDOWS_CONTENT, WINDOW_IDS, type WindowId } from "../app/windowsModel";
import { windows } from "../app/windows.svelte";
import { buildNavEntries } from "../app/paletteModel";
import { ENCODING_INDEX, RENAMING_INDEX } from "../prefs/sectionsIndex";
import { SETTINGS_INDEX, norm, searchEntries } from "../prefs/settingsIndex";
import { anchorOf, entriesOf, hasLocalSearch, searchInWindow, type LocalEntry } from "../prefs/windowSearch";

const ALL: readonly LocalEntry[] = [...ENCODING_INDEX, ...RENAMING_INDEX, ...SETTINGS_INDEX];
const INDEXED = WINDOW_IDS.filter((id) => ALL.some((e) => e.window === id));

// Sources lues en texte brut (les .svelte ne se chargent pas sous Vitest).
const raw = import.meta.glob<string>(["/src/ui/**/*.svelte", "/src/lib/**/*.ts", "!/src/**/tests/**"], { query: "?raw", import: "default", eager: true });
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const src = (suffix: string): string => {
  const k = Object.keys(raw).filter((p) => p.endsWith(suffix));
  expect(k, `${suffix} : exactement un fichier`).toHaveLength(1);
  return code(raw[k[0]]);
};
const pascal = (id: string) => id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join("");

describe("searchInWindow — résultats limités à la fenêtre courante", () => {
  it("sanité : l'index couvre bien plusieurs fenêtres par groupe", () => {
    expect(INDEXED.length).toBe(15); // 3 Encodage + 5 Nommage + 7 Paramètres
    expect(ALL.length).toBeGreaterThan(80);
  });

  it("Encodage › Audio = Audio seul : « préréglages » ne remonte pas Préréglages (ni Paramètres › Chemins)", () => {
    const hits = searchInWindow("encoding-audio", "préréglages");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((e) => e.window === "encoding-audio")).toBe(true);
    // La recherche transversale, elle, trouve bien des lignes ailleurs : c'est le filtre par fenêtre qui agit.
    expect(searchEntries("préréglages", ALL, 50).some((e) => e.window !== "encoding-audio")).toBe(true);
  });

  it("Encodage › Audio : un terme qui n'existe que dans une autre section ne donne rien", () => {
    for (const q of ["conteneur", "crf", "vérification", "ffprobe", "template", "discord", "thème"]) {
      expect(searchInWindow("encoding-audio", q), q).toEqual([]);
    }
  });

  it("Encodage › Audio : toutes ses lignes (et elles seules) sont trouvables", () => {
    const own = entriesOf("encoding-audio");
    expect(own.map((e) => e.label)).toEqual(["Préréglages audio", "Débit de réencodage"]);
    for (const e of own) expect(searchInWindow("encoding-audio", e.label).map((x) => x.label)).toContain(e.label);
  });

  it.each(INDEXED)("%s : aucune requête ne sort de la fenêtre (libellés, mots-clés et ancres de TOUTES les sections)", (id) => {
    const queries = new Set<string>();
    for (const e of ALL) {
      queries.add(e.label);
      queries.add(anchorOf(e));
      for (const w of (e.keywords ?? "").split(/\s+/).slice(0, 3)) if (w) queries.add(w);
    }
    for (const q of queries) {
      for (const hit of searchInWindow(id, q, 200)) {
        expect(hit.window, `« ${q} » dans ${id} a remonté ${hit.window} / ${hit.label}`).toBe(id);
      }
    }
  });

  it("une ligne d'une autre section n'est jamais renvoyée, même avec son libellé exact", () => {
    for (const id of INDEXED) {
      for (const e of ALL.filter((x) => x.window !== id)) {
        const labels = searchInWindow(id, e.label, 200).map((h) => `${h.window}|${h.label}`);
        expect(labels, `${id} ← « ${e.label} » (${e.window})`).not.toContain(`${e.window}|${e.label}`);
      }
    }
  });

  it("requête vide ou d'espaces → aucun résultat ; limite respectée", () => {
    expect(searchInWindow("settings-appearance", "")).toEqual([]);
    expect(searchInWindow("settings-appearance", "   ")).toEqual([]);
    expect(searchInWindow("settings-appearance", "animations", 3).length).toBeLessThanOrEqual(3);
  });

  it("accents et casse ignorés, tous les mots doivent correspondre", () => {
    expect(searchInWindow("settings-appearance", "VITESSE animations")[0]?.label).toBe("Vitesse globale des animations");
    expect(searchInWindow("settings-appearance", "vitesse discord")).toEqual([]);
    expect(searchInWindow("settings-notifications", "synthese").length).toBeGreaterThan(0);
  });

  it("Paramètres › Chemins = les lignes de settings-paths (l'ancien onglet interne « presets » n'existe plus)", () => {
    const labels = searchInWindow("settings-paths", "dossier").map((e) => e.label);
    expect(labels).toContain("Dossier de sortie par défaut");
    expect(searchInWindow("settings-paths", "préréglages")).toEqual([]);
  });

  it("Discord : les deux vues sont dans la même fenêtre et gardent leur `sub`", () => {
    const subs = new Set(entriesOf("settings-discord").map((e) => e.sub));
    expect([...subs].sort()).toEqual(["bot", "notifs"]);
    expect(searchInWindow("settings-discord", "token")[0]).toMatchObject({ sub: "bot" });
    expect(searchInWindow("settings-discord", "démarrage")[0]).toMatchObject({ sub: "notifs" });
    expect(searchInWindow("settings-discord", "ffmpeg")).toEqual([]);
  });

  it("l'éditeur de préréglage n'est demandé que par les lignes de Préréglages", () => {
    for (const e of ALL.filter((x) => x.editor)) expect(e.window).toBe("encoding-presets");
    expect(searchInWindow("encoding-presets", "conteneur").some((e) => e.editor)).toBe(true);
  });

  it("anchorOf : l'ancre par défaut est le libellé", () => {
    expect(anchorOf({ window: "encoding-audio", label: "X", section: "Audio" })).toBe("X");
    expect(anchorOf({ window: "encoding-audio", label: "X", section: "Audio", anchor: "Y" })).toBe("Y");
  });
});

describe("hasLocalSearch — quelles fenêtres ont un champ", () => {
  const menuWindows = (m: string) => MENUS.find((x) => x.id === m)!.entries.map((e) => e.windowId);

  it("Encodage, Nommage et Paramètres : chaque fenêtre a au moins une ligne cherchable", () => {
    for (const m of ["encoding", "renaming", "settings"]) {
      for (const id of menuWindows(m)) expect(hasLocalSearch(id), id).toBe(true);
    }
  });

  it("Statistiques, Aide et Logs : pas d'index, donc pas de champ (Historique par fichier et Logs ont leur propre filtre)", () => {
    for (const id of [...menuWindows("stats"), ...menuWindows("help"), "logs" as WindowId]) expect(hasLocalSearch(id), id).toBe(false);
  });

  it("le champ est posé par le wrapper si et seulement si la fenêtre a des lignes, avec SON id", () => {
    for (const id of WINDOW_IDS) {
      const key = WINDOWS_CONTENT[id];
      if (key === "tour" || key === "LogConsole") continue;
      const wrapper = src(`/ui/windows/${key}.svelte`);
      if (hasLocalSearch(id)) {
        expect(wrapper, id).toContain(`import WindowSearch from "./WindowSearch.svelte"`);
        expect([...wrapper.matchAll(/<WindowSearch\s+windowId="([^"]+)"/g)].map((m) => m[1]), id).toEqual([id]);
      } else {
        expect(wrapper, id).not.toMatch(/WindowSearch/);
      }
    }
  });

  it("chaque wrapper pose la recherche dans le `header` de WindowBody (fixe, hors du défilement)", () => {
    for (const id of INDEXED) {
      const wrapper = src(`/ui/windows/${WINDOWS_CONTENT[id]}.svelte`);
      expect(wrapper, id).toMatch(/\{#snippet header\(\)\}[\s\S]*?<WindowSearch\b/);
    }
  });
});

describe("WindowSearch — aucune fuite vers une autre section", () => {
  const c = src("/ui/windows/WindowSearch.svelte");

  it("n'interroge que searchInWindow (ni la palette, ni un index entier)", () => {
    expect(c).toContain("searchInWindow(windowId, query)");
    expect(c).not.toMatch(/searchNav|searchEncoding|searchRenaming|searchSettings|buildNavEntries|ENCODING_INDEX|RENAMING_INDEX|SETTINGS_INDEX/);
  });

  it("choisir un résultat rouvre la MÊME fenêtre (id = windowId, jamais celui de l'entrée)", () => {
    expect(c).toMatch(/windows\.open\(\{\s*id: windowId,/);
    expect(c).not.toMatch(/id:\s*e\.window/);
  });

  it("le champ garde data-search-field et data-search-global (le filtre propre à une section prime pour Ctrl+F)", () => {
    expect(c).toContain("data-search-field");
    expect(c).toContain("data-search-global");
  });
});

describe("palette et recherche locale ne se mélangent pas", () => {
  it("la palette reste transversale (toutes sections) et ne dépend pas de la recherche locale", () => {
    const ids = new Set(buildNavEntries().map((e) => e.target.id));
    for (const id of WINDOW_IDS) expect(ids.has(id), id).toBe(true);
    expect(src("/lib/stores/app/paletteModel.ts")).not.toMatch(/windowSearch|searchInWindow/);
  });

  it("la palette et la recherche locale lisent les MÊMES lignes (une seule source par section)", () => {
    for (const id of INDEXED) {
      const fromPalette = buildNavEntries().filter((e) => e.target.id === id && e.target.anchor !== undefined).length;
      expect(entriesOf(id).length, id).toBe(fromPalette - (id === "help-about" ? 1 : 0));
    }
  });
});

describe("fenêtre Discord : la vue affichée est connue du store (open({ sub }) ne rate plus un remontage)", () => {
  beforeEach(() => {
    windows.unregisterGuard("settings-discord");
    windows.close();
  });

  it("vue affichée = vue demandée → pas de remontage ; autre vue → remontage (seq + 1)", async () => {
    await windows.open({ id: "settings-discord", sub: "notifs" });
    const seq0 = windows.seq;
    windows.reportSub("bot"); // l'utilisateur a cliqué sur « Connexion » : le store n'a pas vu passer cette navigation
    await windows.open({ id: "settings-discord", sub: "notifs", anchor: "Démarrage" });
    expect(windows.seq, "la vue Notifications doit être remontée").toBe(seq0 + 1);

    windows.reportSub("notifs");
    await windows.open({ id: "settings-discord", sub: "notifs", anchor: "Progression" });
    expect(windows.seq, "déjà sur Notifications : pas de remontage").toBe(seq0 + 1);
  });

  it("fermer la fenêtre oublie la vue déclarée", async () => {
    await windows.open({ id: "settings-discord", sub: "notifs" });
    windows.reportSub("bot");
    windows.close();
    await windows.open({ id: "settings-discord", sub: "notifs" });
    const seq = windows.seq;
    await windows.open({ id: "settings-discord", sub: "notifs", anchor: "Démarrage" });
    expect(windows.seq).toBe(seq);
  });

  it("SettingsDiscordWindow déclare sa vue au store", () => {
    expect(src("/ui/windows/SettingsDiscordWindow.svelte")).toMatch(/windows\.reportSub\(discordSubTab\)/);
  });
});

// Garde-fou : `norm` reste la normalisation commune (accents / casse) de la recherche locale.
it("norm : minuscules sans accents", () => {
  expect(norm("Éléphant À")).toBe("elephant a");
});
