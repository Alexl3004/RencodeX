<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { Ban } from "@lucide/svelte";
  import { Button } from "#components/base";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import NamingPreviewBar from "./NamingPreviewBar.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { exclusionsTab } from "#lib/ui/settingCells";
  import { EXCLUSIONS_TABS, type ExclusionsTabId } from "#lib/ui/windowTabs";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { nameTrial } from "#lib/renaming/nameTrial.svelte";
  import { onDestroy, onMount, untrack } from "svelte";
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

  // ── En-tête ───────────────────────────────────────────────────────────────
  const uniq = (a: string[]) => new Set(a.map((x) => x.toLowerCase())).size;
  const head = $derived.by(() => {
    if (loading) return { title: "Mots exclus", detail: "Lecture des listes…", ok: true };
    if (loadError) return { title: "Listes illisibles", detail: "Les mots exclus n'ont pas pu être lus.", ok: false };
    const groups = uniq([...gBuiltin, ...gCustom]);
    const tags = uniq([...tBuiltin, ...tCustom]), providers = uniq([...pBuiltin, ...pCustom]);
    const sources = sData.builtin.length + sData.custom.length;
    const added = gCustom.length + tCustom.length + pCustom.length + sData.custom.length;
    return {
      title: `${groups + tags - tDisabled.length + providers - pDisabled.length} mots retirés des noms`,
      detail: [
        `${groups} groupes`, `${tags - tDisabled.length} tags sur ${tags}`, `${providers - pDisabled.length} providers sur ${providers}`,
        `${sources - sData.disabled.length} sources reconnues sur ${sources}`, ...(added ? [`${added} ajout${added > 1 ? "s" : ""} de votre part`] : []),
      ].join(" · "),
      ok: true,
    };
  });

  let tab = $state<ExclusionsTabId>("groups");
  // Ouverture depuis la recherche de réglages : l'onglet qui contient le réglage visé.
  $effect(() => {
    const p = windows.pendingAnchor;
    const id = p?.id === "renaming-exclusions" ? exclusionsTab(p.anchor) : null;
    if (id) untrack(() => { tab = id; });
  });
</script>

{#snippet header()}
  <ServiceHeader title={head.title} detail={head.detail} color={head.ok ? "var(--color-success)" : "var(--color-danger)"}
    alert={loadError ? { title: "Impossible de charger les listes.", text: loadError, tone: "danger" } : null}>
    {#snippet mark()}<Ban class="ico" />{/snippet}
    {#snippet alertActions()}<Button size="sm" onclick={load}>Réessayer</Button>{/snippet}
  </ServiceHeader>
{/snippet}

<!-- Aperçu du nom au-dessus des panneaux, puis un onglet par type. Les quatre listes restent montées : leur filtre
     survit au changement d'onglet. -->
{#if loading || loadError}
  <ServicePage label="Mots exclus" {header}>
    <ServicePanel label="Listes de mots exclus">
      {#if loading}
        <div class="skeleton-rows" role="status" aria-label="Chargement de la liste">
          {#each [72, 55, 84, 63, 48] as w}
            <span class="skeleton" style="height: 28px; width: {w}%;" aria-hidden="true"></span>
          {/each}
        </div>
      {:else}
        <p class="ex-none">Réessayez pour afficher vos mots exclus.</p>
      {/if}
    </ServicePanel>
  </ServicePage>
{:else}
  <ServicePage label="Mots exclus" idPrefix="exclusions" tabs={EXCLUSIONS_TABS} {tab} ontab={(id) => (tab = id)} {header}>
    {#snippet tools()}
      <span class="ex-apply" role="status">{applying ? "Recalcul des noms…" : applyResult || "Chaque changement recalcule les noms des fichiers chargés, sauf ceux modifiés à la main."}</span>
    {/snippet}
    <NamingPreviewBar />
    <div class="ex-pane" hidden={tab !== "groups"}><ExclusionList config={CONFIGS.groups} builtin={gBuiltin} bind:custom={gCustom} /></div>
    <div class="ex-pane" hidden={tab !== "tags"}><ExclusionList config={CONFIGS.tags} builtin={tBuiltin} bind:custom={tCustom} bind:disabled={tDisabled} /></div>
    <div class="ex-pane" hidden={tab !== "providers"}><ExclusionList config={CONFIGS.providers} builtin={pBuiltin} bind:custom={pCustom} bind:disabled={pDisabled} /></div>
    <div class="ex-pane" hidden={tab !== "sources"}><SourceList bind:data={sData} /></div>
  </ServicePage>
{/if}

<style>
  .ex-pane { display: contents; }
  .ex-pane[hidden] { display: none; }
  .ex-apply { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ex-none { margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); }
</style>
