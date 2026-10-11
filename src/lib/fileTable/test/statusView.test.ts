import { describe, it, expect } from "vitest";
import { getStatusLabel, getStatusTone, getSubExtractStatus } from "../statusView";
import { makeFile } from "./helpers";

describe("getStatusLabel / getStatusTone", () => {
  it("libellés de base", () => {
    expect(getStatusLabel("ready", false, false)).toBe("Prêt");
    expect(getStatusLabel("ready", false, true)).toBe("En file");
    expect(getStatusLabel("done", false, false)).toBe("Terminé");
    expect(getStatusLabel("error", false, false)).toBe("Erreur");
  });
  it("« En pause » pour encoding/queued quand l'encodage est en pause", () => {
    expect(getStatusLabel("encoding", true, false)).toBe("En pause");
    expect(getStatusLabel("queued", true, false)).toBe("En pause");
    expect(getStatusLabel("encoding", false, false)).toBe("En cours");
  });
  it("tons", () => {
    expect(getStatusTone("encoding", false, false)).toBe("accent");
    expect(getStatusTone("encoding", true, false)).toBe("warn");
    expect(getStatusTone("ready", false, true)).toBe("muted");
    expect(getStatusTone("ready", false, false)).toBe("success");
    expect(getStatusTone("error", false, false)).toBe("danger");
  });
});

describe("getSubExtractStatus", () => {
  it("done / error / autre", () => {
    expect(getSubExtractStatus(makeFile({ sub_extract_status: "done" })).label).toBe("Extraits");
    expect(getSubExtractStatus(makeFile({ sub_extract_status: "error" })).label).toBe("Erreur extraction");
    expect(getSubExtractStatus(makeFile({ sub_extract_status: "none" })).label).toBe("");
    expect(getSubExtractStatus(makeFile({ sub_extract_status: "paused" })).label).toBe("Extraction en pause");
  });
});
