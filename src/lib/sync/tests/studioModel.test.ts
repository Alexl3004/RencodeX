import { describe, expect, it } from "vitest";
import { defaultTab, entryKeyOf, requestForTab, studioTabOf, tabEntries } from "../studioModel";
import type { SyncEntry } from "#lib/inspector/syncEntries";

const P = "D:/v/film.mkv";
const audio = (i: number): SyncEntry => ({ key: `audio:${i}`, kind: "audio", label: `Audio ${i}`, delayMs: 0, request: { kind: "audio", path: P, streamIndex: i } });
const sub = (i: number): SyncEntry => ({ key: `subtitle:${i}`, kind: "subtitle", label: `Sous-titre ${i}`, delayMs: 0, request: { kind: "subtitle", path: P, streamIndex: i } });
const ext = (p: string): SyncEntry => ({ key: `external:${p}`, kind: "subtitle", label: `Externe ${p}`, delayMs: 0, request: { kind: "external", path: P, externalPath: p } });

describe("studioModel", () => {
  it("range chaque calage sous son onglet", () => {
    expect(studioTabOf({ kind: "audio", path: P, streamIndex: 1 })).toBe("audio");
    expect(studioTabOf({ kind: "subtitle", path: P, streamIndex: 2 })).toBe("subtitle");
    expect(studioTabOf({ kind: "external", path: P, externalPath: "a.srt" })).toBe("subtitle");
    expect(studioTabOf({ kind: "download", path: P, result: null, srtPath: "b.srt" })).toBe("add");
    expect(studioTabOf({ kind: "add", path: P })).toBe("add");
    expect(studioTabOf({ kind: "player", path: P })).toBeNull();
  });

  it("filtre les pistes par onglet", () => {
    const all = [audio(1), sub(2), ext("a.srt")];
    expect(tabEntries(all, "audio").map((e) => e.key)).toEqual(["audio:1"]);
    expect(tabEntries(all, "subtitle").map((e) => e.key)).toEqual(["subtitle:2", "external:a.srt"]);
    expect(tabEntries(all, "add")).toEqual([]);
  });

  it("retrouve la clé de liste d'un calage", () => {
    expect(entryKeyOf({ kind: "audio", path: P, streamIndex: 3 })).toBe("audio:3");
    expect(entryKeyOf({ kind: "external", path: P, externalPath: "a.srt" })).toBe("external:a.srt");
    expect(entryKeyOf({ kind: "add", path: P })).toBeNull();
  });

  it("rouvre le dernier calage de l'onglet, sinon sa première piste", () => {
    const all = [audio(1), audio(2), sub(3)];
    expect(requestForTab(P, "audio", all)).toEqual(audio(1).request);
    expect(requestForTab(P, "audio", all, audio(2).request)).toEqual(audio(2).request);
    // dernier calage disparu (piste retirée) : première piste
    expect(requestForTab(P, "subtitle", [sub(3)], ext("gone.srt").request)).toEqual(sub(3).request);
    // onglet sans piste
    expect(requestForTab(P, "audio", [sub(3)])).toBeNull();
  });

  it("onglet Ajouter : la recherche, ou l'aperçu en cours", () => {
    expect(requestForTab(P, "add", [])).toEqual({ kind: "add", path: P });
    const dl = { kind: "download" as const, path: P, result: null, srtPath: "c.srt" };
    expect(requestForTab(P, "add", [], dl)).toEqual(dl);
  });

  it("choisit l'onglet par défaut", () => {
    expect(defaultTab([audio(1), sub(2)])).toBe("subtitle");
    expect(defaultTab([audio(1)])).toBe("audio");
    expect(defaultTab([])).toBe("add");
  });
});
