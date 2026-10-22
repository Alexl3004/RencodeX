import { beforeEach, describe, expect, it } from "vitest";
import { windows } from "../app/windows.svelte";
import { alertCount, logsButtonView } from "../app/logsModel";
import { searchNav } from "../app/paletteModel";
import { WINDOW_SHORTCUT_TARGETS, escapeTarget } from "../prefs/shortcutsModel";

beforeEach(() => windows.close());

describe("fenêtre Logs — trois chemins d'ouverture", () => {
  it("bouton : windows.open({ id: \"logs\" })", () => {
    windows.open({ id: "logs" });
    expect(windows.current?.id).toBe("logs");
    expect(windows.isOpen("logs")).toBe(true);
    expect(windows.pendingAnchor).toBeNull(); // pas d'ancre : rien à positionner
  });

  it("Ctrl+L (goto-logs) ouvre la même fenêtre", () => {
    expect(WINDOW_SHORTCUT_TARGETS["goto-logs"]).toEqual({ id: "logs" });
    windows.open({ ...WINDOW_SHORTCUT_TARGETS["goto-logs"] });
    expect(windows.current?.id).toBe("logs");
  });

  it("palette « Aller à Logs » : l'entrée vise la fenêtre Logs, sans section", () => {
    for (const q of ["logs", "journal", "console"]) {
      const e = searchNav(q).find((x) => x.target.id === "logs");
      expect(e, q).toBeDefined();
      expect(e!.target).toEqual({ id: "logs" });
      windows.close();
      windows.open({ ...e!.target });
      expect(windows.current?.id).toBe("logs");
    }
  });

  it("rouvrir Logs déjà ouverte ne remonte rien", () => {
    windows.open({ id: "logs" });
    const seq = windows.seq;
    windows.open({ id: "logs" });
    expect(windows.seq).toBe(seq);
    expect(windows.current?.id).toBe("logs");
  });
});

describe("fenêtre Logs — second id refusé et fermeture", () => {
  it("Logs ouverte : une section est refusée ; fermée, l'une et l'autre s'ouvrent à tour de rôle", async () => {
    windows.open({ id: "logs" });
    await expect(windows.open({ id: "settings-ffmpeg" })).resolves.toBe(false);
    expect(windows.isOpen("settings-ffmpeg")).toBe(false);
    expect(windows.current?.id).toBe("logs");
    await windows.requestClose("logs");
    await expect(windows.open({ id: "settings-ffmpeg" })).resolves.toBe(true);
    await expect(windows.open({ id: "logs" })).resolves.toBe(false);
    expect(windows.isOpen("logs")).toBe(false);
    expect(windows.isOpen("settings-ffmpeg")).toBe(true);
  });

  it("× / bouton (requestClose) ferme Logs ; fermer une autre fenêtre n'y touche pas", async () => {
    windows.open({ id: "logs" });
    await windows.requestClose("encoding-presets");
    expect(windows.isOpen("logs")).toBe(true);
    expect(await windows.requestClose("logs")).toBe(true);
    expect(windows.anyOpen).toBe(false);
  });

  it("Échap vise Logs quand rien ne la retient", () => {
    const ctx = { windowId: "logs" as const, capturing: false, paletteOpen: false, tourVisible: false, overlayOpen: false, editableFocused: false };
    expect(escapeTarget(ctx)).toBe("logs");
  });
});

describe("badge du bouton Logs", () => {
  const e = (level: string) => ({ level });

  it("absent sans log, ou avec seulement info / success", () => {
    expect(logsButtonView([]).showBadge).toBe(false);
    const v = logsButtonView([e("info"), e("success")]);
    expect(v.showBadge).toBe(false);
    expect(v.count).toBe(0);
    expect(v.ariaLabel).toBe("Logs");
  });

  it("présent dès qu'il y a une erreur ou un avertissement", () => {
    expect(logsButtonView([e("error")]).showBadge).toBe(true);
    expect(logsButtonView([e("warn")]).showBadge).toBe(true);
  });

  it("compte erreurs + avertissements uniquement, et le dit dans l'aria-label", () => {
    const logs = [e("info"), e("error"), e("warn"), e("success"), e("error")];
    expect(alertCount(logs)).toBe(3);
    expect(logsButtonView(logs)).toEqual({ showBadge: true, count: 3, ariaLabel: "Logs, 3 alertes" });
  });
});
