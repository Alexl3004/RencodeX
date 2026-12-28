<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Button, Note, SettingGroup, SettingPage, SettingSection, SettingStats } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { nameTrial } from "#lib/renaming/nameTrial.svelte";
  import { onDestroy, onMount } from "svelte";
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
  // Les exclusions s'appliquent à l'analyse d'un fichier : pour ceux déjà en liste, le nettoyage du nom est relancé
  // AUTOMATIQUEMENT à chaque changement d'une liste (ajout, retrait, activation), pour voir tout de suite l'effet
  // (aperçu en haut de page, noms de la file). Un nom modifié à la main est conservé (voir `recomputeNames`).
  let applying = $state(false);
  let applyResult = $state("");
  let rerun = false;
  async function applyToLoaded() {
    if (applying) { rerun = true; return; } // un changement arrive pendant un recalcul : on refait un tour après
    applying = true;
    try {
      do {
        rerun = false;
        const { total, changed } = await encoder.recomputeNames(encoder.files.map((f) => f.path));
        applyResult = total === 0
          ? ""
          : changed === 0
            ? `Aucun nom ne change (${total} fichier${total > 1 ? "s" : ""}).`
            : `${changed} nom${changed > 1 ? "s" : ""} mis à jour sur ${total} fichier${total > 1 ? "s" : ""}.`;
      } while (rerun);
    } catch (e) {
      applyResult = `Recalcul impossible : ${e}`;
    } finally {
      applying = false;
    }
  }

  // Signature des quatre listes : son changement (après le chargement) relance le recalcul, avec un court anti-rebond.
  let lastSig: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  $effect(() => {
    if (loading || loadError) return;
    const sig = JSON.stringify([gCustom, tCustom, tDisabled, pCustom, pDisabled, sData.custom, sData.disabled, sData.aliases]);
    if (lastSig === null) { lastSig = sig; return; } // premier passage = état chargé, rien à recalculer
    if (sig === lastSig) return;
    lastSig = sig;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void nameTrial.refresh();   // nom essayé dans le bandeau
      if (encoder.files.length > 0) void applyToLoaded();
    }, 250);
  });
  onDestroy(() => { if (timer) clearTimeout(timer); });

  onMount(load);

  // Direction B : chiffres clés au-dessus des onglets.
  const uniq = (a: string[]) => new Set(a.map((x) => x.toLowerCase())).size;
  const stats = $derived.by((): StatItem[] => {
    const tTotal = uniq([...tBuiltin, ...tCustom]);
    const pTotal = uniq([...pBuiltin, ...pCustom]);
    const sTotal = sData.builtin.length + sData.custom.length;
    const sOff = sData.disabled.length;
    return [
      { label: "Groupes", value: String(uniq([...gBuiltin, ...gCustom])), detail: gCustom.length ? `dont ${gCustom.length} ajouté${gCustom.length > 1 ? "s" : ""}` : "Liste intégrée", tone: "ok" },
      { label: "Tags retirés", value: `${tTotal - tDisabled.length} / ${tTotal}`, detail: tDisabled.length ? `${tDisabled.length} conservé${tDisabled.length > 1 ? "s" : ""} dans le titre` : "Tous retirés du titre", tone: tDisabled.length ? "warn" : "ok" },
      { label: "Providers retirés", value: `${pTotal - pDisabled.length} / ${pTotal}`, detail: pDisabled.length ? `${pDisabled.length} conservé${pDisabled.length > 1 ? "s" : ""} dans le titre` : "Tous retirés du titre", tone: pDisabled.length ? "warn" : "ok" },
      { label: "Sources reconnues", value: `${sTotal - sOff} / ${sTotal}`, detail: sData.custom.length ? `dont ${sData.custom.length} perso` : "Sources intégrées", tone: sOff ? "warn" : "ok" },
    ];
  });
</script>

<!-- Chargement ou erreur : page simple. Sinon page à navigation : une section par type (Groupes · Tags · Providers ·
     Sources), chaque liste sur toute la hauteur ; les quatre restent montées (le filtre de chacune survit au changement).
     L'action sur les fichiers déjà chargés est dans la barre de la page, visible quelle que soit la section. -->
{#if loading || loadError}
  <SettingPage title="Mots exclus" fit cols={1}>
    {#if loading}
      <SettingGroup title="Chargement" padded>
        <div class="skeleton-rows" role="status" aria-label="Chargement de la liste">
          {#each [72, 55, 84, 63, 48] as w}
            <span class="skeleton" style="height: 28px; width: {w}%;" aria-hidden="true"></span>
          {/each}
        </div>
      </SettingGroup>
    {:else}
      <Note tone="warn">
        Impossible de charger la liste : {loadError}
        <Button size="sm" onclick={load}>Réessayer</Button>
      </Note>
    {/if}
  </SettingPage>
{:else}
  <SettingPage title="Mots exclus" nav="tabs" heading description="Les groupes, tags, providers et sources retirés du nom d'un fichier avant de construire le nom de sortie.">
    {#snippet intro()}<SettingStats items={stats} label="Mots exclus" />{/snippet}
    {#snippet toolbar()}
      <div class="ex-apply">
        <span class="ex-apply-txt">Chaque changement recalcule aussitôt les noms des fichiers chargés. Les noms modifiés à la main sont conservés.</span>
        <span class="ex-apply-res" role="status">{applying ? "Recalcul des noms…" : applyResult}</span>
      </div>
    {/snippet}
    <SettingSection title="Groupes" fill><ExclusionList config={CONFIGS.groups} builtin={gBuiltin} bind:custom={gCustom} /></SettingSection>
    <SettingSection title="Tags" fill><ExclusionList config={CONFIGS.tags} builtin={tBuiltin} bind:custom={tCustom} bind:disabled={tDisabled} /></SettingSection>
    <SettingSection title="Providers" fill><ExclusionList config={CONFIGS.providers} builtin={pBuiltin} bind:custom={pCustom} bind:disabled={pDisabled} /></SettingSection>
    <SettingSection title="Sources" fill><SourceList bind:data={sData} /></SettingSection>
  </SettingPage>
{/if}

<style>
  .ex-apply { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-5); width: 100%; }
  .ex-apply-txt { flex: 1 1 auto; min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .ex-apply-res { font-size: var(--fs-xs); color: var(--color-text); }
</style>
