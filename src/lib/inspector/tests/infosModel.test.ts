import { describe, expect, it } from "vitest";
import type { AppFile, StreamExtra, StreamInfo } from "#lib/stores/types";
import {
  MAX_SHOWN_TRACKS, NO_VALUE, OVERVIEW_LABELS, audioCodecName, buildOverview, buildTracks, channelsLabel, detailRows,
  formatFileInfo, ghostOverview, ghostTracks, hiddenTrackCount, moreTracksLabel, subtitleCodecName, trackLanguageLabel,
  visibleTrackLines, type InfoContext,
} from "../infosModel";
import { EXTRAS, STREAMS, st } from "./tracksFixtures";

type Src = Pick<AppFile, "streams" | "stream_extras" | "fps" | "hdr_format">;
const src = (over: Partial<Src> = {}): Src => ({ streams: STREAMS, stream_extras: EXTRAS, fps: 23.976, hdr_format: "", ...over });
const manySubs = (n: number): StreamInfo[] =>
  Array.from({ length: n }, (_, i) => st(10 + i, "subtitle", "subrip", "fre", { title: "" }));

describe("libellés de pistes", () => {
  it("libellés de pistes", () => {
    // codecs audio / sous-titres
    {
      expect(audioCodecName("eac3")).toBe("E-AC3");
      expect(audioCodecName("pcm_s16le")).toBe("PCM");
      expect(audioCodecName("xyz")).toBe("XYZ");
      expect(audioCodecName(undefined)).toBe("?");
      expect(subtitleCodecName("hdmv_pgs_subtitle")).toBe("PGS");
      expect(subtitleCodecName("subrip")).toBe("SRT");
      expect(subtitleCodecName("")).toBe("?");
    }
    // langue : nom français, « Langue inconnue » pour und / vide
    {
      expect(trackLanguageLabel("fre")).toBe("Français");
      expect(trackLanguageLabel("und")).toBe("Langue inconnue");
      expect(trackLanguageLabel("")).toBe("Langue inconnue");
      expect(trackLanguageLabel(undefined)).toBe("Langue inconnue");
    }
    // canaux
    {
      expect(channelsLabel(6)).toBe("5.1");
      expect(channelsLabel(2)).toBe("2.0");
      expect(channelsLabel(12)).toBe("12 canaux");
      expect(channelsLabel(0)).toBe("");
      expect(channelsLabel(null)).toBe("");
    }
    // « + N autres pistes » : accord
    {
      expect(moreTracksLabel(1)).toBe("+ 1 autre piste");
      expect(moreTracksLabel(5)).toBe("+ 5 autres pistes");
    }
  });
});

describe("buildTracks — regroupement", () => {
  it("buildTracks — regroupement", () => {
    // Vidéo + Audio à gauche, Sous-titres à droite, ordre du fichier conservé
    {
      const t = buildTracks(src());
      expect(t.main.map((g) => g.kind)).toEqual(["video", "audio"]);
      expect(t.side.map((g) => g.kind)).toEqual(["subtitle"]);
      expect(t.main[1].lines.map((l) => l.index)).toEqual([1, 2]);
      expect(t.side[0].lines.map((l) => l.index)).toEqual([3, 4]);
    }
    // ligne vidéo : codec à gauche, résolution · fps · profondeur · HDR à droite
    {
      const extras: StreamExtra[] = [{ index: 0, bit_depth: 10 }];
      const v = buildTracks(src({ stream_extras: extras, hdr_format: "HDR10" })).main[0].lines[0];
      expect(v.left).toBe("HEVC (H.265)");
      expect(v.detail).toBe("1920×1080 · 23,976 fps · 10 bits · HDR10");
    }
    // ligne audio : langue · codec / canaux · débit
    {
      const extras: StreamExtra[] = [{ index: 1, channels: 6, bit_rate: 640_000 }];
      const a = buildTracks(src({ stream_extras: extras })).main[1].lines[0];
      expect(a.left).toBe("Japonais · AC3");
      expect(a.detail).toBe("5.1 · 640 kb/s");
      expect(a.title).toBe("Japonais · AC3 · 5.1 · 640 kb/s · « JP AC3 5.1 »");
    }
    // canaux : repli sur StreamInfo.channels sans extras
    {
      const a = buildTracks(src({ stream_extras: undefined })).main[1].lines[0];
      expect(a.detail).toBe("5.1");
    }
    // ligne sous-titre : drapeaux Défaut / Forcé / SDH
    {
      const extras: StreamExtra[] = [
        { index: 3, forced_flag: true },
        { index: 4, default_flag: true, hearing_impaired_flag: true },
      ];
      const [fr, en] = buildTracks(src({ stream_extras: extras })).side[0].lines;
      expect(fr.left).toBe("Français · SRT");
      expect(fr.detail).toBe("Forcé");
      expect(en.detail).toBe("Défaut · SDH");
    }
    // infobulle : le titre d'origine n'est pas répété s'il égale le texte affiché
    {
      const s = [st(3, "subtitle", "subrip", "fre", { title: "Français · SRT" })];
      const l = buildTracks(src({ streams: s, stream_extras: [] })).side[0].lines[0];
      expect(l.title).toBe("Français · SRT");
    }
    // sans flux vidéo : pas de groupe Vidéo
    {
      const t = buildTracks(src({ streams: STREAMS.filter((s) => s.codec_type !== "video") }));
      expect(t.main.map((g) => g.kind)).toEqual(["audio"]);
    }
    // groupes vides conservés (Audio, Sous-titres) avec leur libellé « aucun »
    {
      const t = buildTracks(src({ streams: [STREAMS[0]] }));
      expect(t.main[1]).toMatchObject({ kind: "audio", lines: [], emptyLabel: "Aucun audio" });
      expect(t.side[0]).toMatchObject({ kind: "subtitle", lines: [], emptyLabel: "Aucun sous-titre" });
    }
    // streams absents / vides → groupes vides, sans erreur
    {
      expect(() => buildTracks(src({ streams: undefined as unknown as StreamInfo[] }))).not.toThrow();
      expect(buildTracks(src({ streams: [] })).main.map((g) => g.kind)).toEqual(["audio"]);
    }
    // valeurs inconnues : pas de séparateur orphelin
    {
      const l = buildTracks(src({ streams: [st(0, "video", "hevc", "und")], fps: 0, stream_extras: [] })).main[0].lines[0];
      expect(l.detail).toBe("");
      expect(l.title).toBe("HEVC (H.265)");
    }
  });
});

describe("troncature « + N autres pistes »", () => {
  const group = (n: number) => buildTracks(src({ streams: manySubs(n), stream_extras: [] })).side[0];

  it("troncature « + N autres pistes »", () => {
    // jusqu'à 4 pistes : tout est visible, rien de replié
    {
      for (const n of [0, 1, MAX_SHOWN_TRACKS]) {
        expect(hiddenTrackCount(group(n))).toBe(0);
        expect(visibleTrackLines(group(n), false)).toHaveLength(n);
      }
    }
    // au-delà : 4 visibles, le reste replié
    {
      const g = group(7);
      expect(hiddenTrackCount(g)).toBe(3);
      expect(visibleTrackLines(g, false).map((l) => l.index)).toEqual([10, 11, 12, 13]);
    }
    // déplié : toutes les pistes
    {
      expect(visibleTrackLines(group(7), true)).toHaveLength(7);
    }
    // 5 pistes → « + 1 autre piste »
    {
      expect(moreTracksLabel(hiddenTrackCount(group(5)))).toBe("+ 1 autre piste");
    }
  });
});

const CTX: InfoContext = { kindBadge: "Film", kindLabel: "Film", presetLabel: "HEVC", warning: null };
const file = (over: Partial<AppFile> = {}): AppFile => ({
  path: "D:\\Films\\Film.mkv", filename: "Film.mkv", size_mb: 2048, duration_secs: 7384, fps: 23.976, streams: STREAMS,
  stream_extras: EXTRAS, container: "Matroska", bit_rate: 3_520_000, hdr_format: "", ...over,
}) as AppFile;

describe("buildOverview — grille 3 colonnes", () => {
  it("buildOverview — grille 3 colonnes", () => {
    // 6 cases dans l'ordre : Durée, Taille, Conteneur, Vidéo, Audio, Débit
    {
      const f = file();
      const items = buildOverview(formatFileInfo(f, CTX), buildTracks(f));
      expect(items.map((i) => i.label)).toEqual(["Durée", "Taille", "Conteneur", "Vidéo", "Audio", "Débit"]);
      expect(items.map((i) => i.value)).toEqual([
        "2 h 03 min 04 s", "2,00 Go", "Matroska", "HEVC (H.265) · 1920×1080", "AC3, AAC", "3,52 Mb/s",
      ]);
    }
    // infobulle : fps dans la case Vidéo, nombre de pistes dans la case Audio
    {
      const f = file();
      const [, , , video, audio] = buildOverview(formatFileInfo(f, CTX), buildTracks(f));
      expect(video.title).toBe("HEVC (H.265) · 1920×1080 · 23,976 fps");
      expect(audio.title).toBe("2 pistes audio : AC3, AAC");
    }
    // information absente → « — » en ton muted, la grille garde ses 6 cases
    {
      const f = file({ container: undefined, bit_rate: null, streams: [], duration_secs: 0 });
      const items = buildOverview(formatFileInfo(f, CTX), buildTracks(f));
      expect(items).toHaveLength(6);
      for (const k of ["duration", "container", "video", "audio", "bitrate"]) {
        expect(items.find((i) => i.key === k)).toMatchObject({ value: NO_VALUE, tone: "muted" });
      }
      expect(items.find((i) => i.key === "size")!.value).toBe("2,00 Go");
    }
    // fantôme : mêmes libellés, tout à « — »
    {
      expect(ghostOverview().map((i) => i.label)).toEqual(OVERVIEW_LABELS.map((l) => l.label));
      expect(ghostOverview().every((i) => i.value === NO_VALUE && i.tone === "muted")).toBe(true);
    }
  });
});

describe("fantôme et détails", () => {
  it("fantôme et détails", () => {
    // ghostTracks : mêmes groupes que la vue réelle, une ligne « — » chacun
    {
      const g = ghostTracks();
      expect(g.main.map((x) => x.kind)).toEqual(["video", "audio"]);
      expect(g.side.map((x) => x.kind)).toEqual(["subtitle"]);
      expect([...g.main, ...g.side].every((x) => x.lines.length === 1 && x.lines[0].left === NO_VALUE)).toBe(true);
    }
    // detailRows : chemin et vidéo (avec fps) seulement ; le reste est dans la grille
    {
      const rows = detailRows(formatFileInfo(file(), CTX));
      expect(rows.map((r) => r.key)).toEqual(["path", "video"]);
      expect(rows[1].value).toBe("HEVC (H.265) · 1920×1080 · 23,976 fps");
    }
  });
});
