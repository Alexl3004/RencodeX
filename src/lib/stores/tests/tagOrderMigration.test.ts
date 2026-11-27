import { describe, it, expect } from "vitest";
import {
  DEFAULT_TAG_ORDER, DEFAULT_TEMPLATES, buildOutputName, buildOutputNameFromTemplate, templateHasVar, templatesFromTagOrder,
  withTmdbIdVar,
} from "../naming";
import { computeFileOutputName } from "../files/outputName";
import { prefs } from "../prefs/prefs.store.svelte";
import { createPrefsState } from "../prefs/prefsState.svelte";
import { applyLoadedPrefs, snapshotPrefs } from "../prefs/serialization.svelte";
import type { CleanedName, StreamInfo, TagId } from "../types";

// L'« Ordre des tags » a disparu : le nom vient toujours du gabarit du type de fichier. Une config qui utilisait
// l'ordre des tags est convertie une fois en gabarits donnant exactement les mêmes noms.

function cleaned(overrides: Partial<CleanedName> = {}): CleanedName {
  return {
    title: "Severance", year: "2022", season_episode: "S02E03", edition: "", resolution: "1080p",
    source: "WEB-DL", hdr: "", provider: "ATVP", audio_tags: "", suggested: "", ...overrides,
  };
}
const streams: StreamInfo[] = [
  { index: 0, codec_type: "video", codec_name: "hevc", language: "und", width: 1920, height: 1080 },
  { index: 1, codec_type: "audio", codec_name: "eac3", language: "fre", channels: 6 },
];

describe("templatesFromTagOrder", () => {
  it("donne les mêmes noms que l'ancien ordre des tags", () => {
    const order: TagId[] = ["title", "se", "year", "resolution", "audio", "source", "provider", "codec", "team"];
    const disabled = new Set<TagId>(["provider"]);
    const tpl = templatesFromTagOrder(order, disabled);
    const opts = { disabledTags: disabled, tagSeparator: "." as const };
    for (const c of [cleaned(), cleaned({ season_episode: "" })]) {
      const before = buildOutputName(c, "MULTI", "S01E01", "EAC3", order, "TEAM", opts);
      const tplOf = c.season_episode ? tpl.series : tpl.movie;
      expect(buildOutputNameFromTemplate(tplOf, c, "MULTI", "S01E01", "EAC3", "TEAM", opts)).toBe(before);
    }
  });

  it("ID TMDB repris seulement s'il était ajouté au nom ; film sans S/E ; anime = série", () => {
    expect(templateHasVar(templatesFromTagOrder(DEFAULT_TAG_ORDER).series, "tmdbid")).toBe(false);
    const withId = templatesFromTagOrder(DEFAULT_TAG_ORDER, new Set(), true);
    expect(withId.series.startsWith("{title} {year} {tmdbid} {se}")).toBe(true);
    expect(withId.movie).not.toContain("{se}");
    expect(withId.anime).toBe(withId.series);
  });

  it("tous les tags désactivés : le titre reste", () => {
    expect(templatesFromTagOrder(["title"], new Set<TagId>(["title"])).movie).toBe("{title}");
  });
});

describe("conversion au chargement de la config", () => {
  it("ancien mode tags : gabarits tirés de l'ordre, puis marqué converti", () => {
    const st = createPrefsState();
    applyLoadedPrefs(st, { ...snapshotPrefs(createPrefsState()), use_template: false, tag_order: ["se", "title", "codec"], disabled_tags: [] } as never);
    expect(st.namingTemplates.series.startsWith("{se} {title} {codec}")).toBe(true);
    expect(st.useTemplate).toBe(true);
    expect(snapshotPrefs(st).use_template).toBe(true);
  });

  it("déjà en modèle libre : gabarits gardés tels quels", () => {
    const st = createPrefsState();
    const mine = { movie: "{title} ({year})", series: "{title} {se}", anime: "{title} - {se}" };
    applyLoadedPrefs(st, { ...snapshotPrefs(createPrefsState()), use_template: true, naming_templates: mine } as never);
    expect(st.namingTemplates).toEqual(mine);
  });
});

describe("computeFileOutputName : gabarit du type", () => {
  const p = { ...prefs, settingsFor: prefs.settingsFor, namingTemplates: { movie: "{title} FILM", series: "{title} {se} SERIE", anime: "{title} {se} ANIME" } };
  const base = { selAudio: new Set(["fre"]), selSubs: new Set<string>(), streams };

  it("type fourni : son gabarit", () => {
    expect(computeFileOutputName(p, { ...base, cleaned: cleaned(), kind: "anime" })).toBe("Severance S02E03 ANIME");
    expect(computeFileOutputName(p, { ...base, cleaned: cleaned(), kind: "series" })).toBe("Severance S02E03 SERIE");
  });

  it("sans type : film sans S/E, série avec", () => {
    expect(computeFileOutputName(p, { ...base, cleaned: cleaned({ season_episode: "" }) })).toBe("Severance FILM");
    expect(computeFileOutputName(p, { ...base, cleaned: cleaned() })).toBe("Severance S02E03 SERIE");
  });

  it("variables propres au gabarit : canaux et conteneur", () => {
    const q = { ...p, namingTemplates: { ...DEFAULT_TEMPLATES, movie: "{title} {channels} {container}" } };
    expect(computeFileOutputName(q, { ...base, cleaned: cleaned({ season_episode: "" }), outputExt: ".mp4" })).toBe("Severance 5.1 MP4");
  });
});

describe("withTmdbIdVar", () => {
  it("ajoute après l'année, sinon après le titre ; retire partout", () => {
    expect(withTmdbIdVar("{title} {year} {se}", true)).toBe("{title} {year} {tmdbid} {se}");
    expect(withTmdbIdVar("{title:upper} {se}", true)).toBe("{title:upper} {tmdbid} {se}");
    expect(withTmdbIdVar("{se}", true)).toBe("{tmdbid} {se}");
    expect(withTmdbIdVar("{title} {tmdbid} {se}", false)).toBe("{title} {se}");
    const same = "{title} {tmdbid}";
    expect(withTmdbIdVar(same, true)).toBe(same);
  });
});
