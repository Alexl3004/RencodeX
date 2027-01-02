<!-- ResetPanel.svelte — Paramètres › Sauvegardes et réinitialisation › Réinitialiser : les parties à cocher, en trois panneaux, puis
     ce qui reviendra aux valeurs d'origine et les boutons : sélection, apparence seule, toute l'application. Tout se
     confirme en deux clics. -->
<script lang="ts">
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { RESET_SECTIONS, type ResetSectionId } from "#lib/stores/prefs/resetModel";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";
  import ServiceFoot from "./service/ServiceFoot.svelte";
  import ServiceGrid from "./service/ServiceGrid.svelte";
  import ServicePanel from "./service/ServicePanel.svelte";
  import { resetEverything, resetSections } from "#lib/stores/prefs/resetApp";

  const GROUPS: { title: string; ids: ResetSectionId[] }[] = [
    { title: "Interface", ids: ["appearance", "shortcuts", "interface"] },
    { title: "Encodage et nommage", ids: ["naming_encoding", "encode_presets", "audio_presets", "sources", "providers", "tech_tags", "groups"] },
    { title: "Services et dossiers", ids: ["discord", "opensubtitles", "paths", "workspace"] },
  ];
  const sectionsOf = (ids: readonly string[]) => RESET_SECTIONS.filter((s) => ids.includes(s.id));

  const freshSelection = () => Object.fromEntries(RESET_SECTIONS.map((s) => [s.id, s.defaultChecked]));

  let selected = $state<Record<string, boolean>>(freshSelection());
  let confirm = $state(false);
  let busy = $state(false);
  let status = $state<{ ok: boolean; msg: string } | null>(null);
  let confirmTimer: ReturnType<typeof setTimeout> | undefined;

  const chosen = $derived(RESET_SECTIONS.filter((s) => selected[s.id]));
  const count = $derived(chosen.length);
  const hints = $derived(chosen.flatMap((s) => (s.hint ? [s.hint] : [])));
  const locked = $derived(encoder.encoding || encoder.extractingSubs || busy);

  function setAll(on: boolean) {
    for (const s of RESET_SECTIONS) selected[s.id] = on;
    confirm = false;
  }

  /** Boutons « L'apparence seulement » et « Toute l'application » : premier clic = confirmation. */
  let armed = $state<"look" | "all" | null>(null);
  let armTimer: ReturnType<typeof setTimeout> | undefined;
  function arm(what: "look" | "all"): boolean {
    clearTimeout(armTimer);
    if (armed === what) { armed = null; return true; }
    armed = what;
    armTimer = setTimeout(() => (armed = null), 5000);
    return false;
  }
  function resetLook() {
    if (!arm("look")) return;
    appearance.reset();
    status = { ok: true, msg: "L'apparence est revenue aux valeurs d'origine." };
  }
  /** Efface tout puis redémarre l'application. */
  async function resetAll() {
    if (locked || !arm("all")) return;
    busy = true;
    try {
      await resetEverything();
    } catch (e) {
      busy = false;
      status = { ok: false, msg: `Erreur : ${e}` };
      encoder.log(`Erreur remise à zéro complète : ${e}`, "error");
    }
  }

  async function run() {
    if (count === 0 || locked) return;
    // Deux clics : le premier arme la confirmation (3 s), le second exécute.
    if (!confirm) {
      confirm = true;
      clearTimeout(confirmTimer);
      confirmTimer = setTimeout(() => (confirm = false), 3000);
      return;
    }
    clearTimeout(confirmTimer);
    confirm = false;
    busy = true;
    status = null;
    const ids = RESET_SECTIONS.filter((s) => selected[s.id]).map((s) => s.id);
    try {
      await resetSections(ids);
      encoder.log(`Remise à zéro : ${ids.join(", ")}`, "success");
      status = { ok: true, msg: `${count} partie${count > 1 ? "s" : ""} remise${count > 1 ? "s" : ""} à zéro.` };
      selected = freshSelection();
      void cfg.load();
      setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
    } catch (e) {
      status = { ok: false, msg: `Erreur : ${e}` };
      encoder.log(`Erreur remise à zéro : ${e}`, "error");
    } finally {
      busy = false;
    }
  }
</script>

<ServiceGrid cols="stack">
  <ServiceGrid cols="third">
    {#each GROUPS as g (g.title)}
      <ServicePanel title={g.title}>
        <div class="parts">
          {#each sectionsOf(g.ids) as s (s.id)}
            <label>
              <input type="checkbox" bind:checked={selected[s.id]} disabled={locked} onchange={() => { confirm = false; status = null; }} />
              <span>{s.label}<small>{s.desc}</small></span>
            </label>
          {/each}
        </div>
      </ServicePanel>
    {/each}
  </ServiceGrid>

  <ServicePanel title="Ce qui reviendra aux valeurs d'origine">
    {#snippet actions()}
      <Button variant="ghost" size="sm" onclick={() => setAll(true)} disabled={locked}>Tout cocher</Button>
      <Button variant="ghost" size="sm" onclick={() => setAll(false)} disabled={locked}>Tout décocher</Button>
    {/snippet}
    <div class="sum" role="status">
      {#if locked && !busy}<p>Indisponible pendant un encodage ou une extraction.</p>
      {:else if armed === "all"}<p class="warn">Réglages, préréglages, raccourcis, apparence, Discord (token compris), listes de nommage et chemins. L'historique et les statistiques sont gardés. RenCodeX redémarre ensuite.</p>
      {:else if armed === "look"}<p class="warn">Taille, densité, arrondi, polices, couleurs d'état et réglages de la page Animations.</p>
      {:else if status}<p class={[!status.ok && "bad"]}>{status.msg}</p>
      {:else if count === 0}<p>Cochez ce que vous voulez remettre à zéro. Une sauvegarde est faite avant.</p>
      {:else}<p class="names">{chosen.map((s) => s.label).join(", ")}</p>{#if hints.length}<p class="warn">{hints.join(" ")}</p>{/if}{/if}
    </div>
    <ServiceFoot>
      <Button variant={confirm ? "danger" : "secondary"} class="rs-run" onclick={run} disabled={count === 0 || locked}>
        {busy ? "Réinitialisation…" : confirm ? `Confirmer (${count}) ?` : `Réinitialiser la sélection (${count})…`}
      </Button>
      <Button variant={armed === "look" ? "danger" : "secondary"} class="rs-look" onclick={resetLook} disabled={locked}>{armed === "look" ? "Confirmer ?" : "L'apparence seulement…"}</Button>
      <span class="push"></span>
      <Button variant="danger" class="rs-all" onclick={resetAll} disabled={locked}>{armed === "all" ? "Tout effacer et redémarrer ?" : "Toute l'application…"}</Button>
    </ServiceFoot>
  </ServicePanel>
</ServiceGrid>

<style>
  .parts { flex: 1 0 auto; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: var(--sp-5); margin-top: var(--sp-4); padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  label { display: flex; align-items: flex-start; gap: var(--sp-4); font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  input { flex: none; width: 16px; height: 16px; margin: var(--sp-1) 0 0; accent-color: var(--color-accent-fill); }
  small { display: block; font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Hauteur réservée : cocher une partie ou confirmer ne déplace rien. */
  .sum { min-height: calc(var(--ctl-h-lg) * 2); padding: var(--sp-5) 0; font-size: var(--fs-sm); line-height: 1.42; color: var(--color-subtext); }
  .sum p { margin: 0; }
  .sum .names { color: var(--color-text); }
  .sum .warn { color: var(--color-warning); }
  .sum .bad { color: var(--color-danger); }
  .push { flex: 1 1 0; }
  :global(.btn.rs-run) { min-width: calc(var(--ctl-h-lg) * 6.5); }
  :global(.btn.rs-look) { min-width: calc(var(--ctl-h-lg) * 5); }
  :global(.btn.rs-all) { min-width: calc(var(--ctl-h-lg) * 6); }
</style>
