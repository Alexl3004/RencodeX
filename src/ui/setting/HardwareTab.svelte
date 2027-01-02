<!--
  HardwareTab — matériel de la machine : processeur, cartes graphiques, mémoire, système, encodeurs NVENC et disques.
  Les encodeurs sont essayés pour de vrai (1 s chacun) à la première ouverture, jamais pendant un encodage ; le résultat
  est partagé avec la Vue d'ensemble et Paramètres › FFmpeg et gardé jusqu'à la fermeture de l'app.
  Page de lecture : trois panneaux de même hauteur, dont les lignes se partagent la place.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Cpu } from "@lucide/svelte";
  import { Button } from "#components/base";
  import ServiceFoot from "#components/setting/service/ServiceFoot.svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { encoderTest, HARDWARE_ENCODERS } from "#lib/stores/app/encoderTest.svelte";
  import { encoderState, hardwareReport, hardwareRows, temporalAqNote, volumeRows, type HardwareInfo } from "#lib/stores/app/hardwareModel";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { appLog } from "#lib/stores/app/appLog";

  /** `undefined` = lecture en cours ; `null` = lecture impossible. */
  let info = $state.raw<HardwareInfo | null | undefined>(undefined);
  const loading = $derived(info === undefined);

  onMount(async () => {
    try {
      info = await invoke<HardwareInfo>("read_hardware_info");
    } catch (e) {
      appLog(`Lecture du matériel impossible : ${String(e)}`, "warn");
      info = null;
    }
  });

  // Une seule fois par ouverture de la page, dès que le GPU est libre.
  let started = false;
  $effect(() => {
    if (encoder.encoding || encoderTest.testing || started) return;
    started = true;
    void encoderTest.testMissing();
  });

  const rows = $derived(hardwareRows(info ?? null));
  const volumes = $derived(volumeRows(info ?? null));
  const encoders = $derived(HARDWARE_ENCODERS.map((e) => ({
    ...e,
    state: encoderState(encoderTest.results[e.codec], encoderTest.errors[e.codec], encoderTest.testing === e.codec, encoder.encoding),
    aq: e.codec !== "av1" && encoderTest.results[e.codec]?.ok ? temporalAqNote(encoderTest.temporalAq[e.codec]) : "",
  })));

  // H.265 est l'encodeur de RenCodeX : c'est lui qui décide de l'état affiché.
  const head = $derived.by(() => {
    const [hevc, h264] = encoders;
    const gpu = info?.measured_gpu ?? info?.gpus.find((g) => g.nvidia)?.name ?? null;
    const usable = [hevc, h264].filter((e) => e.state.tone === "ok").map((e) => e.label);
    const detail = [gpu ?? (loading ? "Lecture du matériel…" : "Aucune carte NVIDIA trouvée"), usable.length ? `${usable.join(" et ")} ${usable.length > 1 ? "utilisables" : "utilisable"}` : hevc.state.note].filter(Boolean).join(", ");
    if (hevc.state.tone === "ok") return { title: "Cette carte graphique peut encoder", color: "success", detail };
    if (encoderTest.testing) return { title: "Test des encodeurs en cours", color: "subtext2", detail };
    if (hevc.state.tone === "error" || encoderTest.results.hevc) return { title: "Cette carte graphique ne peut pas encoder en H.265", color: "danger", detail };
    return { title: encoder.encoding ? "Encodeurs testés après l'encodage en cours" : "Encodeurs non testés", color: "subtext2", detail };
  });

  async function copy() {
    const text = hardwareReport(info ?? null, encoders.map((e) => ({ label: e.label, value: [e.state.value, e.aq].filter(Boolean).join(" · ") })));
    try {
      await navigator.clipboard.writeText(text);
      notice.show("Détail du matériel copié");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
      notice.show("Copie impossible : presse-papiers indisponible");
    }
  }
</script>

<ServicePage label="Matériel">
  {#snippet header()}
    <ServiceHeader title={head.title} detail={head.detail} color="var(--color-{head.color})">
      {#snippet mark()}<Cpu class="ico" />{/snippet}
      {#snippet actions()}
        <Button variant="secondary" disabled={loading || encoderTest.testing !== null} onclick={copy}>Copier le détail</Button>
        <Button variant="secondary" disabled={encoder.encoding || encoderTest.testing !== null} onclick={() => void encoderTest.retestAll()}
          title="Utile après une mise à jour du pilote ou de FFmpeg">Tester les encodeurs</Button>
      {/snippet}
    </ServiceHeader>
  {/snippet}
  <ServiceGrid cols="third">
    <ServicePanel title="Ordinateur">
      <dl>
        {#each rows as r (r.id)}
          <div class="row">
            <dt>{r.label}</dt>
            <dd class:off={loading || r.unavailable}>{loading ? "Lecture…" : r.value}{#if r.detail}<small>{r.detail}</small>{/if}</dd>
          </div>
        {/each}
      </dl>
    </ServicePanel>
    <ServicePanel title="Encodeurs NVIDIA">
      <dl>
        {#each encoders as e (e.codec)}
          <div class="row">
            <dt>{e.label}{#if e.codec === "av1"}<small>RenCodeX n'encode pas en AV1</small>{/if}</dt>
            <dd class={e.state.tone}>
              {e.state.value}
              {#if e.state.note}<small>{e.state.note}</small>{/if}
              {#if e.aq}<small title="Améliore les plans fixes. Sans elle, RenCodeX encode normalement.">{e.aq}</small>{/if}
            </dd>
          </div>
        {/each}
      </dl>
      <ServiceFoot note="Un échec vient souvent d'un pilote NVIDIA absent ou trop ancien." />
    </ServicePanel>
    <ServicePanel title="Stockage">
      <dl>
        {#each volumes as v (v.id)}
          <div class="row">
            <dt>{v.label}</dt>
            <dd class:off={v.unavailable}>{v.value}</dd>
            {#if v.usedPct !== null}
              <dd class="bar" role="meter" aria-label="Espace occupé sur {v.label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(v.usedPct)}><span style:width="{v.usedPct}%"></span></dd>
            {/if}
          </div>
        {:else}
          <div class="row"><dt>Disques</dt><dd class="off">{loading ? "Lecture…" : "Indisponible"}</dd></div>
        {/each}
      </dl>
    </ServicePanel>
  </ServiceGrid>
</ServicePage>

<style>
  dl { flex: 1 0 auto; margin: 0; display: flex; flex-direction: column; }
  .row {
    flex: 1 0 auto; min-height: calc(var(--ctl-h-lg) + var(--sp-2)); max-height: calc(var(--ctl-h-lg) * 3); box-sizing: border-box; padding: var(--sp-4) 0;
    display: flex; flex-wrap: wrap; align-items: center; align-content: center; justify-content: space-between; gap: var(--sp-3) var(--sp-5);
    border-top: 1px solid var(--color-border); font-size: var(--fs-body-lg); line-height: 1.42;
  }
  dt { max-width: 62%; color: var(--color-subtext); }
  dd { flex: 1 1 0; min-width: 30%; margin: 0; text-align: right; color: var(--color-text); font-variant-numeric: tabular-nums; user-select: text; }
  small { display: block; font-size: var(--fs-xs); color: var(--color-subtext); }
  dd.off, dd.busy { color: var(--color-subtext); }
  dd.ok { color: var(--color-success); }
  dd.error { color: var(--color-danger); }
  dd.bar { flex: 1 1 100%; height: var(--sp-2); border-radius: var(--sp-1); background: var(--color-track); overflow: hidden; }
  .bar span { display: block; height: 100%; border-radius: inherit; background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); }
</style>
