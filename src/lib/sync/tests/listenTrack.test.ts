import { describe, expect, it } from "vitest";
import { listenTrackFor, rememberListenTrack } from "../listenTrack";

describe("listenTrack", () => {
  it("revient à la première piste par défaut", () => {
    expect(listenTrackFor("a.mkv", 3)).toBe(0);
  });
  it("mémorise le rang par fichier", () => {
    rememberListenTrack("b.mkv", 2);
    expect(listenTrackFor("b.mkv", 3)).toBe(2);
    expect(listenTrackFor("c.mkv", 3)).toBe(0);
  });
  it("ignore un rang hors des pistes du fichier", () => {
    rememberListenTrack("d.mkv", 4);
    expect(listenTrackFor("d.mkv", 2)).toBe(0);
  });
  it("oublie le choix quand on revient à la première piste", () => {
    rememberListenTrack("e.mkv", 1);
    rememberListenTrack("e.mkv", 0);
    expect(listenTrackFor("e.mkv", 3)).toBe(0);
  });
});
