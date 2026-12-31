import { describe, expect, it, vi } from "vitest";
import { frenchOverview, sameWork, wholeWork, type AnimeWork } from "#lib/stores/app/frenchOverview";
import { anilistWork } from "#lib/stores/app/releaseSheetModel";
import type { TmdbPreview } from "#lib/stores/files/remoteKind";

const tmdb = (original_title: string, year: number | null, over: { overview?: string; animation?: boolean } = {}): TmdbPreview => ({
  remote: {
    provider: "tmdb", provider_id: 1, media_type: "tv", title: "Titre", year, is_animation: over.animation ?? true, original_language: "ja",
    origin_country: ["JP"], confidence: "exact", from_cache: false, fetched_at: null, stale: false,
  },
  original_title, overview: over.overview ?? "Résumé français", poster_url: null, seasons: null, episodes: null,
});
const work = (native: string, year: number | null = 2026): AnimeWork => ({ native, year, movie: false });

describe("résumé français : œuvre entière", () => {
  it.each([
    ["ブラッククローバー 第2期", "ブラッククローバー"],
    ["夜桜さんちの大作戦 第2期 第2クール", "夜桜さんちの大作戦"],
    ["千歳くんはラムネ瓶のなか 2クール", "千歳くんはラムネ瓶のなか"],
    ["佐々木とピーちゃん シーズン２", "佐々木とピーちゃん"],
    ["探偵はもう、死んでいる。Season2", "探偵はもう、死んでいる。"],
    ["冰剣の魔術師が世界を統べるⅡ", "冰剣の魔術師が世界を統べる"],
    ["ダイヤのA actⅡ -Second Season- 第2クール", "ダイヤのA actII"],
    ["ツイステッドワンダーランド シーズン2「エピソード オブ サバナクロー」", "ツイステッドワンダーランド"],
  ])("« %s » est une suite", (native, title) => expect(wholeWork(native)).toEqual({ title, laterSeason: true }));

  it.each([
    ["魔法騎士レイアース (2026)", "魔法騎士レイアース"],
    ["名探偵コナン", "名探偵コナン"],
    ["彼方から", "彼方から"],
    ["BEYBLADE X", "BEYBLADE X"],
  ])("« %s » n'en est pas une", (native, title) => expect(wholeWork(native)).toEqual({ title, laterSeason: false }));
});

describe("résumé français : bonne œuvre", () => {
  it("reconnaît le même titre d'origine, à la ponctuation près", () => {
    const right = tmdb("魔術を極めて旅に出た転生エルフ 持て余した寿命で生ける伝説となる", 2026);
    expect(sameWork(work("魔術を極めて旅に出た転生エルフ、持て余した寿命で生ける伝説となる"), [tmdb("転生エルフ", 2026), right])).toBe(right);
  });

  it("écarte un titre proche, un remake, un film réel et le doute", () => {
    expect(sameWork(work("ドラゴンボール超 ビルス"), [tmdb("ドラゴンボール超", 2015)])).toBeNull();
    const old = tmdb("魔法騎士レイアース", 1994);
    const remake = tmdb("魔法騎士レイアース", 2026);
    expect(sameWork(work("魔法騎士レイアース (2026)"), [old])).toBeNull();
    expect(sameWork(work("魔法騎士レイアース (2026)"), [old, remake])).toBe(remake);
    expect(sameWork(work("ブレス"), [tmdb("ブレス", 2026, { animation: false })])).toBeNull();
    expect(sameWork(work("ブレス"), [tmdb("ブレス", 2026), tmdb("ブレス", 2025)])).toBeNull();
    expect(sameWork(work("ブレス"), [tmdb("ブレス", null)])).toBeNull();
    expect(sameWork(work("ブレス", null), [tmdb("ブレス", 2026)])).toBeNull();
  });

  it("rattache une suite à son œuvre, jamais à une œuvre plus récente", () => {
    const show = tmdb("ブラッククローバー", 2017);
    expect(sameWork(work("ブラッククローバー 第2期"), [show])).toBe(show);
    expect(sameWork(work("ブラッククローバー 第2期"), [tmdb("ブラッククローバー", 2027)])).toBeNull();
  });
});

describe("résumé français : lecture", () => {
  it("cherche l'œuvre entière et rend son résumé", async () => {
    const search = vi.fn(async () => [tmdb("ブラッククローバー", 2017)]);
    expect(await frenchOverview(work("ブラッククローバー 第2期"), search)).toBe("Résumé français");
    expect(search).toHaveBeenCalledWith("ブラッククローバー", "tv");
    await frenchOverview({ ...work("ブレス"), movie: true }, search);
    expect(search).toHaveBeenLastCalledWith("ブレス", "movie");
  });

  it("laisse la place à AniList : pas de traduction, pas de clé, TMDB trop lent", async () => {
    expect(await frenchOverview(work("ブレス"), async () => [tmdb("ブレス", 2026, { overview: " " })])).toBeNull();
    expect(await frenchOverview(work("ブレス"), async () => { throw new Error("clé absente"); })).toBeNull();
    expect(await frenchOverview(work("ブレス"), () => new Promise(() => {}), 5)).toBeNull();
  });

  it("lit le titre d'origine et l'année chez AniList", () => {
    const media = { title: { native: "ブレス" }, startDate: { year: 2026 }, seasonYear: 2027, format: "MOVIE" };
    expect(anilistWork({ data: { Media: media } })).toEqual({ native: "ブレス", year: 2026, movie: true });
    expect(anilistWork({ data: { Media: { title: {} } } })).toBeNull();
  });
});
