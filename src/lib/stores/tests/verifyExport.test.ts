import { describe, it, expect } from "vitest";
import {
  CSV_HEADER, buildVerifyCsv, buildVerifyExport, buildVerifyHtml, buildVerifyJson,
  csvCell, escapeHtml, hasAnyReport, verifyExportFilename,
} from "../encoding/verifyExport";
import type { EncodeSummary, FileResult, VerifyCheck, VerifyReport } from "../types";

const NOW = new Date("2026-10-15T12:00:00Z");

function chk(over: Partial<VerifyCheck> = {}): VerifyCheck {
  return { id: "duration", status: "ok", expected: "10:00", actual: "10:00", message: "Durée conforme", ...over } as VerifyCheck;
}
function rep(status: "ok" | "warning" | "failed", checks: VerifyCheck[]): VerifyReport {
  return { status, checks };
}
function res(over: Partial<FileResult> = {}): FileResult {
  return {
    job_id: "j", path: "C:/a.mkv", name: "a.mkv", status: "ok",
    original_mb: 1000, encoded_mb: 400, duration_secs: 60, encode_secs: 30, ...over,
  } as FileResult;
}
function sum(files: FileResult[]): EncodeSummary {
  return { files, total_original_mb: 2000, total_encoded_mb: 800, total_secs: 125 };
}
const batch = sum([
  res({ path: "C:/ok.mkv", name: "ok.mkv", verify: rep("ok", [chk(), chk({ id: "hdr" })]) }),
  res({ path: "C:/w.mkv", name: "w.mkv", verify: rep("warning", [chk({ status: "warning", actual: "9:50", message: "Écart 10 s" })]) }),
  res({ path: "C:/e.mkv", name: "e.mkv", status: "error", error_msg: "\nBoom\nstderr…", original_mb: 0, encoded_mb: 0 }),
]);

describe("csvCell", () => {
  it("laisse une valeur simple telle quelle", () => expect(csvCell("abc")).toBe("abc"));
  it("met entre guillemets et double les guillemets", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("l1\nl2")).toBe('"l1\nl2"');
  });
  it("neutralise les formules (=, +, -, @)", () => {
    for (const v of ["=1+1", "+cmd", "-2", "@SUM(A1)"]) expect(csvCell(v)).toBe(`'${v}`);
  });
  it("null / undefined → vide", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
  });
});

describe("buildVerifyCsv", () => {
  const csv = buildVerifyCsv(batch, { now: NOW });
  const lines = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
  it("BOM UTF-8 + en-tête", () => {
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(lines[0]).toBe(CSV_HEADER.join(","));
  });
  it("une ligne par critère + une ligne pour le fichier sans rapport", () => {
    expect(lines.length).toBe(1 + 2 + 1 + 1);
  });
  it("fichier sans rapport : colonnes de critère vides, erreur en message", () => {
    const last = lines[lines.length - 1];
    expect(last.startsWith("e.mkv,C:/e.mkv,error,,")).toBe(true);
    expect(last.endsWith(",Boom")).toBe(true);
  });
  it("libellés et thème français", () => {
    expect(lines[1]).toContain("Durée");
    expect(lines[1]).toContain("Fichier");
  });
  it("nameOf remplace le nom", () => {
    expect(buildVerifyCsv(batch, { nameOf: () => "X.mkv" })).toContain("X.mkv,");
  });
});

describe("buildVerifyJson", () => {
  const doc = JSON.parse(buildVerifyJson(batch, { now: NOW }));
  it("totaux", () => {
    expect(doc.schema_version).toBe(1);
    expect(doc.exported_at).toBe("2026-10-15T12:00:00.000Z");
    expect(doc.totals).toMatchObject({ files: 3, verified: 2, verify_ok: 1, verify_warning: 1, verify_failed: 0, total_secs: 125 });
  });
  it("critères détaillés avec libellé et groupe", () => {
    const c = doc.files[1].verify.checks[0];
    expect(c).toMatchObject({ id: "duration", label: "Durée", group: "Fichier", status: "warning", actual: "9:50" });
  });
  it("fichier sans rapport : verify null, erreur conservée", () => {
    expect(doc.files[2].verify).toBeNull();
    expect(doc.files[2].error).toContain("Boom");
  });
});

describe("buildVerifyHtml", () => {
  it("page autonome, sans ressource externe ni script", () => {
    const h = buildVerifyHtml(batch, { now: NOW });
    expect(h.startsWith("<!doctype html>")).toBe(true);
    expect(h).not.toMatch(/<script|https?:\/\//i);
  });
  it("échappe les noms et messages (pas d'injection HTML)", () => {
    const evil = sum([res({ name: '<img src=x onerror="a()">', verify: rep("warning", [chk({ status: "warning", message: "<b>x</b>" })]) })]);
    const h = buildVerifyHtml(evil, { now: NOW });
    expect(h).not.toContain("<img");
    expect(h).not.toContain("<b>x</b>");
    expect(h).toContain("&lt;img");
  });
  it("échecs / avertissements avant les OK", () => {
    const h = buildVerifyHtml(batch, { now: NOW });
    expect(h.indexOf("w.mkv")).toBeLessThan(h.indexOf("ok.mkv"));
  });
});

describe("divers", () => {
  it("escapeHtml", () => expect(escapeHtml(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;"));
  it("hasAnyReport", () => {
    expect(hasAnyReport(batch)).toBe(true);
    expect(hasAnyReport(sum([res()]))).toBe(false);
  });
  it("nom de fichier proposé", () => expect(verifyExportFilename("csv", NOW)).toBe("rencodeX_verification_2026-10-15.csv"));
  it("façade : un format par appel", () => {
    expect(buildVerifyExport("json", batch, { now: NOW }).startsWith("{")).toBe(true);
    expect(buildVerifyExport("html", batch, { now: NOW })).toContain("<html");
    expect(buildVerifyExport("csv", batch, { now: NOW })).toContain(CSV_HEADER[0]);
  });
});
