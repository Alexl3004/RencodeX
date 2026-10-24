import { describe, it, expect } from "vitest";
import type { AppFile, FileResult, VerifyCheck, VerifyReport } from "../../stores/types";
import {
  buildCriteria, buildResultReport, destinationOf, reportActions, reportState, REPORT_LOG_LINES,
  type ReportContext, type ReportSection,
} from "../resultReportModel";

const ctx: ReportContext = {
  presetText: "HEVC Qualité · CRF 22", outputCodec: "H.265", sourceCodec: "H.264",
  qualityEnabled: false, encoding: false, outputDir: "D:\\Sorties",
};

const check = (id: string, status: VerifyCheck["status"], extra: Partial<VerifyCheck> = {}): VerifyCheck =>
  ({ id: id as VerifyCheck["id"], status, expected: "", actual: "", message: `${id} ${status}`, ...extra });

const report = (checks: VerifyCheck[]): VerifyReport => ({
  status: checks.some((c) => c.status === "failed") ? "failed" : checks.some((c) => c.status === "warning") ? "warning" : "ok",
  checks,
});

const result = (over: Partial<FileResult> = {}): FileResult => ({
  job_id: "j", path: "C:\\src\\film.mkv", output_path: "D:\\Sorties\\film.mkv", name: "film.mkv", status: "ok",
  original_mb: 1000, encoded_mb: 400, duration_secs: 3600, encode_secs: 1800, ...over,
});

const file = (over: Partial<AppFile> = {}): AppFile => ({
  path: "C:\\src\\film.mkv", filename: "film.mkv", size_mb: 1000, duration_secs: 3600, fps: 24,
  audio_langs: [], sub_langs: [], streams: [], status: "done", output_name: "film", output_ext: "mkv",
  sub_extract_status: "none", external_subs: [], result: result(), ...over,
} as AppFile);

const section = (v: { sections: ReportSection[] }, id: ReportSection["id"]) => v.sections.find((s) => s.id === id);
const val = (v: { sections: ReportSection[] }, id: ReportSection["id"], key: string) =>
  section(v, id)?.rows.find((r) => r.key === key);

describe("reportState", () => {
  it("fichiers ni terminés ni en erreur : aucun rapport", () => {
    for (const status of ["ready", "queued", "encoding", "cancelled", "skipped"] as const) {
      expect(reportState(file({ status }))).toBe("none");
    }
  });
  it("terminé sans vérification", () => expect(reportState(file())).toBe("done-no-verify"));
  it("terminé : OK / avertissement / échec selon le rapport", () => {
    expect(reportState(file({ result: result({ verify: report([check("duration", "ok")]) }) }))).toBe("done-ok");
    expect(reportState(file({ result: result({ verify: report([check("duration", "warning")]) }) }))).toBe("done-warning");
    expect(reportState(file({ result: result({ verify: report([check("duration", "failed")]) }) }))).toBe("done-failed");
  });
  it("erreur d'encodage vs erreur d'analyse", () => {
    expect(reportState(file({ status: "error", error_msg: "boom", result: undefined }))).toBe("error");
    expect(reportState(file({ status: "error", error_msg: "", result: undefined }))).toBe("error"); // « défini même vide » = rejouable
    expect(reportState(file({ status: "error", error_msg: undefined, result: undefined }))).toBe("error-analysis");
  });
});

describe("rendu — terminé sans vérification", () => {
  const v = buildResultReport(file(), ctx);
  it("synthèse neutre, pas de critères", () => {
    expect(v.state).toBe("done-no-verify");
    expect(v.tone).toBe("muted");
    expect(v.title).toBe("Encodage terminé");
    expect(v.headline).toBe("Vérification désactivée");
    expect(v.criteria).toBeNull();
    expect(v.failure).toBeNull();
  });
  it("sections attendues, dans l'ordre : taille, encodage, source, sortie (pas de qualité)", () => {
    expect(v.sections.map((s) => s.id)).toEqual(["size", "encode", "source", "output"]);
  });
  it("taille avant → après, écart, débit", () => {
    expect(val(v, "size", "size")?.value).toBe("1000.0 MB → 400.0 MB");
    expect(val(v, "size", "delta")?.value).toMatch(/^-60/);
    expect(val(v, "size", "bitrate")?.value).toMatch(/Mb\/s → .*Mb\/s/);
  });
  it("encodage : mode, codec, préréglage, durées", () => {
    expect(val(v, "encode", "mode")?.value).toBe("Réencodage");
    expect(val(v, "encode", "codec")?.value).toBe("H.265");
    expect(val(v, "encode", "preset")?.value).toBe("HEVC Qualité · CRF 22");
    expect(val(v, "encode", "time")?.value).toContain("temps réel");
    expect(val(v, "encode", "media")?.value).not.toBe("--:--");
  });
  it("source conservée par défaut", () => {
    expect(val(v, "source", "source")).toMatchObject({ value: "Conservée", tone: "muted" });
  });
  it("sortie : nom et emplacement exact", () => {
    expect(val(v, "output", "out-name")?.value).toBe("film.mkv");
    expect(val(v, "output", "out-dest")).toMatchObject({ label: "Emplacement", value: "D:\\Sorties\\film.mkv" });
  });
});

describe("rendu — terminé avec vérification", () => {
  it("OK : ton succès, tous critères déclarés OK", () => {
    const v = buildResultReport(file({ result: result({ verify: report([check("duration", "ok"), check("video_tracks", "ok")]) }) }), ctx);
    expect(v.state).toBe("done-ok");
    expect(v.tone).toBe("success");
    expect(v.headline).toBe("Tous les contrôles sont OK");
    expect(v.criteria?.tally).toEqual({ ok: 2, warning: 0, failed: 0 });
    expect(v.criteria?.groups.every((g) => g.anomalies.length === 0)).toBe(true);
  });
  it("avertissement : ton warn, anomalies séparées des OK, attendu / constaté conservés", () => {
    const v = buildResultReport(
      file({ result: result({ verify: report([
        check("duration", "warning", { expected: "3600 s", actual: "3590 s", message: "Durée différente" }),
        check("video_tracks", "ok"),
      ]) }) }), ctx);
    expect(v.tone).toBe("warn");
    expect(v.title).toBe("Terminé — avertissements");
    expect(v.headline).toBe("1 avertissement");
    const anomalies = v.criteria!.groups.flatMap((g) => g.anomalies);
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0]).toMatchObject({ status: "warning", expected: "3600 s", actual: "3590 s", icon: "!", label: "Durée" });
    expect(v.criteria!.groups.flatMap((g) => g.oks)).toHaveLength(1);
  });
  it("échec : ton danger", () => {
    const v = buildResultReport(file({ result: result({ verify: report([check("duration", "failed")]) }) }), ctx);
    expect(v.tone).toBe("danger");
    expect(v.title).toBe("Terminé — contrôles en échec");
    expect(v.headline).toBe("1 échec");
  });
  it("buildCriteria : thèmes dans l'ordre fixe, thèmes vides omis", () => {
    const c = buildCriteria(report([check("duration", "ok"), check("probe", "ok")]));
    expect(c.groups.length).toBeGreaterThan(0);
    expect(c.groups.flatMap((g) => g.oks).map((o) => o.id).sort()).toEqual(["duration", "probe"]);
  });
});

describe("rendu — copie vidéo, garde-fou, qualité, source", () => {
  it("copie vidéo : mode et codec de la source conservé", () => {
    const v = buildResultReport(file({ video_copy: true }), ctx);
    expect(val(v, "encode", "mode")?.value).toBe("Copie vidéo (sans réencodage)");
    expect(val(v, "encode", "codec")?.value).toBe("H.264 (conservé)");
  });
  it("sortie plus lourde : écart en avertissement + garde-fou", () => {
    const v = buildResultReport(file({ result: result({
      encoded_mb: 1100, size_guard: { discarded: false, original_mb: 1000, encoded_mb: 1100 },
    }) }), ctx);
    expect(val(v, "size", "delta")).toMatchObject({ tone: "warn" });
    expect(val(v, "size", "delta")?.value).toContain("plus lourd");
    expect(val(v, "size", "guard")).toMatchObject({ value: "Sortie plus lourde", tone: "warn" });
  });
  it("garde-fou « supprimer »", () => {
    const v = buildResultReport(file({ result: result({ size_guard: { discarded: true, original_mb: 1000, encoded_mb: 1100 } }) }), ctx);
    expect(val(v, "size", "guard")?.value).toBe("Sortie supprimée");
  });
  it("sortie de taille inconnue : seulement la taille source, pas d'écart ni de débit", () => {
    const v = buildResultReport(file({ result: result({ encoded_mb: 0 }) }), ctx);
    expect(val(v, "size", "delta")).toBeUndefined();
    expect(val(v, "size", "bitrate")).toBeUndefined();
  });
  it("VMAF / SSIM : section présente seulement si score ou réglage actif", () => {
    const vmaf = buildResultReport(file({ result: result({ quality_metric: "vmaf", quality_score: 94.1234 }) }), ctx);
    expect(val(vmaf, "quality", "score")).toMatchObject({ label: "Score VMAF", value: "94.12" });
    const ssim = buildResultReport(file({ result: result({ quality_metric: "ssim", quality_score: 0.98765 }) }), ctx);
    expect(val(ssim, "quality", "score")).toMatchObject({ label: "Score SSIM", value: "0.9877" });
    const missing = buildResultReport(file(), { ...ctx, qualityEnabled: true });
    expect(val(missing, "quality", "score")).toMatchObject({ value: "Non calculé", tone: "muted" });
    expect(section(buildResultReport(file(), ctx), "quality")).toBeUndefined();
  });
  it("action sur la source : déplacée / échec", () => {
    const moved = buildResultReport(file({ result: result({ source_action: { action: "move", outcome: "moved", message: "Déplacée vers _originals", target: "D:\\_originals\\film.mkv" } }) }), ctx);
    expect(val(moved, "source", "source")).toMatchObject({ value: "Déplacée", tone: "default" });
    const failed = buildResultReport(file({ result: result({ source_action: { action: "move", outcome: "failed", message: "Accès refusé" } }) }), ctx);
    expect(val(failed, "source", "source")).toMatchObject({ value: "Action impossible", tone: "danger" });
    expect(val(failed, "source", "source-msg")?.value).toBe("Accès refusé");
  });
});

describe("rendu — échecs", () => {
  const err = (raw: string) => file({ status: "error", error_msg: raw, result: undefined });

  it("échec d'encodage : cause, dernières lignes, pas de critères", () => {
    const raw = Array.from({ length: 20 }, (_, i) => `ligne ${i + 1}`).join("\n") + "\nConversion failed!";
    const v = buildResultReport(err(raw), ctx);
    expect(v.state).toBe("error");
    expect(v.tone).toBe("danger");
    expect(v.title).toBe("Échec de l'encodage");
    expect(v.criteria).toBeNull();
    expect(v.failure!.lines).toHaveLength(REPORT_LOG_LINES);
    expect(v.failure!.lines.at(-1)).toBe("Conversion failed!");
    expect(v.failure!.copyText.split("\n").length).toBeGreaterThan(REPORT_LOG_LINES); // copie = plus que l'aperçu
    expect(section(v, "context")?.rows.map((r) => r.key)).toEqual(["size", "media", "preset"]);
  });
  it("échec sans aucune sortie capturée", () => {
    const v = buildResultReport(err(""), ctx);
    expect(v.state).toBe("error");
    expect(v.failure!.lines).toEqual([]);
  });
  it("« échec après » seulement si la durée est connue", () => {
    const v = buildResultReport(file({ status: "error", error_msg: "x", result: result({ encode_secs: 125, status: "error" }) }), ctx);
    expect(val(v, "context", "time")?.value).not.toBe("--:--");
  });
  it("erreur d'analyse : aucun bloc d'échec, message dédié", () => {
    const v = buildResultReport(file({ status: "error", error_msg: undefined, result: undefined }), ctx);
    expect(v.state).toBe("error-analysis");
    expect(v.title).toBe("Erreur d'analyse");
    expect(v.failure).toBeNull();
  });
  it("fichier sans rapport (prêt, en cours…) : vue vide", () => {
    const v = buildResultReport(file({ status: "encoding", result: undefined }), ctx);
    expect(v).toMatchObject({ state: "none", sections: [], criteria: null, failure: null });
  });
});

describe("destinationOf — result.path est la SOURCE, jamais la destination", () => {
  it("chemin exact quand le backend l'a fourni", () => {
    expect(destinationOf(file(), "D:\\Sorties")).toEqual({ path: "D:\\Sorties\\film.mkv", kind: "file" });
  });
  it("ancienne session sans output_path : repli sur le dossier de sortie, jamais la source", () => {
    const f = file({ result: result({ output_path: undefined }) });
    expect(destinationOf(f, "D:\\Sorties")).toEqual({ path: "D:\\Sorties", kind: "dir" });
    expect(destinationOf(f, "D:\\Sorties")?.path).not.toBe(f.result!.path);
  });
  it("rien de connu → null ; fichier non terminé → null", () => {
    expect(destinationOf(file({ result: result({ output_path: undefined }) }), "  ")).toBeNull();
    expect(destinationOf(file({ status: "error" }), "D:\\Sorties")).toBeNull();
  });
});

describe("reportActions", () => {
  it("terminé : ouvrir la destination et copier le chemin ; pas de relance", () => {
    const a = reportActions(file(), ctx);
    expect(a.openDestination).toMatchObject({ visible: true, path: "D:\\Sorties\\film.mkv" });
    expect(a.copyPath).toMatchObject({ visible: true, path: "D:\\Sorties\\film.mkv" });
    expect(a.retry.visible).toBe(false);
  });
  it("terminé, emplacement inconnu : actions visibles mais sans chemin (boutons désactivés)", () => {
    const a = reportActions(file({ result: result({ output_path: undefined }) }), { ...ctx, outputDir: "" });
    expect(a.openDestination).toMatchObject({ visible: true, path: null });
    expect(a.copyPath.path).toBeNull();
  });
  it("« Ré-encoder / source… » seulement avec un rapport de vérification", () => {
    expect(reportActions(file(), ctx).advanced.visible).toBe(false);
    expect(reportActions(file({ result: result({ verify: report([check("duration", "ok")]) }) }), ctx).advanced.visible).toBe(true);
  });
  it("échec rejouable : Réessayer actif, désactivé pendant un lot ; copie le chemin SOURCE ; pas d'ouverture de destination", () => {
    const f = file({ status: "error", error_msg: "boom", result: undefined });
    const idle = reportActions(f, ctx);
    expect(idle.retry).toMatchObject({ visible: true, enabled: true });
    expect(idle.copyPath).toMatchObject({ visible: true, path: f.path });
    expect(idle.openDestination.visible).toBe(false);
    expect(idle.advanced.visible).toBe(false);
    expect(reportActions(f, { ...ctx, encoding: true }).retry).toMatchObject({ visible: true, enabled: false });
  });
  it("erreur d'analyse : pas de « Réessayer » (non rejouable)", () => {
    const a = reportActions(file({ status: "error", error_msg: undefined, result: undefined }), ctx);
    expect(a.retry.visible).toBe(false);
    expect(a.copyPath.visible).toBe(true);
  });
  it("fichier sans rapport : aucune action", () => {
    const a = reportActions(file({ status: "ready", result: undefined }), ctx);
    expect(a.openDestination.visible || a.copyPath.visible || a.retry.visible || a.advanced.visible).toBe(false);
  });
});
