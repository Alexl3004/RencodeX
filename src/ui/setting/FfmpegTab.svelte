<script lang="ts">
  import { FFMPEG_HELP } from "#lib/ui/settingsHelp";
  import { frNum } from "#lib/utils";
  import Loader from "#components/Loader.svelte";
  import { FolderInput, AlertTriangle, CircleCheck, Download, RefreshCw, Cpu } from "@lucide/svelte";
  import { ffmpegSetup } from "#lib/stores/app/ffmpegSetup.svelte";
  import { ffmpegAutoUpdate } from "#lib/stores/app/ffmpegAutoUpdate.svelte";
  import { encoderTest, NVENC_ENCODERS, type TestCodec } from "#lib/stores/app/encoderTest.svelte";
  import { Button, Field, Note, SettingGrid, SettingGroup, SettingPage, SettingRow, SettingStats, Switch } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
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

  // ── Test de l'encodeur (hevc_nvenc / h264_nvenc) : résultat partagé avec la Vue d'ensemble ──
  const ENCODERS = NVENC_ENCODERS;
  const testEncoder = (codec: TestCodec) => encoderTest.test(codec, ffmpegPath);

  // ── Direction B : chiffres clés en tête de page ──
  const stats = $derived.by((): StatItem[] => {
    const c = ffmpegCheck;
    const bin: StatItem = ffmpegChecking
      ? { label: "Binaire", value: "Vérification…", tone: "busy" }
      : !c ? { label: "Binaire", value: "Non vérifié", tone: "off" }
      : !c.exists ? { label: "Binaire", value: "Introuvable", detail: c.path || undefined, tone: "error" }
      : !c.executable ? { label: "Binaire", value: "Non exécutable", detail: c.path, tone: "error" }
      : { label: "Binaire", value: "Prêt", detail: c.version ?? c.path, tone: "ok", mono: true };
    const done = ENCODERS.filter((e) => encoderTest.results[e.codec] || encoderTest.errors[e.codec]);
    const ok = done.filter((e) => encoderTest.results[e.codec]?.ok).length;
    const nv: StatItem = encoderTest.testing
      ? { label: "Encodeur NVENC", value: "Test…", tone: "busy" }
      : done.length === 0 ? { label: "Encodeur NVENC", value: "Non testé", detail: "H.265 et H.264", tone: "off" }
      : { label: "Encodeur NVENC", value: `${ok} / ${done.length} OK`, detail: done.map((e) => e.label).join(" · "), tone: ok === done.length ? "ok" : ok ? "warn" : "error" };
    const u = ffmpegSetup.update;
    const upd: StatItem = ffmpegSetup.updateChecking
      ? { label: "Mise à jour", value: "Recherche…", tone: "busy" }
      : !u ? { label: "Mise à jour", value: "Non vérifiée", tone: "off" }
      : u.status === "update_available" ? { label: "Mise à jour", value: `${u.latestVersion} disponible`, detail: "Build stable", tone: "warn" }
      : u.status === "up_to_date" ? { label: "Mise à jour", value: "À jour", tone: "ok" }
      : { label: "Mise à jour", value: "Inconnue", tone: "off" };
    const auto: StatItem = { label: "Installation auto", value: ffmpegAutoUpdate.enabled ? "Activée" : "Désactivée", detail: "Au démarrage", tone: ffmpegAutoUpdate.enabled ? "ok" : "off" };
    return [bin, nv, upd, auto];
  });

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

<SettingPage title="FFmpeg" nav heading description="Le binaire utilisé pour analyser et encoder, et le test de l'encodeur NVIDIA.">

  <SettingStats items={stats} label="État de FFmpeg" />
  <SettingGrid>
  <SettingGroup title="Binaire FFmpeg" boxed>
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
          <FolderInput class="ico" />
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
              <AlertTriangle class="ico-sm shrink-0" aria-hidden="true" />
              Binaire introuvable — l'encodage échouera
            </span>
          {:else if !ffmpegCheck.executable}
            <span class="ffmpeg-status--error">
              <AlertTriangle class="ico-sm shrink-0" aria-hidden="true" />
              Fichier présent mais non exécutable
            </span>
          {:else}
            <span class="ffmpeg-status--ok">
              <CircleCheck class="ico-sm shrink-0" aria-hidden="true" />
              Binaire valide
            </span>
          {/if}
        </div>
        {#if envOverride}
          <Note>Surchargé par <code>RENCODEX_FFMPEG_PATH</code> : cette variable prend le pas sur le chemin saisi ici.</Note>
        {/if}
      {/snippet}
    </SettingRow>

    <SettingRow title="Détecter ou télécharger FFmpeg">
      <Button variant="secondary" onclick={() => ffmpegSetup.open()}>
        <Download class="ico" aria-hidden="true" /> Détecter ou télécharger FFmpeg…
      </Button>
    </SettingRow>
  </SettingGroup>

  <!-- Test de l'encodeur : 1 s d'encodage (hevc_nvenc ou h264_nvenc), pour détecter un pilote NVIDIA manquant -->
  <SettingGroup title="Encodeur vidéo (NVENC)" boxed>
    <SettingRow title="Tester l'encodeur" help={FFMPEG_HELP.testEncoder} description="Encode 1 s (hevc_nvenc / h264_nvenc) pour détecter un pilote NVIDIA manquant.">
      {#each ENCODERS as enc (enc.codec)}
        <Button
          variant="secondary"
          disabled={encoderTest.testing !== enc.codec && (encoderTest.testing !== null || ffmpegChecking || !ffmpegCheck?.executable)}
          busy={encoderTest.testing === enc.codec}
          onclick={() => testEncoder(enc.codec)}
        >
          <Cpu class="ico" aria-hidden="true" /> Tester {enc.label}
        </Button>
      {/each}
      {#snippet below()}
        {#if ENCODERS.some((e) => encoderTest.results[e.codec] || encoderTest.errors[e.codec])}
          <div class="status-slot" aria-live="polite">
            {#each ENCODERS as enc (enc.codec)}
              {@const res = encoderTest.results[enc.codec]}
              {@const err = encoderTest.errors[enc.codec]}
              {#if res?.ok}
                <span class="ffmpeg-status--ok">
                  <CircleCheck class="ico-sm shrink-0" aria-hidden="true" />
                  {enc.name} fonctionne (1 s encodée en {frNum(res.durationMs / 1000, 1)} s)
                </span>
              {:else if res}
                <span class="ffmpeg-status--error">
                  <AlertTriangle class="ico-sm shrink-0" aria-hidden="true" />
                  L'encodeur {enc.name} ne fonctionne pas
                </span>
                {#if res.hint}<small class="update-note">{res.hint}</small>{/if}
                {#if res.detail}<pre class="enc-detail mono">{res.detail}</pre>{/if}
              {:else if err}
                <span class="ffmpeg-status--error">
                  <AlertTriangle class="ico-sm shrink-0" aria-hidden="true" />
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
  <SettingGroup title="Mise à jour" boxed wide>
    <!-- Maquette L5-04 : mise à jour automatique (au démarrage, FFmpeg installé par RenCodeX seulement). -->
    <SettingRow title="Installer automatiquement les mises à jour"
      description="Au démarrage, installe la dernière build stable si le FFmpeg utilisé est celui installé par RenCodeX et qu'aucun encodage ne tourne. Un FFmpeg externe n'est jamais remplacé.">
      <Switch label="Installer automatiquement les mises à jour" checked={ffmpegAutoUpdate.enabled} onchange={(v: boolean) => ffmpegAutoUpdate.set(v)} />
    </SettingRow>
    <SettingRow title="Version de FFmpeg" description={ffmpegCheck?.exists && ffmpegCheck.version ? ffmpegCheck.version : undefined}>
      <Button
        variant="secondary"
        disabled={ffmpegSetup.updateChecking || ffmpegSetup.busy}
        onclick={() => ffmpegSetup.checkUpdate()}
      >
        <RefreshCw class="ico" aria-hidden="true" /> Rechercher une mise à jour
      </Button>
      {#if ffmpegSetup.update && ffmpegSetup.update.status !== "not_installed" && ffmpegSetup.update.status !== "up_to_date"}
        <Button variant="primary" disabled={ffmpegSetup.busy} onclick={() => ffmpegSetup.installUpdate()}>
          <Download class="ico" aria-hidden="true" />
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
                <AlertTriangle class="ico-sm shrink-0" aria-hidden="true" />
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
                <CircleCheck class="ico-sm shrink-0" aria-hidden="true" />
                À jour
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
  </SettingGrid>
</SettingPage>

<style>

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
