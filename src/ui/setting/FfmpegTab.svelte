<!-- FfmpegTab.svelte — Paramètres › FFmpeg : état en tête, puis programme et mises à jour. Le test détaillé des encodeurs est dans Paramètres › Matériel.
     Le chemin s'applique tout seul dès qu'il est valide (voir SettingsFfmpegWindow). -->
<script lang="ts">
  import { SquareTerminal } from "@lucide/svelte";
  import { ffmpegSetup } from "#lib/stores/app/ffmpegSetup.svelte";
  import { ffmpegAutoUpdate } from "#lib/stores/app/ffmpegAutoUpdate.svelte";
  import { encoderTest, NVENC_ENCODERS } from "#lib/stores/app/encoderTest.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { Button, Field, Switch } from "#components/base";
  import ServiceFoot from "./service/ServiceFoot.svelte";
  import ServiceGrid from "./service/ServiceGrid.svelte";
  import ServiceHeader from "./service/ServiceHeader.svelte";
  import ServicePage from "./service/ServicePage.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";
  import ServiceRow from "./service/ServiceRow.svelte";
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

  const c = $derived(ffmpegCheck);
  const ready = $derived(!!c?.exists && c.executable);
  const update = $derived(ffmpegSetup.update);
  const available = $derived(update?.status === "update_available");
  /** Une version stable peut être installée (plus récente, ou installée non comparable). */
  const installable = $derived(available || update?.status === "unknown");

  const title = $derived(ready ? (update?.status === "up_to_date" ? "FFmpeg est prêt et à jour" : "FFmpeg est prêt") : !c ? (ffmpegChecking ? "Vérification de FFmpeg…" : "FFmpeg n'est pas vérifié") : c.exists ? "FFmpeg ne peut pas démarrer" : "FFmpeg est introuvable");
  const detail = $derived(
    ready
      ? [c?.version ? `Version ${c.version}` : "", available ? `La ${update?.latestVersion} est disponible` : update?.status === "up_to_date" ? "À jour" : ""].filter(Boolean).join(" · ")
      : c ? "Aucun encodage ne peut démarrer" : ffmpegPath || "Détection automatique",
  );
  const status = $derived(
    ffmpegChecking ? { text: "Vérification…", tone: "" }
    : !c ? { text: "", tone: "" }
    : !c.exists ? { text: "Introuvable, l'encodage échouera", tone: "ko" }
    : !c.executable ? { text: "Fichier présent mais non exécutable", tone: "ko" }
    : { text: "Valide", tone: "ok" },
  );

  /** « 7.0.2 » plutôt que « 7.0.2-full_build-www.gyan.dev » ; une build sans numéro garde son nom. */
  const shortVersion = $derived(c?.version?.match(/^\d+(\.\d+)+/)?.[0] ?? c?.version ?? "Inconnue");
  const encodersText = $derived.by(() => {
    if (encoderTest.testing) return "Test en cours…";
    const done = NVENC_ENCODERS.filter((e) => encoderTest.results[e.codec] || encoderTest.errors[e.codec]);
    const ok = done.filter((e) => encoderTest.results[e.codec]?.ok).map((e) => e.label);
    const bad = done.filter((e) => !encoderTest.results[e.codec]?.ok).map((e) => e.label);
    return [ok.length && `${ok.join(" et ")} ${ok.length > 1 ? "fonctionnent" : "fonctionne"}`, bad.length && `${bad.join(" et ")} : échec`].filter(Boolean).join(". ") || "Pas encore testés";
  });
  const encodersFail = $derived(NVENC_ENCODERS.some((e) => encoderTest.errors[e.codec] || (encoderTest.results[e.codec] && !encoderTest.results[e.codec]?.ok)));

  const updateSide = $derived(
    ffmpegSetup.updateChecking ? { text: "Recherche…", tone: "" }
    : ffmpegSetup.updateError ? { text: "Échec", tone: "ko" }
    : available ? { text: "Disponible", tone: "warn" }
    : update?.status === "up_to_date" ? { text: "À jour", tone: "ok" }
    : { text: update ? "Inconnue" : "Non vérifiée", tone: "" },
  );
  const updateNote = $derived.by(() => {
    if (!update) return "Recherchez une mise à jour pour voir la dernière version et ses nouveautés.";
    if (update.status === "not_installed") return "Aucun FFmpeg utilisable trouvé, ni au chemin configuré, ni installé par RenCodeX.";
    if (update.status === "up_to_date") return "Vous utilisez la dernière version stable.";
    const compare = update.status === "unknown" ? `La version installée (${update.installedVersion ?? "inconnue"}) n'est pas comparable à la dernière stable. ` : "";
    return compare + (update.isManaged ? "Installé par RenCodeX : il sera remplacé." : `Votre FFmpeg (${update.installedPath}) ne sera pas modifié. La version stable ira dans %APPDATA%\\RenCodeX\\ffmpeg et le chemin pointera vers elle.`);
  });

  async function browse() {
    const selected = await openDialog({ multiple: false, filters: [{ name: "Exécutable", extensions: ["exe", "*"] }] });
    if (typeof selected === "string" && selected) onBrowse(selected);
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

<ServicePage label="FFmpeg">
  {#snippet header()}
    <ServiceHeader {title} {detail} instant color="var(--color-{ready ? 'success' : c ? 'danger' : 'subtext'})"
      alert={c && !ready ? { title: c.exists ? "Ce fichier n'est pas exécutable." : "Rien à ce chemin.", text: "Corrigez-le, ou laissez RenCodeX trouver ou télécharger FFmpeg.", tone: "danger" } : null}>
      {#snippet mark()}<SquareTerminal class="ico" />{/snippet}
      {#snippet actions()}<Button variant="secondary" busy={ffmpegSetup.updateChecking} disabled={ffmpegSetup.updateChecking || ffmpegSetup.busy} onclick={() => ffmpegSetup.checkUpdate()}>Rechercher une mise à jour</Button>{/snippet}
      {#snippet alertActions()}<Button variant="secondary" size="sm" onclick={() => ffmpegSetup.open()}>Détecter ou télécharger…</Button>{/snippet}
    </ServiceHeader>
  {/snippet}

  <ServiceGrid>
    <ServicePanel title="Programme" note="C'est lui qui lit et encode vos vidéos">
      <div class="path">
        <label for="ffmpeg-path">Emplacement</label>
        <div class="path-line">
          <Field id="ffmpeg-path" mono bind:value={ffmpegPath} oninput={() => onInput(ffmpegPath)} placeholder="C:\Outil\ffmpeg\bin\ffmpeg.exe" spellcheck="false"
            invalid={!!c && !ready} aria-describedby="ffmpeg-status" />
          <Button variant="secondary" aria-label="Choisir le binaire ffmpeg" onclick={browse}>Parcourir</Button>
        </div>
        <small id="ffmpeg-status" class={status.tone} aria-live="polite">{status.text}</small>
      </div>
      <ServiceRow label="Version" detail={ready ? c?.path : "Aucun FFmpeg utilisable"}><span class="ver mono" title={c?.version ?? undefined}>{ready ? shortVersion : "—"}</span></ServiceRow>
      <ServiceRow label="Encodeurs NVIDIA" detail={encodersText} tone={encodersFail ? "error" : undefined} wrap>
        <Button variant="secondary" onclick={() => void windows.open({ id: "settings-hardware" })}>Ouvrir Matériel</Button>
      </ServiceRow>
      <ServiceRow label="Chercher un autre FFmpeg" detail="Sur ce PC, ou en téléchargeant la version stable" wrap>
        <Button variant="secondary" aria-label="Détecter ou télécharger FFmpeg" onclick={() => ffmpegSetup.open()}>Détecter…</Button>
      </ServiceRow>
      <ServiceFoot tone={envOverride ? "warn" : undefined}
        note={envOverride ? "La variable RENCODEX_FFMPEG_PATH passe avant l'emplacement choisi ici." : "La variable RENCODEX_FFMPEG_PATH, si elle existe, passe avant cet emplacement."} />
    </ServicePanel>

    <ServicePanel title="Mises à jour">
      {#snippet actions()}<span class={["side", updateSide.tone]}>{updateSide.text}</span>{/snippet}
      <ServiceRow label="Installer automatiquement" detail="Au démarrage, hors encodage. Jamais un FFmpeg que vous avez installé vous-même" wrap>
        <Switch label="Installer automatiquement les mises à jour" checked={ffmpegAutoUpdate.enabled} onchange={(v: boolean) => ffmpegAutoUpdate.set(v)} />
      </ServiceRow>
      <ServiceRow label="Dernière version stable" detail={ffmpegSetup.updateError ?? updateNote} tone={ffmpegSetup.updateError ? "error" : undefined} wrap><b>{update?.latestVersion ?? "—"}</b></ServiceRow>
      <div class="news">
        {#if ffmpegSetup.changelog}
          {#each ffmpegSetup.changelog as sec (sec.version)}
            <h3>Nouveautés de FFmpeg {sec.version}</h3>
            <ul>{#each sec.items as item}<li>{item}</li>{/each}</ul>
          {:else}<p>Aucune nouveauté listée.</p>{/each}
        {:else if installable && update?.latestVersion}
          <Button variant="secondary" size="sm" disabled={ffmpegSetup.changelogLoading} onclick={() => ffmpegSetup.loadChangelog()}>{ffmpegSetup.changelogLoading ? "Chargement…" : "Voir les nouveautés"}</Button>
          {#if ffmpegSetup.changelogError}<p class="ko">{ffmpegSetup.changelogError}</p>{/if}
        {:else}<p>Les nouveautés s'affichent ici quand une version plus récente est trouvée.</p>{/if}
      </div>
      <ServiceFoot>
        <Button variant="primary" disabled={!installable || ffmpegSetup.busy} onclick={() => ffmpegSetup.installUpdate()}>
          {available ? `Installer FFmpeg ${update?.latestVersion}` : installable ? "Réinstaller la dernière stable" : "Installer la mise à jour"}
        </Button>
      </ServiceFoot>
    </ServicePanel>
  </ServiceGrid>
</ServicePage>

<style>
  :global(p) + .path { margin-top: var(--sp-4); }
  .path { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-3); padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); font-size: var(--fs-body-lg); color: var(--color-text); }
  .path-line { display: flex; gap: var(--sp-4); }
  .path-line :global(.ctl-input) { flex: 1 1 0; min-width: 0; }
  small { min-height: 1.42em; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .side { flex: none; font-size: var(--fs-sm); color: var(--color-subtext); }
  .side.ok, small.ok { color: var(--color-success); }
  .side.warn { color: var(--color-warning); }
  .side.ko, small.ko, p.ko { color: var(--color-danger); }
  .ver { flex: 0 1 auto; min-width: 0; max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); }
  .news { flex: 1 1 0; margin-bottom: var(--sp-5); min-height: calc(var(--ctl-h-lg) * 3); overflow-y: auto; padding: var(--sp-5) var(--sp-6); background: var(--color-layer-0); border-radius: var(--r-ctl); font-size: var(--fs-sm); }
  .news h3 { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .news ul { margin: var(--sp-2) 0 var(--sp-5); padding-left: var(--sp-6); list-style: disc; line-height: 1.5; color: var(--color-subtext); }
  .news p { margin: 0; line-height: 1.42; color: var(--color-subtext); }
  .news p.ko { margin-top: var(--sp-3); color: var(--color-danger); }
  b { font-weight: 600; font-variant-numeric: tabular-nums; }
</style>
