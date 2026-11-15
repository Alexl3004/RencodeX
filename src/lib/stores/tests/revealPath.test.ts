import { describe, it, expect, vi, beforeEach } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

import { isOpenClick, revealPath } from "#lib/revealPath";

beforeEach(() => { invoke.mockReset(); });

describe("isOpenClick", () => {
  it("isOpenClick", () => {
    const resetBeforeTest = () => {
      invoke.mockReset();
    };
    // clic gauche + Ctrl (ou Cmd)
    {
      resetBeforeTest();
      expect(isOpenClick({ button: 0, ctrlKey: true, metaKey: false })).toBe(true);
      expect(isOpenClick({ button: 0, ctrlKey: false, metaKey: true })).toBe(true);
    }
    // clic simple, autre bouton : non
    {
      resetBeforeTest();
      expect(isOpenClick({ button: 0, ctrlKey: false, metaKey: false })).toBe(false);
      expect(isOpenClick({ button: 2, ctrlKey: true, metaKey: false })).toBe(false);
    }
  });
});

describe("revealPath", () => {
  it("revealPath", async () => {
    const resetBeforeTest = () => {
      invoke.mockReset();
    };
    // ouvre le chemin nettoyé via reveal_in_explorer
    {
      resetBeforeTest();
      invoke.mockResolvedValue(undefined);
      expect(await revealPath("  D:\\Médias\\Séries  ")).toBe(true);
      expect(invoke).toHaveBeenCalledWith("reveal_in_explorer", { path: "D:\\Médias\\Séries" });
    }
    // chemin vide : rien n'est appelé
    {
      resetBeforeTest();
      expect(await revealPath("   ")).toBe(false);
      expect(invoke).not.toHaveBeenCalled();
    }
    // échec : renvoie false sans lever d'exception
    {
      resetBeforeTest();
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      invoke.mockRejectedValue(new Error("boom"));
      expect(await revealPath("D:\\x")).toBe(false);
      err.mockRestore();
    }
  });
});
