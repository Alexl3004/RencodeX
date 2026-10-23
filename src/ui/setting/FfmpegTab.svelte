<script lang="ts">
  import Loader from "$components/Loader.svelte";
  import { FolderInput, AlertTriangle, CircleCheck, Download, RefreshCw, Cpu } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { onboarding } from "$lib/stores/app/onboarding.svelte";
  import { tour } from "$lib/stores/app/tour.svelte";
  import { ffmpegSetup } from "$lib/stores/app/ffmpegSetup.svelte";
  import { Button, Field, Note, SettingGroup, SettingRow } from "$components/base";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";

  type FfmpegCheckResult = {
    path: string;
    exists: boolean;
    executable: boolean;
    version: string | null;
  };

  let {
    ffmpegPath = $bindable(),
    envOverride = false,
    ffmpegCheck,
    ffmpegChecking,
    onInput,
    onBrowse,
  }: {
    ffmpegPath: string;
    /** `RENCODEX_FFMPEG_PATH` est définie et prend le pas sur le chemin saisi. */
    envOverride?: boolean;
    ffmpegCheck: FfmpegCheckResult | null;
    ffmpegChecking: boolean;
    onInput: (path: string) => void;
    onBrowse: (path: string) => void;
  } = $props();

  // ── Test de l'encodeur (hevc_nvenc / h264_nvenc) ──
  type EncoderTest = { ok: boolean; durationMs: number; hint: string | null; detail: string };
  const ENCODERS = [
    { codec: "hevc", name: "hevc_nvenc", label: "H.265" },
    { codec: "h264", name: "h264_nvenc", label: "H.264" },
  ] as const;
  type TestCodec = (typeof ENCODERS)[number]["codec"];
  /** Codec en cours de test (un seul à la fois : NVENC est lancé sur le même GPU). */
  let encTesting = $state<TestCodec | null>(null);
  let encResults = $state<Record<TestCodec, EncoderTest | null>>({ hevc: null, h264: null });
  let encErrors = $state<Record<TestCodec, string | null>>({ hevc: null, h264: null });

  async function testEncoder(codec: TestCodec) {
    encTesting = codec;
    encResults[codec] = null;
    encErrors[codec] = null;
    try {
      encResults[codec] = await invoke<EncoderTest>("test_encoder", { path: ffmpegPath, codec });
    } catch (e) {
      encErrors[codec] = typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
    } finally {
      encTesting = null;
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

  <SettingGroup title="Binaire FFmpeg">
    <SettingRow title="Chemin vers ffmpeg.exe" for="ffmpeg-path" stacked>
      <div class="path-line">
        <Field
          id="ffmpeg-path"
          mono
          bind:value={ffmpegPath}
          oninput={() => onInput(ffmpegPath)}
          placeholder="C:\Outil\ffmpeg\bin\ffmpeg.exe"
          class={"flex-1 " + (ffmpegCheck?.exists && ffmpegCheck?.executable ? "ffmpeg-field--ok" : "")}
          invalid={!!ffmpegCheck && (!ffmpegCheck.exists || !ffmpegCheck.executable)}
          aria-describedby="ffmpeg-status"
        />
        <Button
          variant="secondary"
          title="Parcourir"
          aria-label="Choisir le binaire ffmpeg"
          onclick={async () => {
            const selected = await openDialog({
              multiple: false,
              filters: [{ name: "Exécutable", extensions: ["exe", "*"] }],
            });
            if (typeof selected === "string" && selected) onBrowse(selected);
          }}
        >
          <FolderInput class="w-3.5 h-3.5" />
        </Button>
      </div>
      {#snippet below()}
        <div id="ffmpeg-status" class="status-slot" aria-live="polite">
          {#if ffmpegChecking}
            <span class="ffmpeg-status--checking"><Loader size={10} /> Vérification…</span>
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
        {#if envOverride}
          <Note>Surchargé par <code>RENCODEX_FFMPEG_PATH</code> : cette variable prend le pas sur le chemin saisi ici.</Note>
        {/if}
      {/snippet}
    </SettingRow>

    <SettingRow title="Détecter ou télécharger FFmpeg" description="Cherche une installation existante ou installe la dernière version stable.">
      <Button variant="secondary" onclick={() => ffmpegSetup.open()}>
        <Download class="w-3.5 h-3.5" aria-hidden="true" /> Détecter ou télécharger FFmpeg…
      </Button>
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Assistants">
    <SettingRow title="Assistant de configuration" description="Rouvre les étapes de premier démarrage (FFmpeg, dossier de sortie…).">
      <Button variant="secondary" onclick={() => onboarding.reopen()}>Relancer l'assistant de configuration</Button>
    </SettingRow>
    <SettingRow title="Visite guidée" description="Présentation des principales zones de l'application.">
      <Button variant="secondary" onclick={() => tour.start()}>Revoir la visite guidée</Button>
    </SettingRow>
  </SettingGroup>

  <!-- Test de l'encodeur : 1 s d'encodage (hevc_nvenc ou h264_nvenc), pour détecter un pilote NVIDIA manquant -->
  <SettingGroup title="Encodeur vidéo (NVENC)">
    <SettingRow title="Tester l'encodeur" description="Encode 1 s avec hevc_nvenc (H.265) ou h264_nvenc (H.264) pour détecter un pilote NVIDIA manquant ou incompatible.">
      {#each ENCODERS as enc (enc.codec)}
        <Button
          variant="secondary"
          disabled={encTesting !== null || ffmpegChecking || !ffmpegCheck?.executable}
          onclick={() => testEncoder(enc.codec)}
        >
          {#if encTesting === enc.codec}
            <Loader size={10} /> Test en cours…
          {:else}
            <Cpu class="w-3.5 h-3.5" aria-hidden="true" /> Tester {enc.label}
          {/if}
        </Button>
      {/each}
      {#snippet below()}
        {#if ENCODERS.some((e) => encResults[e.codec] || encErrors[e.codec])}
          <div class="status-slot" aria-live="polite">
            {#each ENCODERS as enc (enc.codec)}
              {@const res = encResults[enc.codec]}
              {@const err = encErrors[enc.codec]}
              {#if res?.ok}
                <span class="ffmpeg-status--ok">
                  <CircleCheck class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {enc.name} fonctionne (1 s encodée en {(res.durationMs / 1000).toFixed(1)} s)
                </span>
              {:else if res}
                <span class="ffmpeg-status--error">
                  <AlertTriangle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  L'encodeur {enc.name} ne fonctionne pas
                </span>
                {#if res.hint}<small class="update-note">{res.hint}</small>{/if}
                {#if res.detail}<pre class="enc-detail mono">{res.detail}</pre>{/if}
              {:else if err}
                <span class="ffmpeg-status--error">
                  <AlertTriangle class="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {enc.name} : {err}
                </span>
              {/if}
            {/each}
          </div>
        {/if}
      {/snippet}
    </SettingRow>
  </SettingGroup>

  <!-- Mise à jour du FFmpeg utilisé (externe ou installé par RenCodeX) -->
  <SettingGroup title="Mise à jour">
    <SettingRow title="Version de FFmpeg" description="Compare la version utilisée à la dernière build stable.">
      <Button
        variant="secondary"
        disabled={ffmpegSetup.updateChecking || ffmpegSetup.busy}
        onclick={() => ffmpegSetup.checkUpdate()}
      >
        <RefreshCw class="w-3.5 h-3.5" aria-hidden="true" /> Rechercher une mise à jour
      </Button>
      {#if ffmpegSetup.update && ffmpegSetup.update.status !== "not_installed" && ffmpegSetup.update.status !== "up_to_date"}
        <Button variant="primary" disabled={ffmpegSetup.busy} onclick={() => ffmpegSetup.installUpdate()}>
          <Download class="w-3.5 h-3.5" aria-hidden="true" />
          {ffmpegSetup.update.status === "update_available" ? `Installer FFmpeg ${ffmpegSetup.update.latestVersion}` : "Réinstaller la dernière stable"}
        </Button>
      {/if}
      {#snippet below()}
        {#if ffmpegSetup.updateChecking || ffmpegSetup.updateError || ffmpegSetup.update}
          <div class="status-slot" aria-live="polite">
            {#if ffmpegSetup.updateChecking}
              <span class="ffmpeg-status--checking"><Loader size={10} /> Recherche de mise à jour…</span>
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
                  <div>
                    <Button variant="secondary" size="sm" disabled={ffmpegSetup.changelogLoading} onclick={() => ffmpegSetup.loadChangelog()}>
                      {ffmpegSetup.changelogLoading ? "Chargement…" : "Voir les nouveautés"}
                    </Button>
                  </div>
                  {#if ffmpegSetup.changelogError}
                    <small class="update-note">{ffmpegSetup.changelogError}</small>
                  {/if}
                {/if}
              {/if}
            {/if}
          </div>
        {/if}
      {/snippet}
    </SettingRow>
  </SettingGroup>
</section>

<style>
  .content-section {
    padding: var(--win-pad-page, 28px 32px);
    display: flex;
    flex-direction: column;
    gap: var(--win-gap, 24px);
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

  .path-line { display: flex; gap: var(--sp-3); width: 100%; }
  .path-line :global(.flex-1) { flex: 1; min-width: 0; }
  .path-line :global(.ffmpeg-field--ok) { border-color: var(--color-success); }

  .status-slot { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; font-size: var(--fs-xs); }
  .status-slot:empty { display: none; }
  .ffmpeg-status--checking,
  .ffmpeg-status--ok,
  .ffmpeg-status--error { display: inline-flex; align-items: center; gap: 5px; }
  .ffmpeg-status--checking { color: var(--color-subtext); }
  .ffmpeg-status--ok { color: var(--color-success); }
  .ffmpeg-status--error { color: var(--color-danger); }

  .update-text { color: var(--color-text); }
  .update-note { display: block; color: var(--color-subtext); line-height: 1.5; max-width: 520px; }

  .enc-detail {
    margin: 0;
    padding: 8px 10px;
    max-width: 100%;
    overflow-x: auto;
    white-space: pre-wrap;
    background: var(--color-field);
    border: 1px solid var(--color-border);
    border-radius: var(--r-ctl);
    color: var(--color-subtext);
    font-size: var(--fs-xs);
  }
  .changelog {
    max-height: 260px;
    overflow-y: auto;
    width: 100%;
    padding: 10px 12px;
    background: var(--color-field);
    border: 1px solid var(--color-border);
    border-radius: var(--r-ctl);
  }
  .changelog-ver { font-weight: 600; color: var(--color-text); margin: 8px 0 4px; }
  .changelog-ver:first-child { margin-top: 0; }
  .changelog ul { margin: 0; padding-left: 16px; color: var(--color-subtext); line-height: 1.5; }
</style>
