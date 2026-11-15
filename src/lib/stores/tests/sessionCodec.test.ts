import { describe, it, expect } from "vitest";
import { sessionVideoCodec } from "../encoding/sessionCodec";

const job = (job_id: string, video_codec: "hevc" | "h264", video_mode = "encode") => ({ job_id, video_mode, video_codec });
const file = (job_id: string, status = "ok", original_mb = 1000) => ({ job_id, status, original_mb }) as never;

describe("sessionVideoCodec", () => {
  it("sessionVideoCodec", () => {
    // tous les fichiers réussis en H.264 → h264
    {
      const jobs = [job("a", "h264"), job("b", "h264")];
      expect(sessionVideoCodec(jobs, { files: [file("a"), file("b")] })).toBe("h264");
    }
    // tous en HEVC → hevc
    {
      expect(sessionVideoCodec([job("a", "hevc")], { files: [file("a")] })).toBe("hevc");
    }
    // codecs différents (préréglages par fichier) → mixed
    {
      const jobs = [job("a", "h264"), job("b", "hevc")];
      expect(sessionVideoCodec(jobs, { files: [file("a"), file("b")] })).toBe("mixed");
    }
    // ignore les fichiers en échec / annulés / sans taille : seul le codec des réussis compte
    {
      const jobs = [job("a", "h264"), job("b", "hevc"), job("c", "hevc")];
      const files = [file("a"), file("b", "error"), file("c", "ok", 0)];
      expect(sessionVideoCodec(jobs, { files })).toBe("h264");
    }
    // ignore les jobs en copie vidéo quand d'autres sont réencodés
    {
      const jobs = [job("a", "h264"), job("b", "hevc", "copy")];
      expect(sessionVideoCodec(jobs, { files: [file("a"), file("b")] })).toBe("h264");
    }
    // lot 100 % copie → codec des jobs ; aucun fichier réussi → hevc
    {
      expect(sessionVideoCodec([job("a", "h264", "copy")], { files: [file("a")] })).toBe("h264");
      expect(sessionVideoCodec([job("a", "h264")], { files: [file("a", "error")] })).toBe("hevc");
      expect(sessionVideoCodec([], { files: [] })).toBe("hevc");
    }
  });
});
