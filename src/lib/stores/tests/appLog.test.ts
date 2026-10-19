import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { appLog, appLogFail, setAppLogSink } from "../app/appLog";

describe("appLog", () => {
  afterEach(() => { setAppLogSink(null); vi.restoreAllMocks(); });

  it("transmet message, niveau et détail au puits branché", () => {
    const sink = vi.fn();
    setAppLogSink(sink);
    appLog("Chemin copié", "info");
    appLog("Rapport exporté", "success", "détail");
    expect(sink).toHaveBeenNthCalledWith(1, "Chemin copié", "info", undefined);
    expect(sink).toHaveBeenNthCalledWith(2, "Rapport exporté", "success", "détail");
  });

  it("niveau « info » par défaut", () => {
    const sink = vi.fn();
    setAppLogSink(sink);
    appLog("x");
    expect(sink).toHaveBeenCalledWith("x", "info", undefined);
  });

  it("sans puits : warn et error vont à la console, info reste silencieuse", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    appLog("a", "info");
    appLog("b", "warn");
    appLog("c", "error");
    expect(warn).toHaveBeenCalledOnce();
    expect(err).toHaveBeenCalledOnce();
  });
});

describe("appLogFail", () => {
  beforeEach(() => setAppLogSink(null));
  afterEach(() => setAppLogSink(null));

  it("écrit « titre : cause → action » en erreur et renvoie le texte d'origine", () => {
    const sink = vi.fn();
    setAppLogSink(sink);
    const raw = appLogFail("Access is denied. (os error 5)", "Export impossible");
    expect(raw).toBe("Access is denied. (os error 5)");
    const [msg, level, detail] = sink.mock.calls[0];
    expect(level).toBe("error");
    expect(msg).toContain("Export impossible : Accès refusé");
    expect(msg).toContain(" → ");
    expect(msg).not.toContain("\n");
    expect(detail).toBe("Access is denied. (os error 5)");
  });

  it("cause inconnue : le texte brut sert de message, sans détail redondant", () => {
    const sink = vi.fn();
    setAppLogSink(sink);
    appLogFail(new Error("boum"), "Copie impossible");
    expect(sink).toHaveBeenCalledWith("Copie impossible : boum", "error", undefined);
  });
});
