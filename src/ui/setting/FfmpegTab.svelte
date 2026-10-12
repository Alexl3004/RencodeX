<script lang="ts">
  import { FolderInput, AlertTriangle, CircleCheck, Download, RefreshCw, Cpu } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { onboarding } from "$lib/stores/app/onboarding.svelte";
  import { tour } from "$lib/stores/app/tour.svelte";
  import { ffmpegSetup } from "$lib/stores/app/ffmpegSetup.svelte";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";

  type FfmpegCheckResult = {
    path: string;
    exists: boolean;
    executable: boolean;
    version: string | null;
  };

  let {
    ffmpegPath = $bindable(),
    ffmpegCheck,
    ffmpegChecking,
    onInput,
    onBrowse,
  }: {
    ffmpegPath: string;
    ffmpegCheck: FfmpegCheckResult | null;
    ffmpegChecking: boolean;
    onInput: (path: string) => void;
    onBrowse: (path: string) => void;
  } = $props();

  // ── Test de l'encodeur (hevc_nvenc) ──
  type EncoderTest = { ok: boolean; durationMs: number; hint: string | null; detail: string };
  let encTesting = $state(false);
  let encResult = $state<EncoderTest | null>(null);
  let encError = $state<string | null>(null);

  async function testEncoder() {
    encTesting = true;
    encResult = null;
    encError = null;
    try {
      encResult = await invoke<EncoderTest>("test_encoder", { path: ffmpegPath });
    } catch (e) {
      encError = typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
    } finally {
      encTesting = false;
    }
  }

  // Resynchronise le champ quand l'assistant (détection / téléchargement) applique un chemin.
  let seenApplied = ffmpegSetup.appliedSeq;
  $effect(() => {
    const seq = ffmpegSetup.appliedSeq;
    if (seq === seenApplied) return;
    seenApplied = seq;
    const p = ffmpegSetup.lastApplied;
    if (p) onBrowse(p);
  });
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">FFmpeg</h2>
      <p class="section-desc">
        Chemin vers le binaire ffmpeg utilisé pour l'encodage.
      </p>
    </div>
  </header>

  <div>
    <label for="ffmpeg-path" class="field-label">Chemin vers ffmpeg.exe</label>

    <div class="flex gap-2 mb-2">
      <input
        id="ffmpeg-path"
        type="text"
        bind:value={ffmpegPath}
        oninput={() => onInput(ffmpegPath)}
        placeholder="C:\Outil\ffmpeg\bin\ffmpeg.exe"
        class="field-input flex-1 px-3 py-2"
        class:field-input--error={ffmpegCheck &&
          (!ffmpegCheck.exists || !ffmpegCheck.executable)}
        class:field-input--ok={ffmpegCheck?.exists && ffmpegCheck?.executable}
        aria-describedby="ffmpeg-status"
      />
      <button
        type="button"
        onclick={async () => {
          const selected = await openDialog({
            multiple: false,
            filters: [{ name: "Exécutable", extensions: ["exe", "*"] }],
          });
          if (typeof selected === "string" && selected) {
            onBrowse(selected);
          }
        }}
        class="btn btn-secondary font-mono text-[length:var(--fs-xs)] px-3"
        title="Parcourir"
        aria-label="Choisir le binaire ffmpeg"
      >
        <FolderInput class="w-3.5 h-3.5" />
      </button>
    </div>

    <!-- Badge de statut -->
    <div id="ffmpeg-status" class="ffmpeg-status" aria-live="polite">
      {#if ffmpegChecking}
        <span class="ffmpeg-status--checking">
          <span class="spinner spinner--xs" aria-hidden="true"></span>
          Vérification…
        </span>
      {:else if ffmpegCheck === null}
        <!-- pas encore vérifié -->
      {:else if !ffmpegCheck.exists}
        <span class="ffmpeg-status--error">
          <AlertTriangle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Binaire introuvable — l'encodage échouera
        </span>
      {:else if !ffmpegCheck.executable}
        <span class="ffmpeg-status--error">
          <AlertTriangle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Fichier présent mais non exécutable
        </span>
      {:else}
        <span class="ffmpeg-status--ok">
          <CircleCheck class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ffmpeg {ffmpegCheck.version ?? ""} — OK
        </span>
      {/if}
    </div>

    <button
      type="button"
      onclick={() => ffmpegSetup.open()}
      class="btn btn-secondary mt-3 inline-flex items-center gap-2 px-3"
    >
      <Download class="w-3.5 h-3.5" aria-hidden="true" />
      Détecter ou télécharger FFmpeg…
    </button>
    <button
      type="button"
      onclick={() => onboarding.reopen()}
      class="btn btn-secondary mt-3 ml-2 inline-flex items-center gap-2 px-3"
    >
      Relancer l'assistant de configuration
    </button>
    <button
      type="button"
      onclick={() => tour.start()}
      class="btn btn-secondary mt-3 ml-2 inline-flex items-center gap-2 px-3"
    >
      Revoir la visite guidée
    </button>
  </div>

  <!-- Test de l'encodeur : 1 s d'encodage hevc_nvenc, pour détecter un pilote NVIDIA manquant -->
  <div class="update-box" aria-live="polite">
    <div class="field-label">Encodeur vidéo (NVENC)</div>
    <button
      type="button"
      class="btn btn-secondary inline-flex items-center gap-2 px-3"
      disabled={encTesting || ffmpegChecking || !ffmpegCheck?.executable}
      onclick={testEncoder}
    >
      {#if encTesting}
        <span class="spinner spinner--xs" aria-hidden="true"></span>
        Test en cours…
      {:else}
        <Cpu class="w-3.5 h-3.5" aria-hidden="true" />
        Tester l'encodeur
      {/if}
    </button>

    {#if encResult?.ok}
      <div class="mt-2 ffmpeg-status--ok">
        <CircleCheck class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        hevc_nvenc fonctionne (1 s encodée en {(encResult.durationMs / 1000).toFixed(1)} s)
      </div>
    {:else if encResult}
      <div class="mt-2 ffmpeg-status--error">
        <AlertTriangle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        L'encodeur hevc_nvenc ne fonctionne pas
      </div>
      {#if encResult.hint}<small class="update-note">{encResult.hint}</small>{/if}
      {#if encResult.detail}<pre class="enc-detail">{encResult.detail}</pre>{/if}
    {:else if encError}
      <div class="mt-2 ffmpeg-status--error">
        <AlertTriangle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {encError}
      </div>
    {/if}
  </div>

  <!-- Mise à jour du FFmpeg utilisé (externe ou installé par RenCodeX) -->
  <div class="update-box" aria-live="polite">
    {#if ffmpegSetup.updateChecking}
      <span class="ffmpeg-status--checking">
        <span class="spinner spinner--xs" aria-hidden="true"></span>
        Recherche de mise à jour…
      </span>
    {:else if ffmpegSetup.updateError}
      <span class="ffmpeg-status--error">
        <AlertTriangle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {ffmpegSetup.updateError}
      </span>
    {:else if ffmpegSetup.update?.status === "update_available"}
      <span class="update-text">
        Mise à jour disponible : <strong>{ffmpegSetup.update.installedVersion ?? "?"}</strong>
        → <strong>{ffmpegSetup.update.latestVersion}</strong> (build stable)
      </span>
      {#if !ffmpegSetup.update.isManaged}
        <small class="update-note">
          FFmpeg actuel : {ffmpegSetup.update.installedPath}. Il ne sera pas modifié : la version stable sera
          installée dans %APPDATA%\RenCodeX\ffmpeg et le chemin ci-dessus pointera ensuite vers elle.
        </small>
      {/if}
    {:else if ffmpegSetup.update?.status === "up_to_date"}
      <span class="ffmpeg-status--ok">
        <CircleCheck class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        FFmpeg {ffmpegSetup.update.installedVersion ?? ""} est à jour
      </span>
    {:else if ffmpegSetup.update?.status === "not_installed"}
      <small class="update-note">
        Aucun FFmpeg utilisable trouvé (ni le chemin configuré, ni l'installation RenCodeX) : utilisez « Détecter ou télécharger ».
      </small>
    {:else if ffmpegSetup.update?.status === "unknown"}
      <small class="update-note">
        Version installée ({ffmpegSetup.update.installedVersion ?? "inconnue"}) non comparable à la dernière build stable
        {#if ffmpegSetup.update.latestVersion}({ffmpegSetup.update.latestVersion}){/if}.
      </small>
    {/if}

    {#if ffmpegSetup.update?.status === "update_available" || ffmpegSetup.update?.status === "unknown"}
      {#if ffmpegSetup.update.latestVersion}
        {#if ffmpegSetup.changelog}
          <div class="changelog">
            {#each ffmpegSetup.changelog as sec (sec.version)}
              <h3 class="changelog-ver">FFmpeg {sec.version}</h3>
              <ul>
                {#each sec.items as item}<li>{item}</li>{/each}
              </ul>
            {:else}
              <small class="update-note">Aucune nouveauté listée.</small>
            {/each}
          </div>
        {:else}
          <button
            type="button"
            class="btn btn-secondary mt-2 px-3"
            disabled={ffmpegSetup.changelogLoading}
            onclick={() => ffmpegSetup.loadChangelog()}
          >
            {ffmpegSetup.changelogLoading ? "Chargement…" : "Voir les nouveautés"}
          </button>
          {#if ffmpegSetup.changelogError}
            <small class="update-note">{ffmpegSetup.changelogError}</small>
          {/if}
        {/if}
      {/if}
    {/if}

    <div class="flex gap-2 mt-2">
      <button
        type="button"
        class="btn btn-secondary inline-flex items-center gap-2 px-3"
        disabled={ffmpegSetup.updateChecking || ffmpegSetup.busy}
        onclick={() => ffmpegSetup.checkUpdate()}
      >
        <RefreshCw class="w-3.5 h-3.5" aria-hidden="true" />
        Rechercher une mise à jour
      </button>
      {#if ffmpegSetup.update && ffmpegSetup.update.status !== "not_installed" && ffmpegSetup.update.status !== "up_to_date"}
        <button
          type="button"
          class="btn btn-primary inline-flex items-center gap-2 px-3"
          disabled={ffmpegSetup.busy}
          onclick={() => ffmpegSetup.installUpdate()}
        >
          <Download class="w-3.5 h-3.5" aria-hidden="true" />
          {ffmpegSetup.update.status === "update_available" ? `Installer FFmpeg ${ffmpegSetup.update.latestVersion}` : "Réinstaller la dernière stable"}
        </button>
      {/if}
    </div>
  </div>
</section>

<style>
  .content-section {
    padding: 28px 32px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .section-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 4px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
  }
  .section-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 6px;
  }
  .section-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.6;
    max-width: 380px;
    margin: 0;
  }

  .field-label {
    display: block;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    margin-bottom: 4px;
  }
  .field-input {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    color: var(--color-text);
    border-radius: var(--radius-sm);
    outline: none;
    transition: border-color calc(0.12s * var(--motion-scale, 1));
  }
  .field-input:focus {
    border-color: var(--color-accent);
  }
  .field-input--error {
    border-color: var(--color-danger) !important;
  }
  .field-input--ok {
    border-color: var(--color-success) !important;
  }

  .ffmpeg-status {
    min-height: 20px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
  }
  .ffmpeg-status--checking,
  .ffmpeg-status--ok,
  .ffmpeg-status--error {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .ffmpeg-status--checking {
    color: var(--color-subtext);
  }
  .ffmpeg-status--ok {
    color: var(--color-success);
  }
  .ffmpeg-status--error {
    color: var(--color-danger);
  }

  .update-box {
    padding-top: 16px;
    border-top: 1px solid var(--color-border);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
  }
  .update-text { color: var(--color-text); }
  .update-note { display: block; color: var(--color-subtext); line-height: 1.5; max-width: 420px; }

  .enc-detail {
    margin: 8px 0 0;
    padding: 8px 10px;
    max-width: 100%;
    overflow-x: auto;
    white-space: pre-wrap;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    color: var(--color-subtext);
    font-size: var(--fs-xs);
  }
  .changelog {
    margin-top: 10px;
    max-height: 260px;
    overflow-y: auto;
    padding: 10px 12px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
  }
  .changelog-ver { font-weight: 600; color: var(--color-text); margin: 8px 0 4px; }
  .changelog-ver:first-child { margin-top: 0; }
  .changelog ul { margin: 0; padding-left: 16px; color: var(--color-subtext); line-height: 1.5; }

  .spinner--xs {
    display: inline-block;
    width: 10px;
    height: 10px;
    border: 1.5px solid color-mix(in srgb, currentColor 30%, transparent);
    border-top-color: currentColor;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
