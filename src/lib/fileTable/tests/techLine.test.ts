import { describe, expect, it } from "vitest";
import { fileTechLine, heightLabel, videoCodecLabel } from "../techLine";

const stream = (over: Record<string, unknown>) => ({ index: 0, codec_type: "video", codec_name: "h264", language: "und", ...over });

describe("fileTechLine", () => {
  it("fileTechLine", () => {
    // assemble conteneur, codec + résolution et durée
    {
      const line = fileTechLine({
        filename: "a.mkv",
        container: "matroska,webm",
        duration_secs: 23 * 60 + 45,
        streams: [stream({ height: 720 }), stream({ index: 1, codec_type: "audio", codec_name: "aac" })] as never,
      });
      expect(line).toBe("MKV · H.264 720p · 23 min 45 s");
    }
    // replie sur l'extension quand le conteneur est inconnu
    {
      expect(fileTechLine({ filename: "a.AVI", streams: [], duration_secs: 0 })).toBe("AVI");
    }
    // reconnaît MP4 / MOV et WebM
    {
      expect(fileTechLine({ filename: "a.mp4", container: "mov,mp4,m4a,3gp,3g2,mj2", streams: [], duration_secs: 0 })).toBe("MP4");
      expect(fileTechLine({ filename: "a.webm", container: "matroska,webm", streams: [], duration_secs: 0 })).toBe("MKV");
      expect(fileTechLine({ filename: "a.webm", container: "webm", streams: [], duration_secs: 0 })).toBe("WEBM");
    }
    // omet ce qui est inconnu
    {
      const line = fileTechLine({ filename: "a.mkv", container: "matroska", streams: [stream({ codec_name: "hevc" })] as never, duration_secs: 3725 });
      expect(line).toBe("MKV · HEVC · 1 h 02 min 05 s");
    }
  });
});

describe("libellés", () => {
  it("libellés", () => {
    // nomme les codecs vidéo courants
    {
      expect(videoCodecLabel("h264")).toBe("H.264");
      expect(videoCodecLabel("h265")).toBe("HEVC");
      expect(videoCodecLabel("av1")).toBe("AV1");
    }
    // résolution : hauteur + p, vide si inconnue
    {
      expect(heightLabel(1080)).toBe("1080p");
      expect(heightLabel(undefined)).toBe("");
      expect(heightLabel(0)).toBe("");
    }
  });
});
