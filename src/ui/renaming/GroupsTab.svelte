<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Button, Note, SettingGroup, SettingPage } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { onMount } from "svelte";
  import ExclusionList, {
    type ExclusionConfig,
  } from "./ExclusionList.svelte";
  import SourceList, { type Sources } from "./SourceList.svelte";

  // ── Types & état ────────────────────────────────────────────────────────────

  type KnownGroups = { builtin: string[]; custom: string[] };
  type Toggleable = { builtin: string[]; custom: string[]; disabled: string[] };
  type ListMode = "groups" | "tags" | "providers";

  let loading = $state(true);
  let loadError = $state("");

  let gBuiltin = $state<string[]>([]);
  let gCustom = $state<string[]>([]);

  let tBuiltin = $state<string[]>([]);
  let tCustom = $state<string[]>([]);
  let tDisabled = $state<string[]>([]);

  let pBuiltin = $state<string[]>([]);
  let pCustom = $state<string[]>([]);
  let pDisabled = $state<string[]>([]);

  // Les sources ont un modèle différent (libellé + alias) : SourceList a son
  // propre composant et partage cet état avec cette page (chargé par get_sources).
  let sData = $state<Sources>({ builtin: [], custom: [], disabled: [], aliases: {} });

  // ── Configuration des trois listes ──────────────────────────────────────────
  // Une seule source de vérité pour les textes : le composant de liste est
  // identique pour les trois types, seuls le texte et les commandes changent.
  // « Sources » est rendu par SourceList.
  // `note` n'est renseignée que si elle apporte plus que la règle et l'exemple
  // (tags / providers : le cas « mot entier » est déjà dit par la règle).

  const CONFIGS: Record<ListMode, ExclusionConfig> = {
    groups: {
      singular: "groupe",
      plural: "groupes",
      placeholder: "ex : MonGroupe, Kizuna…",
      maxLen: 40, // miroir de MAX_CUSTOM_GROUP_LEN côté Rust
      rule: "Le nom du groupe est retiré quand il termine le nom du fichier.",
      note: "Reconnu après un tiret ou un codec (BluRay-MonGroupe, x264-MonGroupe).",
      example: {
        before: [
          { text: "Show.S01E01.1080p.BluRay" },
          { text: "-MonGroupe", removed: true },
        ],
        after: "Show S01E01 1080p BluRay",
      },
      addCmd: "add_custom_group",
      removeCmd: "remove_custom_group",
      stripBrackets: true,
    },
    tags: {
      singular: "tag",
      plural: "tags",
      placeholder: "ex : DUAL, SUBBED…",
      maxLen: 40, // miroir de MAX_CUSTOM_TECH_TAG_LEN côté Rust
      rule: "Le tag est retiré partout dans le nom, à condition de former un mot entier (DUALITY n'est pas touché).",
      example: {
        before: [
          { text: "Film.2010." },
          { text: "DUAL", removed: true },
          { text: ".1080p.BluRay" },
        ],
        after: "Film 2010 1080p BluRay",
      },
      addCmd: "add_custom_tech_tag",
      removeCmd: "remove_custom_tech_tag",
      toggleCmd: "set_tech_tag_enabled",
    },
    providers: {
      singular: "provider",
      plural: "providers",
      placeholder: "ex : MAX, PARA, VIKI…",
      maxLen: 15, // miroir de MAX_CUSTOM_PROVIDER_LEN côté Rust
      rule: "Le sigle de la plateforme est retiré partout dans le nom, à condition de former un mot entier (MAXIME n'est pas touché).",
      example: {
        before: [
          { text: "Show.S01E01.1080p." },
          { text: "MAX", removed: true },
          { text: ".WEB-DL" },
        ],
        after: "Show S01E01 1080p WEB-DL",
      },
      addCmd: "add_custom_provider",
      removeCmd: "remove_custom_provider",
      toggleCmd: "set_provider_enabled",
    },
  };

  // ── Types (colonne de gauche) ───────────────────────────────────────────────
  type TypeId = ListMode | "sources";
  let active = $state<TypeId>("groups");
  const types = $derived<{ id: TypeId; label: string; count: number }[]>([
    { id: "groups", label: "Groupes", count: gBuiltin.length + gCustom.length },
    { id: "tags", label: "Tags", count: tBuiltin.length + tCustom.length },
    { id: "providers", label: "Providers", count: pBuiltin.length + pCustom.length },
    { id: "sources", label: "Sources", count: sData.builtin.length + sData.custom.length },
  ]);

  // ── Chargement ──────────────────────────────────────────────────────────────

  async function load() {
    loading = true;
    loadError = "";
    try {
      const [groups, tags, providers, sources] = await Promise.all([
        invoke<KnownGroups>("get_known_groups"),
        invoke<Toggleable>("get_tech_tags"),
        invoke<Toggleable>("get_providers"),
        invoke<Sources>("get_sources"),
      ]);
      gBuiltin = groups.builtin;
      gCustom = groups.custom;
      tBuiltin = tags.builtin;
      tCustom = tags.custom;
      tDisabled = tags.disabled;
      pBuiltin = providers.builtin;
      pCustom = providers.custom;
      pDisabled = providers.disabled;
      sData = sources;
    } catch (e) {
      loadError = String(e);
    } finally {
      loading = false;
    }
  }

  // ── Fichiers déjà chargés ─────────────────────────────────────────────────
  // Les exclusions s'appliquent à l'analyse d'un fichier : pour ceux déjà en liste, on relance le nettoyage du nom.
  // Un nom modifié à la main est conservé (voir `recomputeNames`).
  let applying = $state(false);
  let applyResult = $state("");
  async function applyToLoaded() {
    applying = true;
    applyResult = "";
    try {
      const { total, changed } = await encoder.recomputeNames(encoder.files.map((f) => f.path));
      applyResult = total === 0
        ? "Aucun fichier à mettre à jour."
        : changed === 0
          ? `${total} fichier${total > 1 ? "s" : ""} vérifié${total > 1 ? "s" : ""} : aucun nom ne change.`
          : `${changed} nom${changed > 1 ? "s" : ""} mis à jour sur ${total} fichier${total > 1 ? "s" : ""}.`;
    } catch (e) {
      applyResult = `Échec : ${e}`;
    } finally {
      applying = false;
    }
  }

  onMount(load);
</script>

<!-- Deux colonnes : les types à gauche (toujours visibles, avec l'action sur les fichiers chargés), la liste du type
     choisi à droite, sur toute la hauteur. Les quatre listes restent montées : le filtre de chacune survit au changement. -->
<SettingPage
  title="Exclusions"
  description="Éléments retirés du titre quand un fichier est analysé. Un type à la fois : ajoutez ceux qui manquent."
  fit
  cols={1}
>
  {#if loading}
    <SettingGroup title="Chargement" padded>
      <div class="skeleton-rows" role="status" aria-label="Chargement de la liste">
        {#each [72, 55, 84, 63, 48] as w}
          <span class="skeleton" style="height: 28px; width: {w}%;" aria-hidden="true"></span>
        {/each}
      </div>
    </SettingGroup>
  {:else if loadError}
    <Note tone="warn">
      Impossible de charger la liste : {loadError}
      <Button size="sm" onclick={load}>Réessayer</Button>
    </Note>
  {:else}
    <div class="ex">
      <aside class="ex-side">
        <nav class="ex-types" aria-label="Types d'exclusion">
          {#each types as t (t.id)}
            <Button variant="ghost" size="sm" class="ex-type {active === t.id ? 'ex-type--on' : ''}" aria-current={active === t.id ? "page" : undefined} onclick={() => (active = t.id)}>
              <span class="ex-type-lbl">{t.label}</span><span class="ex-type-n">{t.count}</span>
            </Button>
          {/each}
        </nav>
        <div class="ex-apply">
          <p class="ex-apply-txt">Les exclusions s'appliquent aux fichiers ajoutés ensuite. Pour ceux déjà en liste, relancez le nettoyage du nom (les noms modifiés à la main sont conservés).</p>
          <Button size="sm" variant="secondary" disabled={applying || encoder.files.length === 0} onclick={applyToLoaded}>Appliquer aux fichiers chargés</Button>
          {#if applyResult}<Note>{applyResult}</Note>{/if}
        </div>
      </aside>
      <div class="ex-detail">
        <div class="ex-panel" hidden={active !== "groups"}><ExclusionList config={CONFIGS.groups} builtin={gBuiltin} bind:custom={gCustom} /></div>
        <div class="ex-panel" hidden={active !== "tags"}><ExclusionList config={CONFIGS.tags} builtin={tBuiltin} bind:custom={tCustom} bind:disabled={tDisabled} /></div>
        <div class="ex-panel" hidden={active !== "providers"}><ExclusionList config={CONFIGS.providers} builtin={pBuiltin} bind:custom={pCustom} bind:disabled={pDisabled} /></div>
        <div class="ex-panel" hidden={active !== "sources"}><SourceList bind:data={sData} /></div>
      </div>
    </div>
  {/if}
</SettingPage>

<style>
  .ex { height: 100%; min-height: 0; display: grid; grid-template-columns: 13rem minmax(0, 1fr); gap: var(--sp-7); align-items: stretch; container: exclusions / inline-size; }
  .ex-side { min-height: 0; display: flex; flex-direction: column; gap: var(--sp-6); }
  .ex-types { display: flex; flex-direction: column; gap: var(--sp-1); }
  .ex-types :global(.btn.ex-type) {
    position: relative; justify-content: flex-start; gap: var(--sp-4); width: 100%; padding: 0 var(--sp-4);
    font-weight: 400; color: var(--color-subtext); text-align: left;
  }
  .ex-types :global(.btn.ex-type:hover) { color: var(--color-text); }
  .ex-types :global(.btn.ex-type--on) { color: var(--color-text); background-color: var(--pressed-veil); }
  .ex-types :global(.btn.ex-type--on::before) {
    content: ""; position: absolute; left: 0; top: var(--sp-3); bottom: var(--sp-3); width: 3px; border-radius: 2px; background: var(--color-accent);
  }
  .ex-type-lbl { flex: 1 1 auto; }
  .ex-type-n { font-size: var(--fs-xs); color: var(--color-subtext2); font-variant-numeric: tabular-nums; }
  .ex-apply { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-3); padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  .ex-apply-txt { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .ex-detail { min-width: 0; min-height: 0; }
  .ex-panel { height: 100%; min-height: 0; display: flex; flex-direction: column; gap: var(--win-gap, var(--sp-6)); }
  .ex-panel[hidden] { display: none; }
  @container exclusions (max-width: 640px) {
    .ex { grid-template-columns: minmax(0, 1fr); height: auto; }
  }
</style>
