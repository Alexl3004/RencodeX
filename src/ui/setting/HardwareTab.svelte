<!--
  HardwareTab — matériel de la machine : processeur, cartes graphiques, mémoire, système, encodeurs NVENC et disques.
  Les encodeurs sont essayés pour de vrai (1 s chacun) à la première ouverture, jamais pendant un encodage ; le résultat
  est partagé avec Paramètres › FFmpeg et gardé jusqu'à la fermeture de l'app.
  Page de lecture : deux colonnes de même hauteur, sans défilement à la taille minimale de l'app ; dans une grande
  fenêtre, les lignes se partagent la hauteur au lieu de laisser le bas vide.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Copy, RefreshCw } from "@lucide/svelte";
  import { Button, SettingGroup, SettingPage } from "#components/base";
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

<SettingPage title="Matériel" heading description="Ce que RenCodeX a trouvé sur cet ordinateur." class="hw-page">
  {#snippet actions()}
    <Button variant="secondary" disabled={loading || encoderTest.testing !== null} onclick={copy}>
      <Copy class="ico" aria-hidden="true" /> Copier le détail
    </Button>
    <Button variant="secondary" disabled={encoder.encoding || encoderTest.testing !== null} onclick={() => void encoderTest.retestAll()}
      title="Utile après une mise à jour du pilote ou de FFmpeg">
      <RefreshCw class="ico" aria-hidden="true" /> Tester les encodeurs
    </Button>
  {/snippet}

  <div class="hw">
    <SettingGroup title="Ordinateur" boxed padded class="hw-card">
      <dl class="hw-list">
        {#each rows as r (r.id)}
          <div class="hw-row">
            <dt>{r.label}</dt>
            <dd class:hw-off={loading || r.unavailable}>
              {loading ? "Lecture…" : r.value}
              {#if r.detail}<small>{r.detail}</small>{/if}
            </dd>
          </div>
        {/each}
      </dl>
    </SettingGroup>

    <div class="hw-col">
      <SettingGroup title="Encodeurs NVIDIA (NVENC)" boxed padded class="hw-card hw-card--enc">
        <dl class="hw-list">
          {#each encoders as e (e.codec)}
            <div class="hw-row">
              <dt>{e.label}</dt>
              <dd class:hw-off={e.state.tone === "off" || e.state.tone === "busy"}>
                <span class="hw-state"><span class="hw-dot hw-dot--{e.state.tone}" aria-hidden="true"></span>{e.state.value}</span>
                {#if e.state.note}<small>{e.state.note}</small>{/if}
                {#if e.aq}<small title="Améliore les plans fixes. Sans elle, RenCodeX encode normalement.">{e.aq}</small>{/if}
                {#if e.codec === "av1"}<small>RenCodeX n'encode pas en AV1</small>{/if}
              </dd>
            </div>
          {/each}
        </dl>
      </SettingGroup>

      <SettingGroup title="Stockage" boxed padded class="hw-card">
        <dl class="hw-list">
          {#each volumes as v (v.id)}
            <div class="hw-row">
              <dt>{v.label}</dt>
              <dd class:hw-off={v.unavailable}>{v.value}</dd>
              {#if v.usedPct !== null}
                <dd class="hw-bar" role="meter" aria-label="Espace occupé sur {v.label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(v.usedPct)}>
                  <span class="hw-fill" style:width="{v.usedPct}%"></span>
                </dd>
              {/if}
            </div>
          {:else}
            <div class="hw-row"><dt>Disques</dt><dd class="hw-off">{loading ? "Lecture…" : "Indisponible"}</dd></div>
          {/each}
        </dl>
      </SettingGroup>
    </div>
  </div>
</SettingPage>

<style>
  /* La page prend au moins toute la hauteur ; les cartes puis leurs lignes se la partagent. */
  :global(.hw-page) { min-height: 100%; }
  .hw { flex: 1 0 auto; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-5); }
  .hw-col { min-width: 0; display: flex; flex-direction: column; gap: var(--sp-5); }
  .hw-col > :global(.hw-card) { flex: 2 0 auto; }
  .hw-col > :global(.hw-card--enc) { flex-grow: 3; }
  @container win (min-width: 600px) {
    .hw { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  .hw :global(.hw-card > .sg-body) { flex: 1 0 auto; display: flex; flex-direction: column; padding-block: 0; }

  .hw-list { flex: 1 0 auto; margin: 0; display: flex; flex-direction: column; }
  .hw-row {
    flex: 1 0 auto; padding-block: var(--sp-4);
    display: flex; flex-wrap: wrap; align-items: baseline; align-content: center; justify-content: space-between;
    gap: var(--sp-2) var(--sp-5); font-size: var(--fs-body); line-height: 1.35;
  }
  .hw-row + .hw-row { border-top: 1px solid var(--row-line); }
  @media (min-height: 860px) {
    .hw-row { --hw-small: var(--fs-body); --hw-value: var(--fs-subtitle); --hw-bar: var(--sp-3); font-size: var(--fs-body-lg); }
  }
  .hw-row dt { color: var(--color-subtext); }
  .hw-row dd { flex: 1 1 0; min-width: 60%; margin: 0; text-align: right; font-size: var(--hw-value, inherit); color: var(--color-text); font-variant-numeric: tabular-nums; user-select: text; }
  .hw-row small { display: block; font-size: var(--hw-small, var(--fs-xs)); color: var(--color-subtext); }
  .hw-row dd.hw-off { color: var(--color-subtext); }

  .hw-state { display: inline-flex; align-items: center; gap: var(--sp-3); }
  .hw-dot { flex: none; width: var(--sp-3); height: var(--sp-3); border-radius: 50%; background: var(--color-subtext2); }
  .hw-dot--ok { background: var(--color-success); }
  .hw-dot--error { background: var(--color-danger); }

  .hw-row dd.hw-bar { flex: 1 1 100%; height: var(--hw-bar, var(--sp-2)); border-radius: var(--sp-1); background: var(--color-track); overflow: hidden; }
  .hw-fill { display: block; height: 100%; border-radius: inherit; background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); }
</style>
