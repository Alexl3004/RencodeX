import { describe, expect, it, vi, type Mock } from "vitest";
import { DEFAULTS, ShortcutsStore, type ShortcutId } from "../prefs/shortcuts.store.svelte";
import {
  FILE_SHORTCUT_IDS, WINDOW_SHORTCUT_TARGETS, bindingEquals, decideKey, escapeTarget, isSuspendedByWindow,
  normalizeOverrides, parseStoredOverrides, pickSearchField, routeKey, runShortcut,
  type ActionMap, type Binding, type EscapeContext, type SearchCandidate,
} from "../prefs/shortcutsModel";
import { isWindowId } from "../app/windowsModel";
import { windows } from "../app/windows.svelte";

// ─── Utilitaires ──────────────────────────────────────────────────────────────

const KEY = "rencodex.shortcuts.v1";

function fakeStorage(initial?: string) {
  const data: Record<string, string> = initial === undefined ? {} : { [KEY]: initial };
  return {
    data,
    getItem: vi.fn((k: string) => data[k] ?? null),
    setItem: vi.fn((k: string, v: string) => { data[k] = v; }),
  };
}

const store = (initial?: string) => new ShortcutsStore(fakeStorage(initial));
const press = (key: string, mods: Partial<Omit<Binding, "key">> = {}): Binding => ({ key, ...mods });
const CS = { ctrl: true, shift: true } as const;

/** Raccourcis effectifs sans surcharge. */
const defaults = DEFAULTS.map((d) => ({ id: d.id as string, binding: d.binding }));
const bindingOf = (id: ShortcutId): Binding => DEFAULTS.find((d) => d.id === id)!.binding;

// ─── 1. Migration des surcharges ──────────────────────────────────────────────

describe("migration — surcharges utilisateur enregistrées", () => {
  const OLD = JSON.stringify({
    "goto-tab-1": { ctrl: true, key: "1" },
    "goto-tab-3": { ctrl: true, alt: true, key: "3" },
    "goto-tab-6": { ctrl: true, key: "6" },
    "toggle-sidebar": { ctrl: true, key: "b" },
    "goto-logs": { ctrl: true, alt: true, key: "l" }, // id conservé
    "file-info": { key: "x" },                         // id conservé
  });

  it("ignore les ids supprimés, préserve les ids conservés", () => {
    const s = store(OLD);
    expect(s.exportOverrides()).toEqual({
      "goto-logs": { ctrl: true, alt: true, key: "l" },
      "file-info": { key: "x" },
    });
    expect(s.shortcuts.find((x) => x.id === "goto-logs")!.binding).toEqual({ ctrl: true, alt: true, key: "l" });
    expect(s.shortcuts.find((x) => x.id === "file-info")!.binding).toEqual({ key: "x" });
  });

  it("aucun raccourci fantôme : l'ancienne touche ne déclenche plus rien, la liste n'a pas d'id périmé", () => {
    const s = store(OLD);
    const ids = s.shortcuts.map((x) => x.id as string);
    expect(ids).toEqual(DEFAULTS.map((d) => d.id));
    expect(ids.some((id) => id.startsWith("goto-tab-") || id === "toggle-sidebar")).toBe(false);
    const actions: ActionMap = Object.fromEntries(ids.map((id) => [id, vi.fn()]));
    for (const old of [press("3", { ctrl: true, alt: true }), press("1", { ctrl: true }), press("b", { ctrl: true })]) {
      expect(routeKey(old, s.shortcuts, { anyOpen: false }, actions)).toBe(false);
    }
    for (const a of Object.values(actions)) expect(a).not.toHaveBeenCalled();
  });

  it("réécrit le stockage nettoyé (plus d'id périmé) quand quelque chose a été écarté", () => {
    const st = fakeStorage(OLD);
    new ShortcutsStore(st);
    expect(st.setItem).toHaveBeenCalledTimes(1);
    const saved = JSON.parse(st.data[KEY]);
    expect(Object.keys(saved).sort()).toEqual(["file-info", "goto-logs"]);
  });

  it("n'écrit rien quand tout est valide", () => {
    const st = fakeStorage(JSON.stringify({ "goto-logs": { ctrl: true, alt: true, key: "l" } }));
    new ShortcutsStore(st);
    expect(st.setItem).not.toHaveBeenCalled();
  });

  it("n'écrit rien non plus sur un premier lancement (stockage vide)", () => {
    const st = fakeStorage();
    new ShortcutsStore(st);
    expect(st.setItem).not.toHaveBeenCalled();
  });

  it.each([
    ["JSON corrompu", "{pas du json"],
    ["null", "null"],
    ["tableau", "[1,2]"],
    ["nombre", "42"],
    ["chaîne", '"x"'],
    ["liaison null", '{"goto-logs":null}'],
    ["liaison vide", '{"goto-logs":{}}'],
    ["touche vide", '{"goto-logs":{"key":""}}'],
    ["touche non textuelle", '{"goto-logs":{"key":5}}'],
  ])("ne lève pas et retombe sur les défauts : %s", (_n, raw) => {
    let s!: ShortcutsStore;
    expect(() => { s = store(raw); }).not.toThrow();
    expect(s.exportOverrides()).toEqual({});
    expect(s.shortcuts.map((x) => x.binding)).toEqual(DEFAULTS.map((d) => d.binding));
    // une touche ne doit pas faire lever la boucle de correspondance
    expect(() => routeKey(press("a"), s.shortcuts, { anyOpen: false }, {})).not.toThrow();
  });

  it("stockage indisponible (getItem lève) → défauts, sans exception", () => {
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    let s!: ShortcutsStore;
    expect(() => { s = new ShortcutsStore(broken); }).not.toThrow();
    expect(s.exportOverrides()).toEqual({});
    expect(() => s.set("goto-logs", { ctrl: true, alt: true, key: "L" })).not.toThrow();
    expect(s.exportOverrides()).toEqual({ "goto-logs": { ctrl: true, alt: true, key: "l" } });
  });

  it("import de configuration : les ids supprimés d'un ancien export sont ignorés", () => {
    const s = store();
    s.importOverrides({ "goto-tab-2": { ctrl: true, key: "2" }, "toggle-sidebar": { ctrl: true, key: "b" }, "goto-logs": { ctrl: true, alt: true, key: "L" } });
    expect(s.exportOverrides()).toEqual({ "goto-logs": { ctrl: true, alt: true, key: "l" } });
  });

  it("une surcharge identique au défaut d'une autre action (ex. Ctrl+Maj+E) est écartée : le nouveau défaut gagne", () => {
    const { overrides, dropped } = normalizeOverrides({ "file-info": { ctrl: true, shift: true, key: "e" } }, defaults);
    expect(overrides).toEqual({});
    expect(dropped).toEqual(["file-info"]);
    const s = store(JSON.stringify({ "file-info": { ctrl: true, shift: true, key: "E" } }));
    const actions = { "open-encoding": vi.fn(), "file-info": vi.fn() };
    expect(routeKey(press("e", CS), s.shortcuts, { anyOpen: false }, actions)).toBe(true);
    expect(actions["open-encoding"]).toHaveBeenCalledTimes(1);
    expect(actions["file-info"]).not.toHaveBeenCalled();
  });

  it("un échange légitime de deux raccourcis (A prend la touche de B et inversement) est conservé", () => {
    const { overrides, dropped } = normalizeOverrides(
      { "open-renaming": bindingOf("open-stats"), "open-stats": bindingOf("open-renaming") },
      defaults,
    );
    expect(Object.keys(overrides).sort()).toEqual(["open-renaming", "open-stats"]);
    expect(dropped).toEqual([]);
  });

  it("parseStoredOverrides : absent → vide, sans écart signalé", () => {
    expect(parseStoredOverrides(null, defaults)).toEqual({ overrides: {}, dropped: [] });
  });
});

// ─── 2. Défauts : cohérence ───────────────────────────────────────────────────

describe("raccourcis par défaut", () => {
  const ids = DEFAULTS.map((d) => d.id as string);
  const find = (id: string) => DEFAULTS.find((d) => d.id === id)!;

  it("ids uniques, liaisons uniques (un nouveau défaut ne doit masquer personne)", () => {
    expect(new Set(ids).size).toBe(ids.length);
    for (const d of DEFAULTS) {
      const clash = DEFAULTS.filter((o) => o.id !== d.id && bindingEquals(o.binding, d.binding));
      expect(clash.map((c) => c.id), `${d.id} en conflit`).toEqual([]);
    }
  });

  it("Ctrl+1…6, Ctrl+B, goto-tab-*, toggle-sidebar et tout id lié à innerNavLayout ont disparu", () => {
    expect(ids.filter((id) => /^goto-tab-/.test(id) || id === "toggle-sidebar" || /inner|nav-layout/i.test(id))).toEqual([]);
    for (const d of DEFAULTS) {
      expect(d.binding.ctrl && /^[1-6]$/.test(d.binding.key), `${d.id}`).toBeFalsy();
      expect(bindingEquals(d.binding, { ctrl: true, key: "b" }), `${d.id}`).toBe(false);
    }
  });

  it("nouveaux raccourcis, groupe Navigation, libellés FR", () => {
    expect(find("open-encoding")).toMatchObject({ group: "Navigation", description: "Ouvrir Encodage", binding: { ctrl: true, shift: true, key: "e" } });
    expect(find("open-renaming")).toMatchObject({ group: "Navigation", description: "Ouvrir Nommage", binding: { ctrl: true, shift: true, key: "n" } });
    expect(find("open-stats")).toMatchObject({ group: "Navigation", description: "Ouvrir Statistiques", binding: { ctrl: true, shift: true, key: "s" } });
    expect(find("open-help")).toMatchObject({ group: "Navigation", description: "Ouvrir l'Aide", binding: { key: "F1" } });
  });

  it("Ctrl+, (Paramètres) et Ctrl+L (Logs) conservés", () => {
    expect(find("goto-settings").binding).toEqual({ ctrl: true, key: "," });
    expect(find("goto-logs").binding).toEqual({ ctrl: true, key: "l" });
  });

  it("chaque raccourci de navigation vise une SECTION valide (un WindowId), jamais un groupe", () => {
    for (const [id, req] of Object.entries(WINDOW_SHORTCUT_TARGETS)) {
      expect(ids, id).toContain(id);
      expect(isWindowId(req.id), id).toBe(true);
      expect(Object.keys(req), id).toEqual(["id"]);
    }
    expect(WINDOW_SHORTCUT_TARGETS["open-encoding"]).toEqual({ id: "encoding-presets" });
    expect(WINDOW_SHORTCUT_TARGETS["open-renaming"]).toEqual({ id: "renaming-template" });
    expect(WINDOW_SHORTCUT_TARGETS["open-stats"]).toEqual({ id: "stats-encoding" });
    expect(WINDOW_SHORTCUT_TARGETS["goto-settings"]).toEqual({ id: "settings-appearance" });
    expect(WINDOW_SHORTCUT_TARGETS["open-help"]).toEqual({ id: "help-about" });
  });

  it("la liste suspendue ne cite que des ids existants et couvre tout le groupe « Inspecteur » / « Sélection clavier »", () => {
    for (const id of FILE_SHORTCUT_IDS) expect(ids, `${id} inconnu`).toContain(id);
    const forgotten = DEFAULTS
      .filter((d) => d.group === "Inspecteur" || d.group.startsWith("Sélection clavier"))
      .map((d) => d.id as string)
      .filter((id) => !FILE_SHORTCUT_IDS.has(id));
    expect(forgotten, "raccourci de fichier oublié dans FILE_SHORTCUT_IDS").toEqual([]);
  });

  it("la navigation, la palette, la recherche et l'encodage ne sont jamais suspendus", () => {
    for (const id of [...Object.keys(WINDOW_SHORTCUT_TARGETS), "command-palette", "focus-search", "start-encoding", "pause-resume", "add-files", "scan-folder"]) {
      expect(isSuspendedByWindow(id, true), id).toBe(false);
    }
  });
});

// ─── 3. Gardes : fenêtre ouverte ──────────────────────────────────────────────

describe("gardes — raccourcis de fichier suspendus quand une fenêtre est ouverte", () => {
  type Action = () => boolean | void;
  const spies = () => Object.fromEntries(defaults.map((d) => [d.id, vi.fn<Action>()])) as Record<string, Mock<Action>>;
  const OPEN = { anyOpen: true };
  const CLOSED = { anyOpen: false };

  // [touche, id attendu] — la liste demandée (Suppr, Ctrl+A, F2, I, A, R, M, Entrée, Maj+R, O, C, Maj+I, Maj+E)
  // + celles qui manquaient (F, P, S, Ctrl+Maj+A).
  const FILE_KEYS: [string, Binding, string][] = [
    ["Suppr", press("Delete"), "delete-selected"],
    ["Ctrl+A", press("a", { ctrl: true }), "select-all"],
    ["Ctrl+Maj+A", press("a", CS), "deselect-all"],
    ["F2", press("F2"), "rename-file"],
    ["I", press("i"), "file-info"],
    ["A", press("a"), "file-thumbnail"],
    ["F", press("f"), "file-ffmpeg"],
    ["P", press("p"), "file-expand"],
    ["R", press("r"), "file-rename"],
    ["M", press("m"), "file-menu"],
    ["Entrée", press("Enter"), "file-encode"],
    ["Maj+R", press("r", { shift: true }), "file-retry"],
    ["O", press("o"), "file-open-output"],
    ["C", press("c"), "file-chapter-add"],
    ["S", press("s"), "file-config"],
    ["Maj+I", press("i", { shift: true }), "file-chapter-import"],
    ["Maj+E", press("e", { shift: true }), "file-chapter-export"],
  ];

  it.each(FILE_KEYS)("anyOpen bloque %s : action non appelée, touche non consommée", (_n, key, id) => {
    const a = spies();
    expect(decideKey(key, defaults, OPEN)).toEqual({ kind: "suspended", id });
    expect(routeKey(key, defaults, OPEN, a)).toBe(false);
    for (const spy of Object.values(a)) expect(spy).not.toHaveBeenCalled(); // rien n'atteint la table
  });

  it.each(FILE_KEYS)("sans fenêtre, %s reste actif", (_n, key, id) => {
    const a = spies();
    expect(routeKey(key, defaults, CLOSED, a)).toBe(true);
    expect(a[id]).toHaveBeenCalledTimes(1);
  });

  it("anyOpen bloque Retour arrière (alias fixe de Suppr) ; sans fenêtre il supprime", () => {
    const a = spies();
    expect(decideKey(press("Backspace"), defaults, OPEN)).toEqual({ kind: "suspended", id: "backspace" });
    expect(routeKey(press("Backspace"), defaults, OPEN, a)).toBe(false);
    expect(a["delete-selected"]).not.toHaveBeenCalled();

    expect(routeKey(press("Backspace"), defaults, CLOSED, a)).toBe(true);
    expect(a["delete-selected"]).toHaveBeenCalledTimes(1);
  });

  it("la suspension suit l'id, pas la touche : un raccourci de fichier remappé reste suspendu", () => {
    const s = store(JSON.stringify({ "delete-selected": { key: "x" } }));
    const a = spies();
    expect(routeKey(press("x"), s.shortcuts, OPEN, a)).toBe(false);
    expect(a["delete-selected"]).not.toHaveBeenCalled();
    // et l'ancienne touche Suppr ne fait plus rien du tout
    expect(decideKey(press("Delete"), s.shortcuts, OPEN).kind).toBe("none");
  });

  it.each([
    ["Ctrl+Maj+E", press("e", CS), "open-encoding"],
    ["Ctrl+Maj+N", press("n", CS), "open-renaming"],
    ["Ctrl+Maj+S", press("s", CS), "open-stats"],
    ["F1", press("F1"), "open-help"],
    ["Ctrl+,", press(",", { ctrl: true }), "goto-settings"],
    ["Ctrl+L", press("l", { ctrl: true }), "goto-logs"],
    ["Ctrl+K", press("k", { ctrl: true }), "command-palette"],
    ["Ctrl+Entrée", press("Enter", { ctrl: true }), "start-encoding"],
  ])("anyOpen ne bloque pas %s", (_n, key, id) => {
    const a = spies();
    expect(routeKey(key, defaults, OPEN, a)).toBe(true);
    expect(a[id]).toHaveBeenCalledTimes(1);
    expect(Object.values(a).filter((s) => s.mock.calls.length).length).toBe(1);
  });

  it("une garde métier qui refuse (retourne false) ne consomme pas la touche", () => {
    const a = { ...spies(), "open-encoding": vi.fn<Action>(() => false) };
    expect(routeKey(press("e", CS), defaults, CLOSED, a)).toBe(false);
  });

  it("Ctrl+Y (alias de Rétablir) n'est pas suspendu", () => {
    const a = spies();
    expect(routeKey(press("y", { ctrl: true }), defaults, OPEN, a)).toBe(true);
    expect(a.redo).toHaveBeenCalledTimes(1);
  });

  it("palette ouverte : seule sa touche passe", () => {
    const a = spies();
    expect(routeKey(press("e", CS), defaults, { anyOpen: false, paletteOpen: true }, a)).toBe(false);
    expect(routeKey(press("k", { ctrl: true }), defaults, { anyOpen: false, paletteOpen: true }, a)).toBe(true);
    expect(a["command-palette"]).toHaveBeenCalledTimes(1);
    expect(a["open-encoding"]).not.toHaveBeenCalled();
  });

  it("runShortcut : id périmé (goto-tab-2…) ou hérité du prototype → sans effet, sans exception", () => {
    const a = spies();
    expect(runShortcut("goto-tab-2", false, a)).toBe(false);
    expect(runShortcut("toggle-sidebar", false, a)).toBe(false);
    expect(runShortcut("constructor", false, a)).toBe(false);
    expect(runShortcut("toString", true, a)).toBe(false);
  });

  it("exécution (menu contextuel / palette) : mêmes gardes que le clavier", () => {
    const a = spies();
    expect(runShortcut("delete-selected", true, a)).toBe(false);
    expect(runShortcut("open-stats", true, a)).toBe(true);
  });
});

// ─── 4. Ctrl+F ────────────────────────────────────────────────────────────────

describe("Ctrl+F — champ de recherche prioritaire", () => {
  const c = (el: string, o: Partial<Omit<SearchCandidate<string>, "el">> = {}): SearchCandidate<string> =>
    ({ el, inWindow: false, global: false, onScreen: true, ...o });

  it("la fenêtre au premier plan passe avant la recherche de l'Accueil (même si l'Accueil est avant dans le DOM)", () => {
    expect(pickSearchField([c("accueil"), c("fenetre", { inWindow: true })])).toBe("fenetre");
  });

  it("sans fenêtre : recherche de page de l'Accueil", () => {
    expect(pickSearchField([c("accueil")])).toBe("accueil");
  });

  it("fenêtre ouverte sans champ de recherche : retombe sur l'Accueil", () => {
    expect(pickSearchField([c("accueil")])).toBe("accueil");
    expect(pickSearchField([c("accueil", { onScreen: false })])).toBe("accueil");
  });

  it("dans la fenêtre : le filtre de la page (local) passe avant la recherche globale des Paramètres", () => {
    const r = pickSearchField([
      c("accueil"),
      c("recherche-parametres", { inWindow: true, global: true }),
      c("filtre-raccourcis", { inWindow: true }),
    ]);
    expect(r).toBe("filtre-raccourcis");
  });

  it("dans la fenêtre, seul un champ global : il est pris (et non celui de l'Accueil)", () => {
    expect(pickSearchField([c("accueil"), c("recherche-parametres", { inWindow: true, global: true })])).toBe("recherche-parametres");
  });

  it("préfère un champ visible à l'écran, sinon le premier", () => {
    expect(pickSearchField([c("hors", { inWindow: true, onScreen: false }), c("visible", { inWindow: true })])).toBe("visible");
    expect(pickSearchField([c("premier", { inWindow: true, onScreen: false }), c("second", { inWindow: true, onScreen: false })])).toBe("premier");
  });

  it("aucun champ → null", () => {
    expect(pickSearchField([])).toBeNull();
  });
});

// ─── 5. Échap ─────────────────────────────────────────────────────────────────

describe("Échap — ferme la fenêtre au premier plan", () => {
  const free = (windowId: EscapeContext["windowId"]): EscapeContext => ({
    windowId, capturing: false, paletteOpen: false, tourVisible: false, overlayOpen: false, editableFocused: false,
  });

  it("vise la fenêtre au premier plan", () => {
    expect(escapeTarget(free("settings-ffmpeg"))).toBe("settings-ffmpeg");
    expect(escapeTarget(free("logs"))).toBe("logs");
  });

  it("sans fenêtre ouverte : rien (l'Échap reste à la table / aux autres)", () => {
    expect(escapeTarget(free(null))).toBeNull();
  });

  it.each([
    ["capture d'un raccourci", { capturing: true }],
    ["palette ouverte", { paletteOpen: true }],
    ["visite guidée", { tourVisible: true }],
    ["menu ou modale ouverts", { overlayOpen: true }],
    ["champ de saisie focalisé", { editableFocused: true }],
  ])("s'efface devant : %s", (_n, patch) => {
    expect(escapeTarget({ ...free("encoding-presets"), ...patch })).toBeNull();
  });

  it("intégré au store windows : un Échap ferme la fenêtre au premier plan via requestClose, pas plus", async () => {
    windows.close();
    windows.open({ id: "encoding-presets" });
    windows.open({ id: "settings-appearance" }); // refusé : une seule fenêtre à la fois
    expect(windows.current?.id).toBe("encoding-presets");

    const target = escapeTarget(free(windows.current?.id ?? null));
    expect(target).toBe("encoding-presets");
    await expect(windows.requestClose(target!)).resolves.toBe(true);
    expect(windows.anyOpen).toBe(false);

    // Deuxième Échap : plus rien à fermer, aucune autre fenêtre n'est « remontée » (pas de cascade).
    expect(escapeTarget(free(windows.current?.id ?? null))).toBeNull();
    expect(windows.anyOpen).toBe(false);
  });

  it("une requête de fermeture visant une autre fenêtre que la courante ne ferme rien", async () => {
    windows.close();
    windows.open({ id: "logs" });
    await windows.requestClose("encoding-presets");
    expect(windows.isOpen("logs")).toBe(true);
    windows.close();
  });
});
