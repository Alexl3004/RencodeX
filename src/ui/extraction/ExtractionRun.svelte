<!--
  ExtractionRun — colonne de droite de la fenêtre d'extraction une fois lancée : avancement du fichier en cours, puis bilan et
  raison de chaque échec. Les réglages utilisés restent visibles dessous.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { plural } from "#lib/utils";
  import { appLog, appLogFail } from "#lib/stores/app/appLog";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import { fileName } from "#lib/stores/extraction/extractionModel";
  import { doneLine, failures, usedSettings, type ExtractionList } from "#lib/stores/extraction/extractionView";

  let { list }: { list: ExtractionList } = $props();

  const paused = $derived(extraction.paused);
  const prog = $derived(extraction.progress);
  const s = $derived(extraction.summary);
  const percent = $derived(Math.round(prog?.percent ?? 0));
  const failed = $derived(s ? failures(s, list) : []);
  const used = $derived(usedSettings({ ...extraction.options, zip: extraction.local.zip && Object.keys(extraction.statuses).length > 1 }));
  // Archive : un seul chemin (toutes les pistes « ok » pointent dessus).
  const okPaths = $derived(s?.zip_path ? [s.zip_path] : (s?.results ?? []).filter((r) => r.status === "ok").map((r) => r.out_path));

  // Confirmation en place : « Copié » pendant 1,2 s.
  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(copyTimer));
  async function copyPaths() {
    try {
      await navigator.clipboard.writeText(okPaths.join("\n"));
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1200);
      appLog(`${plural(okPaths.length, "chemin")} copié${okPaths.length > 1 ? "s" : ""}`, "info");
    } catch (e) {
      appLogFail(e, "Copie impossible");
    }
  }
</script>

{#if s}
  <h3>{s.cancelled ? "Extraction arrêtée" : "Extraction terminée"}</h3>
  <div class="nums">
    <div><b class={s.ok > 0 ? "ok" : undefined}>{s.ok}</b><span>extrait{s.ok > 1 ? "s" : ""}</span></div>
    <div><b class={s.errors > 0 ? "err" : undefined}>{s.errors}</b><span>échec{s.errors > 1 ? "s" : ""}</span></div>
    <div><b>{s.skipped}</b><span>ignoré{s.skipped > 1 ? "s" : ""}</span></div>
  </div>
  {#if s.zip_path || s.zip_error}<p class={s.zip_error ? "warn" : undefined}>{doneLine({ ...s, errors: 0, cancelled: false }).text}</p>{/if}
  {#each failed as f (f.reason)}
    <div class="fail"><b>{f.where}</b><span>{f.reason}</span></div>
  {/each}
{:else}
  <h3 class={paused ? "warn" : undefined}>{paused ? "Extraction en pause" : "Extraction en cours"}</h3>
  <div class="pct">{percent} %</div>
  <div class={["bar", paused && "bar--paused"]} role="progressbar" aria-label="Progression du fichier en cours" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
    <div class="bar-fill progress-fill" style:transform="scaleX({percent / 100})"></div>
  </div>
  <div class="file" title={prog?.path}>{prog ? fileName(prog.path) : "Démarrage…"}</div>
  <div class="sub">{prog ? `Fichier ${prog.fileIndex + 1} sur ${prog.fileTotal}` : " "}</div>
{/if}

<h3 class="used">Réglages utilisés</h3>
<dl>{#each used as u (u.label)}<dt>{u.label}</dt><dd>{u.value}</dd>{/each}</dl>

{#if s}
  {#if okPaths.length > 0}<div class="copy"><Button onclick={copyPaths}>{copied ? "Copié" : okPaths.length > 1 ? "Copier les chemins" : "Copier le chemin"}</Button></div>{/if}
{:else}
  <p class="sub end">Vous pouvez fermer cette fenêtre : l'extraction continue et la barre du bas la suit.</p>
{/if}

<style>
  h3 { margin: 0 0 var(--sp-4); font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }
  .used { margin-top: var(--sp-6); padding-top: var(--sp-6); border-top: 1px solid var(--color-border); }
  p { margin: var(--sp-4) 0 0; font-size: var(--fs-sm); overflow-wrap: anywhere; }
  .sub, .nums span, .fail span { font-size: var(--fs-xs); line-height: 1.4; color: var(--color-subtext); }
  .ok { color: var(--color-success); }
  .err { color: var(--color-danger); }
  .warn { color: var(--color-warning); }
  .pct { font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.3; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .bar { flex: none; height: 6px; margin: var(--sp-4) 0; border-radius: var(--radius-full); overflow: hidden; background: var(--color-track); }
  .bar-fill { background: var(--color-accent-fill); }  /* remplissage : .progress-fill (app.css) */
  .bar--paused .bar-fill { background: var(--color-warning); }
  .file { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-body); color: var(--color-text); }
  .nums { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-5); }
  .nums div { display: grid; }
  .nums b { font-size: var(--fs-display); font-weight: 600; line-height: 1.3; font-variant-numeric: tabular-nums; }
  .fail { display: grid; gap: var(--sp-1); margin-top: var(--sp-4); padding: var(--sp-4) var(--sp-5); border-radius: var(--r-ctl); background: var(--color-layer-3); overflow-wrap: anywhere; }
  .fail b { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  dl { display: grid; grid-template-columns: 4.5rem minmax(0, 1fr); gap: var(--sp-3) var(--sp-4); margin: 0; font-size: var(--fs-body); line-height: 1.4; }
  dt { color: var(--color-subtext); }
  dd { margin: 0; color: var(--color-text); }
  .copy { display: grid; margin-top: var(--sp-6); }
  .end { margin-top: auto; padding-top: var(--sp-6); }
</style>
