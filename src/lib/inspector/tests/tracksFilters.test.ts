import { describe, it, expect } from "vitest";
import { applyFilterAndSort, defaultSort, emptyFilter, filterTracks, outputSort, sortTracks } from "#lib/inspector/tracksFilters";
import { deriveTrackViews, deriveTracksForFile, type TrackView } from "#lib/inspector/tracksModel";
import { ctxOf, withEdits } from "./tracksFixtures";

// Fixture : 0 vidéo und · 1 audio jpn · 2 audio fre · 3 sous-titre fre · 4 sous-titre eng.
// Piste 4 (eng) non incluse (langue non cochée) ; piste 0 vidéo « und » → avertissement.
const views = (over = {}): TrackView[] => {
  const ctx = ctxOf(over);
  return deriveTrackViews(ctx, deriveTracksForFile(ctx));
};
const ids = (l: TrackView[]) => l.map((t) => t.index);
const mk = (index: number, over: Partial<TrackView> = {}): TrackView => ({ ...views()[0], index, ...over });

describe("fixture", () => {
  it("5 pistes, la sous-titre eng est hors sortie", () => {
    const v = views();
    expect(ids(v)).toEqual([0, 1, 2, 3, 4]);
    expect(v[4].included).toBe(false);
    expect(v[0].kind).toBe("video");
  });
});

describe("filterTracks", () => {
  it("filterTracks", () => {
    // filtre vide : tout passe, sans muter ni renvoyer la même référence
    {
      const v = views();
      const out = filterTracks(v, emptyFilter());
      expect(ids(out)).toEqual([0, 1, 2, 3, 4]);
      expect(out).not.toBe(v);
    }
    // kinds vide ≡ absent : la vidéo passe
    {
      expect(ids(filterTracks(views(), { kinds: [] }))).toEqual([0, 1, 2, 3, 4]);
    }
    // kinds défini : la vidéo est exclue
    {
      expect(ids(filterTracks(views(), { kinds: ["audio"] }))).toEqual([1, 2]);
      expect(ids(filterTracks(views(), { kinds: ["subtitle"] }))).toEqual([3, 4]);
      expect(ids(filterTracks(views(), { kinds: ["audio", "subtitle"] }))).toEqual([1, 2, 3, 4]);
    }
    // langs : une ou plusieurs langues, vidéo comprise
    {
      expect(ids(filterTracks(views(), { langs: ["fre"] }))).toEqual([2, 3]);
      expect(ids(filterTracks(views(), { langs: ["jpn", "eng"] }))).toEqual([1, 4]);
      expect(ids(filterTracks(views(), { langs: ["und"] }))).toEqual([0]);
    }
    // langs : vide ≡ « und », casse ignorée, liste vide = pas de filtre
    {
      expect(ids(filterTracks([mk(7, { lang: "" }), mk(8, { lang: "fre" })], { langs: ["und"] }))).toEqual([7]);
      expect(ids(filterTracks(views(), { langs: ["FRE"] }))).toEqual([2, 3]);
      expect(ids(filterTracks(views(), { langs: [] }))).toEqual([0, 1, 2, 3, 4]);
    }
    // warningsOnly
    {
      const v = views();
      expect(ids(filterTracks(v, { warningsOnly: true }))).toEqual(ids(v.filter((t) => t.warned)));
      expect(ids(filterTracks([mk(1, { warned: true }), mk(2, { warned: false })], { warningsOnly: true }))).toEqual([1]);
    }
    // includedOnly : la vidéo reste, les pistes hors sortie partent
    {
      expect(ids(filterTracks(views(), { includedOnly: true }))).toEqual([0, 1, 2, 3]);
    }
    // includedOnly : tient compte d'une case décochée à la main
    {
      const ctx = ctxOf({ edits: withEdits({ edits: { "2": { included: false } } }) });
      const v = deriveTrackViews(ctx, deriveTracksForFile(ctx));
      expect(ids(filterTracks(v, { includedOnly: true }))).toEqual([0, 1, 3]);
    }
    // combiné (ET)
    {
      expect(ids(filterTracks(views(), { kinds: ["subtitle"], includedOnly: true }))).toEqual([3]);
      expect(ids(filterTracks(views(), { kinds: ["audio", "subtitle"], langs: ["fre"], includedOnly: true }))).toEqual([2, 3]);
      expect(ids(filterTracks(views(), { kinds: ["audio"], langs: ["eng"] }))).toEqual([]);
    }
    // ne modifie pas l'entrée
    {
      const v = views();
      const snap = JSON.stringify(v);
      filterTracks(v, { kinds: ["audio"], includedOnly: true });
      expect(JSON.stringify(v)).toBe(snap);
    }
  });
});

describe("sortTracks", () => {
  it("sortTracks", () => {
    // défaut : id croissant
    {
      expect(defaultSort()).toEqual({ key: "id", direction: "asc" });
      expect(ids(sortTracks([mk(3), mk(1), mk(2)], defaultSort()))).toEqual([1, 2, 3]);
    }
    // id desc
    {
      expect(ids(sortTracks(views(), { key: "id", direction: "desc" }))).toEqual([4, 3, 2, 1, 0]);
    }
    // kind : vidéo, audio, sous-titre (asc) et inverse (desc), stable à l'intérieur d'un type
    {
      const shuffled = [mk(4, { kind: "subtitle" }), mk(1, { kind: "audio" }), mk(0, { kind: "video" }), mk(3, { kind: "subtitle" }), mk(2, { kind: "audio" })];
      expect(ids(sortTracks(shuffled, { key: "kind", direction: "asc" }))).toEqual([0, 1, 2, 4, 3]);
      expect(ids(sortTracks(shuffled, { key: "kind", direction: "desc" }))).toEqual([4, 3, 1, 2, 0]);
    }
    // lang : par libellé affiché, insensible à la casse et aux accents
    {
      const l = [mk(1, { langLabel: "Français" }), mk(2, { langLabel: "anglais" }), mk(3, { langLabel: "Éspagnol" }), mk(4, { langLabel: "Japonais" })];
      expect(ids(sortTracks(l, { key: "lang", direction: "asc" }))).toEqual([2, 3, 1, 4]);
      expect(ids(sortTracks(l, { key: "lang", direction: "desc" }))).toEqual([4, 1, 3, 2]);
    }
    // lang : sans libellé, retombe sur le code
    {
      const l = [mk(1, { langLabel: "", lang: "jpn" }), mk(2, { langLabel: "", lang: "eng" })];
      expect(ids(sortTracks(l, { key: "lang", direction: "asc" }))).toEqual([2, 1]);
    }
    // title : insensible à la casse, chiffres dans l'ordre numérique
    {
      const l = [mk(1, { title: "b" }), mk(2, { title: "A" }), mk(3, { title: "Piste 10" }), mk(4, { title: "piste 2" })];
      expect(ids(sortTracks(l, { key: "title", direction: "asc" }))).toEqual([2, 1, 4, 3]);
      expect(ids(sortTracks(l, { key: "title", direction: "desc" }))).toEqual([3, 4, 1, 2]);
    }
    // title : les titres vides passent en premier en ascendant
    {
      const l = [mk(1, { title: "x" }), mk(2, { title: "" })];
      expect(ids(sortTracks(l, { key: "title", direction: "asc" }))).toEqual([2, 1]);
    }
    // stable sur valeur égale, en asc comme en desc
    {
      const l = [mk(5, { title: "same" }), mk(2, { title: "same" }), mk(9, { title: "same" })];
      expect(ids(sortTracks(l, { key: "title", direction: "asc" }))).toEqual([5, 2, 9]);
      expect(ids(sortTracks(l, { key: "title", direction: "desc" }))).toEqual([5, 2, 9]);
      expect(ids(sortTracks(l, { key: "lang", direction: "desc" }))).toEqual([5, 2, 9]);
    }
    // renvoie une copie, l'entrée n'est pas modifiée
    {
      const l = [mk(3), mk(1), mk(2)];
      const out = sortTracks(l, defaultSort());
      expect(out).not.toBe(l);
      expect(ids(l)).toEqual([3, 1, 2]);
    }
  });
});

describe("applyFilterAndSort", () => {
  it("applyFilterAndSort", () => {
    // filtre puis trie
    {
      expect(ids(applyFilterAndSort(views(), { includedOnly: true, kinds: ["audio", "subtitle"] }, { key: "id", direction: "desc" }))).toEqual([3, 2, 1]);
    }
    // filtre vide + tri par défaut = ordre d'origine
    {
      expect(ids(applyFilterAndSort(views(), emptyFilter(), defaultSort()))).toEqual([0, 1, 2, 3, 4]);
    }
  });
});

describe("outputSort", () => {
  it("garde l'ordre voulu au sein d'un type (vidéo, audio, sous-titres)", () => {
    const l = [mk(0, { kind: "video" }), mk(2, { kind: "audio" }), mk(1, { kind: "audio" }), mk(4, { kind: "subtitle" }), mk(3, { kind: "subtitle" })];
    expect(ids(sortTracks(l, outputSort()))).toEqual([0, 2, 1, 4, 3]);
  });
});
