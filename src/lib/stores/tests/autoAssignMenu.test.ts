// Lot 3 — Encodage › Presets › « Attribution automatique ▸ » : sous-sous-menu radio (assignMode), « Configurer… »
// vers la bonne section de Préréglages, réapplication des presets automatiques.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTO_ASSIGN_ANCHORS,
  AUTO_ASSIGN_LABEL,
  buildAutoAssignMenu,
  type AssignMode,
} from "../app/presetsMenuModel";
import { openPresetsSection, AUTO_ASSIGN_WINDOW, type WindowsPort } from "../app/presetsCreate";
import { INITIAL_WINDOWS_STATE, openWindow, type WindowId, type WindowRequest } from "../app/windowsModel";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => vi.fn()) }));

// Sources lues en texte brut (les .svelte ne se chargent pas sous Vitest).
const raw = import.meta.glob<string>(["/src/**/*.{ts,svelte}", "!/src/**/tests/**"], { query: "?raw", import: "default", eager: true });
const src = (suffix: string): string => {
  const k = Object.keys(raw).find((p) => p.endsWith(suffix));
  expect(k, `${suffix} introuvable`).toBeDefined();
  return raw[k!];
};
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const MODES: AssignMode[] = ["none", "profiles", "rules"];

describe("buildAutoAssignMenu — radios exclusifs", () => {
  it("3 radios dans l'ordre : Aucune, Profils par type de contenu, Règles selon la source", () => {
    const { radios } = buildAutoAssignMenu("none");
    expect(radios.map((r) => [r.mode, r.label])).toEqual([
      ["none", "Aucune"],
      ["profiles", "Profils par type de contenu"],
      ["rules", "Règles selon la source"],
    ]);
  });

  it.each(MODES)("assignMode « %s » : ce radio — et lui seul — est coché", (mode) => {
    const { radios } = buildAutoAssignMenu(mode);
    expect(radios.filter((r) => r.checked).map((r) => r.mode)).toEqual([mode]);
  });
});

describe("buildAutoAssignMenu — « Configurer… »", () => {
  it("« none » : aucune entrée (ni séparateur côté vue)", () => {
    expect(buildAutoAssignMenu("none").configure).toBeNull();
  });

  it("« profiles » : « Configurer les profils… » → section Profils par type de contenu", () => {
    expect(buildAutoAssignMenu("profiles").configure).toEqual({
      label: "Configurer les profils…",
      anchor: "Profils par type de contenu",
    });
  });

  it("« rules » : « Configurer les règles… » → section Règles selon la source", () => {
    expect(buildAutoAssignMenu("rules").configure).toEqual({
      label: "Configurer les règles…",
      anchor: "Règles selon la source",
    });
  });

  it("les ancres sont les titres RÉELS des groupes de PresetsTab (ContentKindProfiles / AutoPresetRules)", () => {
    expect(code(src("/ui/encoding/ContentKindProfiles.svelte"))).toContain(`title="${AUTO_ASSIGN_ANCHORS.profiles}"`);
    expect(code(src("/ui/encoding/AutoPresetRules.svelte"))).toContain(`title="${AUTO_ASSIGN_ANCHORS.rules}"`);
  });

  it("chaque section n'est rendue QUE dans son mode : « Configurer… » mène toujours à une section montée", () => {
    const aa = code(src("/ui/encoding/AutoAssignment.svelte"));
    expect(aa).toMatch(/mode === "profiles"\s*\}\s*<ContentKindProfiles \/>\s*\{:else if mode === "rules"\}\s*<AutoPresetRules \/>/);
  });
});

describe("openPresetsSection — lien vers la bonne section", () => {
  function port(current: { id: WindowId } | null, closeOk = true) {
    const calls: string[] = [];
    const p: WindowsPort = {
      current,
      requestClose: vi.fn(async () => { calls.push("close"); return closeOk; }),
      open: vi.fn(async (req: WindowRequest) => { calls.push(`open:${req.id}:${req.anchor}`); return true; }),
    };
    return { p, calls };
  }

  it.each(MODES.filter((m) => m !== "none") as ("profiles" | "rules")[])("mode %s : ouvre encoding-auto-assign sur l'ancre du mode", async (mode) => {
    const { p } = port(null);
    const cfg = buildAutoAssignMenu(mode).configure!;
    expect(await openPresetsSection(p, cfg.anchor)).toBe(true);
    expect(p.open).toHaveBeenCalledWith({ id: AUTO_ASSIGN_WINDOW, anchor: AUTO_ASSIGN_ANCHORS[mode] });
  });

  it("une AUTRE fenêtre ouverte est d'abord fermée (garde consultée), puis la section s'ouvre", async () => {
    const { p, calls } = port({ id: "encoding-audio" });
    expect(await openPresetsSection(p, AUTO_ASSIGN_ANCHORS.rules)).toBe(true);
    expect(calls).toEqual(["close", "open:encoding-auto-assign:Règles selon la source"]);
  });

  it("garde qui refuse la fermeture : rien n'est ouvert", async () => {
    const { p } = port({ id: "encoding-audio" }, false);
    expect(await openPresetsSection(p, AUTO_ASSIGN_ANCHORS.profiles)).toBe(false);
    expect(p.open).not.toHaveBeenCalled();
  });

  it("Attribution automatique déjà ouverte : pas de fermeture (pas de remontage), l'ancre est redemandée", async () => {
    const { p } = port({ id: "encoding-auto-assign" });
    await openPresetsSection(p, AUTO_ASSIGN_ANCHORS.profiles);
    expect(p.requestClose).not.toHaveBeenCalled();
    expect(p.open).toHaveBeenCalledWith({ id: "encoding-auto-assign", anchor: "Profils par type de contenu" });
  });

  it("modèle des fenêtres : l'ancre demandée est celle de l'état résultant", () => {
    const s = openWindow(INITIAL_WINDOWS_STATE, { id: "encoding-auto-assign", anchor: AUTO_ASSIGN_ANCHORS.rules });
    expect(s.current).toMatchObject({ id: "encoding-auto-assign", anchor: "Règles selon la source" });
  });
});

describe("encoder.setAssignMode — sélection + réapplication", () => {
  let encoder: (typeof import("../encoder.svelte"))["encoder"];
  let filesStore: (typeof import("../files/files.store.svelte"))["filesStore"];

  beforeEach(async () => {
    vi.resetModules();
    const mem = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
      setItem: (k: string, v: string) => void mem.set(k, String(v)),
      removeItem: (k: string) => void mem.delete(k),
      clear: () => mem.clear(),
    });
    ({ encoder } = await import("../encoder.svelte"));
    ({ filesStore } = await import("../files/files.store.svelte"));
  });

  it.each(MODES)("sélectionner « %s » : assignMode suit, le menu reflète le radio coché", (mode) => {
    encoder.setAssignMode(mode === "none" ? "profiles" : "none"); // état de départ différent
    encoder.setAssignMode(mode);
    expect(encoder.assignMode).toBe(mode);
    expect(buildAutoAssignMenu(encoder.assignMode).radios.find((r) => r.checked)?.mode).toBe(mode);
  });

  it.each(MODES)("sélectionner « %s » appelle filesStore.reapplyAutoPresets()", (mode) => {
    const spy = vi.spyOn(filesStore, "reapplyAutoPresets");
    encoder.setAssignMode(mode);
    expect(spy).toHaveBeenCalled();
  });

  it("modes exclusifs : passer de profils à règles désactive les profils", () => {
    encoder.setAssignMode("profiles");
    encoder.setAssignMode("rules");
    expect(encoder.assignMode).toBe("rules");
    expect(encoder.contentProfilesEnabled).toBe(false);
    expect(encoder.autoPresetEnabled).toBe(true);
  });
});

describe("MenuBar / Menu / MenuItem — câblage (sources)", () => {
  const bar = code(src("/ui/MenuBar.svelte"));

  it("entrée « Attribution automatique ▸ » : sous-menu de 1er niveau, après « Presets ▸ », avant « Règles audio » ; plus dans Presets", () => {
    const iPresets = bar.indexOf('sub="presets"');
    const iAuto = bar.indexOf('<MenuItem sub="auto-assign"');
    const iTop = bar.indexOf("{#each topEntries(def)");
    const iFly = bar.indexOf("{#snippet fly()}");
    expect(iPresets).toBeLessThan(iAuto);
    expect(iAuto).toBeLessThan(iTop);
    expect(iTop).toBeLessThan(iFly); // l'entrée n'est pas dans le contenu du sous-menu Presets
    expect(bar).not.toMatch(/onclick=\{openAutoAssign\}/);
  });

  it("entrée sans icône (menu principal : texte seul, M2) ; chevron ▸ dessiné par MenuItem ; libellé issu de AUTO_ASSIGN_LABEL", () => {
    const entry = bar.match(/<MenuItem sub="auto-assign"[\s\S]*?<\/MenuItem>/)?.[0] ?? "";
    expect(entry).not.toContain("<Sparkles");
    expect(entry).not.toContain("<ChevronRight"); // le chevron vient de la prop `sub` de MenuItem
    expect(entry).toContain("{AUTO_ASSIGN_LABEL}");
    expect(AUTO_ASSIGN_LABEL).toBe("Attribution automatique");
  });

  it("pas de badge sur l'entrée parente ; M3 : seule la valeur courante, courte, s'affiche à droite (prop `value`)", () => {
    const entry = bar.match(/<MenuItem sub="auto-assign"[\s\S]*?<\/MenuItem>/)?.[0] ?? "";
    expect(entry).not.toMatch(/Badge|menu-update|assignMode|autoAssign\./);
    expect(entry).toContain("value={autoAssignValue}");
  });

  it("sous-sous-menu : 3 radios (checked), séparateur + « Configurer… » seulement si défini", () => {
    const fly = bar.match(/\{#snippet fly\(\)\}[\s\S]*?\{\/snippet\}/)?.[0] ?? "";
    expect(fly).toContain('{#if sub === "auto-assign"}');
    expect(fly).toContain("{#each autoAssign.radios as r (r.mode)}");
    expect(fly).toContain("checked={r.checked}");
    expect(fly).toMatch(/<MenuSeparator \/>[\s\S]*configureAutoAssign\(autoAssign\.configure\?\.anchor\)/);
  });

  it("choix d'un mode : menu fermé + encoder.setAssignMode(mode) (qui réapplique les presets auto)", () => {
    const fn = bar.match(/function pickAssignMode\([^)]*\)\s*\{[\s\S]*?\n  \}/)?.[0] ?? "";
    expect(fn).toContain("openMenu = null");
    expect(fn).toContain("encoder.setAssignMode(mode)");
    const enc = code(src("/lib/stores/encoder.svelte.ts"));
    expect(enc.match(/setAssignMode:[\s\S]*?\n    \},/)?.[0] ?? "").toContain("filesStore.reapplyAutoPresets()");
  });

  it("« Configurer… » : menu fermé + openPresetsSection(windows, anchor) (anchor facultatif)", () => {
    const fn = bar.match(/function configureAutoAssign\([^)]*\)\s*\{[\s\S]*?\n  \}/)?.[0] ?? "";
    expect(fn).toContain("openMenu = null");
    expect(fn).toContain("openPresetsSection(windows, anchor)");
  });

  it("<Menu> : un seul niveau de sous-menu dans la barre (le 2e niveau reste opt-in dans Menu) ; MenuItem : rôle radio via `checked`", () => {
    expect(bar).not.toMatch(/bind:sub2/);
    const menu = code(src("/ui/base/Menu.svelte"));
    expect(menu).toContain("{@render fly2()}");
    const item = code(src("/ui/base/MenuItem.svelte"));
    expect(item).toContain('role={checked === undefined ? "menuitem" : "menuitemradio"}');
    expect(item).toContain("aria-checked={checked}");
  });

  it("logique d'attribution intacte : AutoAssignment et setters de prefs non modifiés par le lot (garde de forme)", () => {
    const aa = code(src("/ui/encoding/AutoAssignment.svelte"));
    expect(aa).toContain("encoder.setAssignMode(m)");
  });
});
