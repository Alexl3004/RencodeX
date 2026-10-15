// ─────────────────────────────────────────────────────────────────────────────
// verifyExport.ts — export du rapport de vérification d'un lot (CSV / JSON / HTML).
// Logique pure (sans Svelte ni Tauri) : testée seule (tests/verifyExport.test.ts).
// Même mécanique que l'export des sessions : le contenu est une chaîne, l'enregistrement
// passe par le dialogue natif (voir verifyExportSave.ts).
// ─────────────────────────────────────────────────────────────────────────────
import type { EncodeSummary, FileResult } from "../types";
import {
  VERIFY_CHECK_GROUP, VERIFY_CHECK_LABEL, VERIFY_GROUP_LABEL, VERIFY_STATUS_LABEL,
  summarizeVerify,
} from "./verify";

export type VerifyExportFormat = "csv" | "json" | "html";
export const VERIFY_EXPORT_FORMATS: readonly VerifyExportFormat[] = ["csv", "json", "html"];

export const VERIFY_EXPORT_SCHEMA_VERSION = 1;

export interface VerifyExportOptions {
  /** Nom affiché d'un fichier (par défaut le nom brut du backend). */
  nameOf?: (r: FileResult) => string;
  /** Horodatage de l'export (injecté pour les tests). */
  now?: Date;
}

/** Fichiers pris en compte : tous ceux du lot, avec ou sans rapport (ceux sans rapport restent visibles). */
export function hasAnyReport(s: EncodeSummary): boolean {
  return summarizeVerify(s.files.map((f) => ({ verify: f.verify }))).total > 0;
}

function checkLabel(id: string): string {
  return (VERIFY_CHECK_LABEL as Record<string, string>)[id] ?? id;
}
function checkGroup(id: string): string {
  const g = (VERIFY_CHECK_GROUP as Record<string, keyof typeof VERIFY_GROUP_LABEL>)[id];
  return g ? VERIFY_GROUP_LABEL[g] : "";
}

// ── JSON ─────────────────────────────────────────────────────────────────────

export function buildVerifyJson(s: EncodeSummary, opts: VerifyExportOptions = {}): string {
  const nameOf = opts.nameOf ?? ((r) => r.name);
  const counts = summarizeVerify(s.files.map((f) => ({ verify: f.verify })));
  const doc = {
    schema_version: VERIFY_EXPORT_SCHEMA_VERSION,
    exported_at: (opts.now ?? new Date()).toISOString(),
    totals: {
      files: s.files.length,
      verified: counts.total,
      verify_ok: counts.ok,
      verify_warning: counts.warning,
      verify_failed: counts.failed,
      original_mb: s.total_original_mb,
      encoded_mb: s.total_encoded_mb,
      total_secs: s.total_secs,
    },
    files: s.files.map((r) => ({
      name: nameOf(r),
      path: r.path,
      status: r.status,
      error: r.error_msg ?? null,
      original_mb: r.original_mb,
      encoded_mb: r.encoded_mb,
      encode_secs: r.encode_secs,
      quality: r.quality_metric && typeof r.quality_score === "number"
        ? { metric: r.quality_metric, score: r.quality_score } : null,
      size_guard: r.size_guard ?? null,
      source_action: r.source_action
        ? { action: r.source_action.action, outcome: r.source_action.outcome, message: r.source_action.message }
        : null,
      verify: r.verify
        ? {
            status: r.verify.status,
            checks: r.verify.checks.map((c) => ({
              id: c.id,
              label: checkLabel(c.id),
              group: checkGroup(c.id),
              status: c.status,
              expected: c.expected,
              actual: c.actual,
              message: c.message,
            })),
          }
        : null,
    })),
  };
  return JSON.stringify(doc, null, 2);
}

// ── CSV ──────────────────────────────────────────────────────────────────────

export const CSV_HEADER = [
  "file", "path", "file_status", "verify_status",
  "check_id", "check_label", "check_group", "check_status", "expected", "actual", "message",
] as const;

/**
 * Cellule CSV (RFC 4180). Une cellule texte qui commence par = + - @ tab ou CR est préfixée
 * d'une apostrophe : sinon Excel / LibreOffice l'interprètent comme une formule
 * (un nom de fichier ou un message FFmpeg est une donnée non fiable).
 */
export function csvCell(value: unknown): string {
  let t = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

/**
 * Une ligne par critère (format « long » : filtrable / pivotable dans un tableur).
 * Un fichier sans rapport (vérification désactivée, non encodé) garde une ligne aux
 * colonnes de critère vides : il ne disparaît pas de l'export.
 * BOM UTF-8 en tête : Excel détecte l'encodage et n'abîme pas les accents.
 */
export function buildVerifyCsv(s: EncodeSummary, opts: VerifyExportOptions = {}): string {
  const nameOf = opts.nameOf ?? ((r) => r.name);
  const lines: string[] = [CSV_HEADER.join(",")];
  for (const r of s.files) {
    const head = [nameOf(r), r.path, r.status, r.verify?.status ?? ""];
    const checks = r.verify?.checks ?? [];
    if (checks.length === 0) {
      lines.push([...head, "", "", "", "", "", "", r.error_msg ? firstLineOf(r.error_msg) : ""].map(csvCell).join(","));
      continue;
    }
    for (const c of checks) {
      lines.push(
        [...head, c.id, checkLabel(c.id), checkGroup(c.id), c.status, c.expected, c.actual, c.message]
          .map(csvCell).join(","),
      );
    }
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

function firstLineOf(msg: string): string {
  return msg.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? "";
}

// ── HTML ─────────────────────────────────────────────────────────────────────

export function escapeHtml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const STATUS_ICON = { ok: "✓", warning: "!", failed: "✕" } as const;

/** Page autonome (CSS en ligne, aucune ressource externe), claire / sombre, imprimable. */
export function buildVerifyHtml(s: EncodeSummary, opts: VerifyExportOptions = {}): string {
  const nameOf = opts.nameOf ?? ((r) => r.name);
  const when = (opts.now ?? new Date());
  const counts = summarizeVerify(s.files.map((f) => ({ verify: f.verify })));
  const e = escapeHtml;

  const fileBlock = (r: FileResult): string => {
    const v = r.verify;
    const st = v?.status;
    const checks = v?.checks ?? [];
    const anomalies = checks.filter((c) => c.status !== "ok");
    const oks = checks.filter((c) => c.status === "ok");
    const row = (c: (typeof checks)[number]) => `
        <tr class="c-${e(c.status)}">
          <td class="ic">${STATUS_ICON[c.status] ?? ""}</td>
          <td>${e(checkLabel(c.id))}<div class="grp">${e(checkGroup(c.id))}</div></td>
          <td>${e(c.expected) || "—"}</td>
          <td>${e(c.actual) || "—"}</td>
          <td>${e(c.message)}</td>
        </tr>`;
    const table = checks.length === 0 ? "" : `
      <div class="scroll"><table>
        <thead><tr><th></th><th>Critère</th><th>Attendu</th><th>Constaté</th><th>Détail</th></tr></thead>
        <tbody>${anomalies.map(row).join("")}</tbody>
      </table></div>
      ${oks.length > 0 ? `<details><summary>${oks.length} critère${oks.length > 1 ? "s" : ""} OK</summary>
        <div class="scroll"><table><tbody>${oks.map(row).join("")}</tbody></table></div></details>` : ""}`;
    const note = !v
      ? `<p class="note">${r.status === "error" ? e(firstLineOf(r.error_msg ?? "") || "Erreur d'encodage") : "Pas de rapport de vérification pour ce fichier."}</p>`
      : "";
    return `
    <section class="file s-${e(st ?? "none")}">
      <h2><span class="badge b-${e(st ?? "none")}">${st ? e(VERIFY_STATUS_LABEL[st]) : "—"}</span>
        <span class="fname">${e(nameOf(r))}</span></h2>
      <p class="path">${e(r.path)} · ${e(r.status)}</p>
      ${note}${table}
    </section>`;
  };

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rapport de vérification — RenCodeX</title>
<style>
  :root { color-scheme: light dark; --bg:#fff; --fg:#1b1f24; --mut:#5b6573; --bd:#d6dbe1; --card:#f6f8fa;
          --ok:#1a7f37; --warn:#9a6700; --bad:#cf222e; }
  @media (prefers-color-scheme: dark) { :root { --bg:#0f1318; --fg:#e6e9ee; --mut:#9aa4b2; --bd:#2b333d; --card:#161b22;
          --ok:#3fb950; --warn:#d29922; --bad:#f85149; } }
  body { margin:0; padding:24px; background:var(--bg); color:var(--fg); font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif; }
  main { max-width: 1000px; margin: 0 auto; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .meta { color: var(--mut); margin: 0 0 16px; }
  .tally { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:20px; }
  .pill { padding:3px 10px; border-radius:999px; border:1px solid var(--bd); background:var(--card); font-family:ui-monospace,Consolas,monospace; font-size:12px; }
  .pill.ok { color:var(--ok); } .pill.warning { color:var(--warn); } .pill.failed { color:var(--bad); }
  .file { border:1px solid var(--bd); border-radius:8px; background:var(--card); padding:12px 14px; margin-bottom:12px; }
  .file h2 { font-size:14px; margin:0; display:flex; align-items:center; gap:10px; }
  .fname { font-family:ui-monospace,Consolas,monospace; overflow-wrap:anywhere; }
  .path { color:var(--mut); font-size:12px; margin:2px 0 8px; overflow-wrap:anywhere; }
  .note { color:var(--mut); margin:6px 0 0; }
  .badge { padding:1px 8px; border-radius:999px; font-size:11px; font-weight:600; border:1px solid currentColor; flex-shrink:0; }
  .b-ok { color:var(--ok); } .b-warning { color:var(--warn); } .b-failed { color:var(--bad); } .b-none { color:var(--mut); }
  .scroll { overflow-x:auto; }
  table { border-collapse:collapse; width:100%; font-size:12.5px; margin-top:6px; }
  th, td { text-align:left; padding:5px 8px; border-top:1px solid var(--bd); vertical-align:top; }
  th { color:var(--mut); font-weight:600; border-top:0; }
  .ic { width:18px; font-family:ui-monospace,Consolas,monospace; font-weight:700; }
  .c-ok .ic { color:var(--ok); } .c-warning .ic { color:var(--warn); } .c-failed .ic { color:var(--bad); }
  .c-warning { background: color-mix(in srgb, var(--warn) 8%, transparent); }
  .c-failed  { background: color-mix(in srgb, var(--bad) 9%, transparent); }
  .grp { color:var(--mut); font-size:11px; }
  details { margin-top:8px; } summary { cursor:pointer; color:var(--mut); }
  @media print { body { padding:0; } .file { break-inside: avoid; } details { display:block; } details > summary { display:none; } }
</style>
</head>
<body>
<main>
  <h1>Rapport de vérification</h1>
  <p class="meta">${e(when.toLocaleString("fr-FR"))} · ${s.files.length} fichier${s.files.length > 1 ? "s" : ""} · ${counts.total} vérifié${counts.total > 1 ? "s" : ""}</p>
  <div class="tally">
    <span class="pill ok">✓ ${counts.ok} OK</span>
    <span class="pill warning">! ${counts.warning} avertissement${counts.warning > 1 ? "s" : ""}</span>
    <span class="pill failed">✕ ${counts.failed} échec${counts.failed > 1 ? "s" : ""}</span>
  </div>${sortForReport(s.files).map(fileBlock).join("")}
</main>
</body>
</html>
`;
}

/** Échecs d'abord, puis avertissements, puis OK, puis sans rapport (ordre de la file à égalité). */
function sortForReport(files: readonly FileResult[]): FileResult[] {
  const rank = (r: FileResult) => (r.verify?.status === "failed" ? 0 : r.verify?.status === "warning" ? 1 : r.verify ? 2 : 3);
  return files.map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i).map((x) => x.f);
}

// ── Façade ───────────────────────────────────────────────────────────────────

export function buildVerifyExport(format: VerifyExportFormat, s: EncodeSummary, opts: VerifyExportOptions = {}): string {
  switch (format) {
    case "csv":  return buildVerifyCsv(s, opts);
    case "json": return buildVerifyJson(s, opts);
    case "html": return buildVerifyHtml(s, opts);
  }
}

export const VERIFY_EXPORT_MIME_LABEL: Record<VerifyExportFormat, string> = { csv: "CSV", json: "JSON", html: "HTML" };

/** Nom de fichier proposé : rencodeX_verification_2026-10-15.csv (même convention que les sessions). */
export function verifyExportFilename(format: VerifyExportFormat, now: Date = new Date()): string {
  return `rencodeX_verification_${now.toISOString().slice(0, 10)}.${format}`;
}
