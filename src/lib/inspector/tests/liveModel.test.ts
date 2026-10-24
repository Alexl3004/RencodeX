import { describe, it, expect } from "vitest";
import { liveCommand, liveProgress, lockedNote } from "#lib/inspector/liveModel";
import type { AppFile, ProgressEvent } from "#lib/stores/types";

const file = (status: string, over: Partial<AppFile> = {}) =>
  ({ status, filename: "Dune.mkv", path: "D:\\Films\\Dune.mkv", ...over }) as unknown as AppFile;
const prog = (over: Partial<ProgressEvent> = {}): ProgressEvent => ({
  file_index: 0, file_total: 1, file_name: "Dune.mkv", percent: 42.4, speed: 2.5, remaining_file: 90, remaining_total: 90, ...over,
});

describe("liveProgress", () => {
  it("fichier en cours + événement correspondant → progression", () => {
    expect(liveProgress(file("encoding"), prog())).toEqual({
      percent: 42.4, speedKnown: true, speed: 2.5, remainingFile: 90, remainingTotal: null, position: null,
    });
  });
  it("rapprochement par fin de chemin", () => {
    expect(liveProgress(file("encoding"), prog({ file_name: "Films\\Dune.mkv" }))).not.toBeNull();
  });
  it("autre fichier, autre statut, pas d'événement → null", () => {
    expect(liveProgress(file("encoding"), prog({ file_name: "Autre.mkv" }))).toBeNull();
    expect(liveProgress(file("queued"), prog())).toBeNull();
    expect(liveProgress(file("done"), prog())).toBeNull();
    expect(liveProgress(file("encoding"), null)).toBeNull();
    expect(liveProgress(null, prog())).toBeNull();
  });
  it("vitesse inconnue → pas de temps restant", () => {
    const r = liveProgress(file("encoding"), prog({ speed: 0 }))!;
    expect(r.speedKnown).toBe(false);
    expect(r.remainingFile).toBeNull();
  });
  it("lot : position et temps restant du lot", () => {
    const r = liveProgress(file("encoding"), prog({ file_index: 1, file_total: 5, remaining_total: 600 }))!;
    expect(r.position).toBe("2 / 5");
    expect(r.remainingTotal).toBe(600);
  });
  it("pourcentage borné", () => {
    expect(liveProgress(file("encoding"), prog({ percent: 140 }))!.percent).toBe(100);
    expect(liveProgress(file("encoding"), prog({ percent: -3 }))!.percent).toBe(0);
    expect(liveProgress(file("encoding"), prog({ percent: NaN }))!.percent).toBe(0);
  });
});

describe("liveCommand", () => {
  it("seulement en cours d'encodage avec une commande connue", () => {
    expect(liveCommand(file("encoding"), "ffmpeg -i a")).toBe("ffmpeg -i a");
    expect(liveCommand(file("encoding"), null)).toBeNull();
    expect(liveCommand(file("ready"), "ffmpeg -i a")).toBeNull();
    expect(liveCommand(null, "ffmpeg -i a")).toBeNull();
  });
});

describe("lockedNote", () => {
  it("en cours / en file → message ; sinon null", () => {
    expect(lockedNote("encoding")).toMatch(/encodage/);
    expect(lockedNote("queued")).toMatch(/file d'attente/);
    for (const s of ["ready", "done", "error", "pending", "cancelled", undefined] as const) expect(lockedNote(s)).toBeNull();
  });
});
