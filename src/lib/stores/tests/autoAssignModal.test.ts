// Lot 4 — Encodage › « Attribution automatique… » : modale d'accès détaillé (coexiste avec le sous-menu rapide).
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTO_ASSIGN_MODAL_TITLE, buildAssignChoices, detailAnchor, isAutoViewAnchor, summarizeAssignment,
} from "../app/autoAssignModalModel";
import { AUTO_ASSIGN_ANCHORS, AUTO_ASSIGN_LABEL, type AssignMode } from "../app/presetsMenuModel";
import { openPresetsSection, PRESETS_WINDOW, type WindowsPort } from "../app/presetsCreate";
import type { WindowId, WindowRequest } from "../app/windowsModel";
import { MENUS, submenuEntries, topEntries } from "../app/windowsModel";
import { autoAssignUi } from "../app/autoAssignUi.svelte";
import { windows } from "../app/windows.svelte";
import { presetsAutoRequest, presetsEditorRequest } from "../app/presetsEditor.svelte";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => vi.fn()) }));

const raw = import.meta.glob<string>([
  "/src/ui/MenuBar.svelte", "/src/ui/modals/AutoAssignmentModal.svelte", "/src/ui/encoding/PresetsTab.svelte", "/src/routes/+page.svelte",
], { query: "?raw", import: "default", eager: true });
const src = (suffix: string): string => raw[Object.keys(raw).find((p) => p.endsWith(suffix))!];
const code = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const MODES: AssignMode[] = ["none", "profiles", "rules"];

describe("Modale — contenu (modèle)", () => {
  it("titre exact", () => expect(AUTO_ASSIGN_MODAL_TITLE).toBe("Attribution automatique des presets"));

  it.each(MODES)("3 choix Aucune / Profils / Règles, un seul coché = mode %s", (mode) => {
    const c = buildAssignChoices(mode);
    expect(c.map((x) => x.label)).toEqual(["Aucune", "Profils", "Règles"]);
    expect(c.filter((x) => x.checked).map((x) => x.mode)).toEqual([mode]);
  });

  it("aperçu : mode + nombre de profils configurés / règles activées", () => {
    expect(summarizeAssignment("none", {}, [])).toMatchObject({ count: null, modeLabel: "Aucune" });
    expect(summarizeAssignment("profiles", { movie: "quality", anime: "fast", series: "" }, [])).toMatchObject({ count: 2, detail: "2 profils configurés" });
    expect(summarizeAssignment("profiles", { movie: "quality" }, []).detail).toBe("1 profil configuré");
    expect(summarizeAssignment("profiles", {}, []).detail).toBe("Aucun profil configuré");
    const rules = [{ enabled: true }, { enabled: false }, { enabled: true }];
    expect(summarizeAssignment("rules", {}, rules)).toMatchObject({ count: 2, detail: "2 règles activées sur 3", modeLabel: "Règles selon la source" });
    expect(summarizeAssignment("rules", {}, [{ enabled: false }]).detail).toBe("Aucune règle activée");
  });
});

describe("Entrée de menu", () => {
  const encoding = MENUS.find((m) => m.id === "encoding")!;
  const bar = code(src("/ui/MenuBar.svelte"));

  it("le sous-menu Presets reste (liste des presets) et « Règles audio » suit", () => {
    expect(submenuEntries(encoding, "presets").map((e) => e.windowId)).toEqual(["encoding-presets"]);
    expect(topEntries(encoding)[0].windowId).toBe("encoding-audio");
    expect(bar).toContain('sub="auto-assign"'); // sous-menu rapide conservé
  });

  it("« Attribution automatique… » : après Presets ▸, avant les entrées suivantes (Audio), icône Sparkles", () => {
    const iPresets = bar.indexOf('sub="presets"');
    const iEntry = bar.indexOf("onclick={openAutoAssignModal}");
    const iTop = bar.indexOf("{#each topEntries(def)");
    expect(iPresets).toBeGreaterThan(-1);
    expect(iPresets).toBeLessThan(iEntry);
    expect(iEntry).toBeLessThan(iTop);
    const entry = bar.slice(iEntry, bar.indexOf("</MenuItem>", iEntry));
    expect(entry).toContain("<Sparkles");
    expect(entry).toContain("{AUTO_ASSIGN_LABEL}…");
  });

  it("ouverture : le clic ouvre la modale (store) ; la page la monte", () => {
    autoAssignUi.close();
    expect(autoAssignUi.opened).toBe(false);
    autoAssignUi.open();
    expect(autoAssignUi.opened).toBe(true);
    autoAssignUi.close();
    expect(autoAssignUi.opened).toBe(false);
    expect(bar).toMatch(/function openAutoAssignModal\(\)[\s\S]*?autoAssignUi\.open\(\)/);
    expect(code(src("/routes/+page.svelte"))).toMatch(/\{#if autoAssignUi\.opened\}\s*<AutoAssignmentModal/);
  });
});

describe("Changement de mode (immédiat, sans logique dupliquée)", () => {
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

  it.each(MODES)("choisir « %s » : assignMode suit, presets réappliqués, les choix de la modale suivent", (mode) => {
    encoder.setAssignMode(mode === "none" ? "profiles" : "none");
    const spy = vi.spyOn(filesStore, "reapplyAutoPresets");
    encoder.setAssignMode(mode);
    expect(encoder.assignMode).toBe(mode);
    expect(spy).toHaveBeenCalled();
    expect(buildAssignChoices(encoder.assignMode).find((c) => c.checked)?.mode).toBe(mode);
  });

  it("la modale n'a pas de bouton Enregistrer et n'appelle que setAssignMode (pas de réapplication à elle)", () => {
    const m = code(src("/ui/modals/AutoAssignmentModal.svelte"));
    expect(m).toContain("encoder.setAssignMode(m)");
    expect(m).not.toMatch(/reapplyAutoPresets|Enregistrer/);
    expect(m).toContain("Fermer");
  });
});

describe("Lien vers Préréglages", () => {
  function port(current: { id: WindowId } | null) {
    const p: WindowsPort = {
      current,
      requestClose: vi.fn(async () => true),
      open: vi.fn(async (_req: WindowRequest) => true),
    };
    return p;
  }

  it.each(MODES)("mode %s : ancre de la section correspondante", (mode) => {
    expect(detailAnchor(mode)).toBe(mode === "none" ? AUTO_ASSIGN_LABEL : AUTO_ASSIGN_ANCHORS[mode]);
  });

  it.each(MODES)("mode %s : openPresetsSection ouvre encoding-presets sur cette ancre", async (mode) => {
    const p = port(null);
    expect(await openPresetsSection(p, detailAnchor(mode))).toBe(true);
    expect(p.open).toHaveBeenCalledWith({ id: PRESETS_WINDOW, anchor: detailAnchor(mode) });
  });

  it("les 3 ancres mènent à la vue Attribution ; une ancre de la liste ou de l'éditeur, non", () => {
    for (const m of MODES) expect(isAutoViewAnchor(detailAnchor(m))).toBe(true);
    expect(isAutoViewAnchor("Mode vidéo")).toBe(false);
    expect(isAutoViewAnchor(undefined)).toBe(false);
  });

  it("windows.open(encoding-presets, ancre d'attribution) demande la vue Attribution — pas pour une autre ancre", async () => {
    windows.close();
    presetsAutoRequest.pending = false;
    presetsEditorRequest.pending = false;
    await windows.open({ id: "encoding-presets", anchor: "Mode vidéo" });
    expect(presetsAutoRequest.pending).toBe(false);
    await windows.open({ id: "encoding-presets", anchor: AUTO_ASSIGN_ANCHORS.rules });
    expect(presetsAutoRequest.pending).toBe(true);
    windows.close();
  });

  it("la modale se ferme AVANT d'ouvrir Préréglages ; PresetsTab affiche AutoAssignment sur demande", () => {
    const m = code(src("/ui/modals/AutoAssignmentModal.svelte"));
    expect(m).toMatch(/onclose\(\);\s*await openPresetsSection\(windows, anchor\)/);
    const t = code(src("/ui/encoding/PresetsTab.svelte"));
    expect(t).toContain("<AutoAssignment />");
    expect(t).toContain("presetsAutoRequest");
  });
});
