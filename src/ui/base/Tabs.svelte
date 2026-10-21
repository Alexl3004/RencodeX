<!--
  Tabs — liste d'onglets accessible (WAI-ARIA « tabs », activation automatique).

  Rôles : conteneur `tablist`, chaque onglet `tab` (aria-selected, aria-controls). Le PANNEAU
  (`role="tabpanel"`) est rendu par le parent, avec :
      id={panelDomId(idPrefix, activeId)}   aria-labelledby={tabDomId(idPrefix, activeId)}
  (helpers dans `$lib/ui/tabsModel`). Seul le panneau actif existe dans le DOM : les `aria-controls`
  des onglets inactifs pointent donc vers un id absent tant qu'ils ne sont pas actifs (usage courant).

  Clavier : ←/→ (avec retour aux extrémités), Home / End ; l'onglet atteint est activé et focalisé.
  Roving tabindex : `0` sur l'onglet actif seulement, `-1` sur les autres → Tab sort de la liste et
  entre dans le contenu. Onglet désactivé : `aria-disabled`, ignoré par le clavier et le clic.

  Affichage : chaque onglet montre TOUJOURS son icône (au-dessus) et son libellé (dessous), sur une
  largeur égale : rien ne bouge ni ne change de taille quand on change d'onglet. Un libellé trop long
  se tronque (infobulle = `title`, relayé par GlobalTooltip).
-->
<script lang="ts">
  import { tick, type Component } from "svelte";
  import { nextEnabledTab, tabDomId, panelDomId, tabStopId } from "$lib/ui/tabsModel";

  interface TabItem {
    id: string;
    label: string;
    /** Composant d'icône Lucide. */
    icon: Component<{ size?: number | string; "aria-hidden"?: "true" | "false" | boolean }>;
    disabled?: boolean;
  }

  interface Props {
    tabs: readonly TabItem[];
    activeId: string;
    onChange: (id: string) => void;
    /** Nom accessible de la liste d'onglets. */
    label: string;
    /** Préfixe des ids DOM (onglets et panneaux). Unique par instance. */
    idPrefix?: string;
    class?: string;
  }

  const uid = $props.id();
  let {
    tabs, activeId, onChange, label, idPrefix = `tabs-${uid}`, class: cls = "",
  }: Props = $props();

  let listEl = $state<HTMLDivElement | null>(null);
  let stopId = $derived(tabStopId(tabs, activeId));

  function select(t: TabItem) {
    if (t.disabled) return;
    if (t.id !== activeId) onChange(t.id);
  }

  async function onKeydown(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>("[role=tab]");
    if (!target) return;
    const from = tabs.find((t) => tabDomId(idPrefix, t.id) === target.id);
    if (!from) return;
    const next = nextEnabledTab(tabs, from.id, e.key);
    if (next === null) return;
    e.preventDefault();
    if (next !== activeId) onChange(next);
    await tick();
    listEl?.querySelector<HTMLElement>(`[id="${tabDomId(idPrefix, next)}"]`)?.focus();
  }
</script>

<div
  bind:this={listEl}
  class={["tabs", cls]}
  role="tablist"
  aria-label={label}
  aria-orientation="horizontal"
  tabindex="-1"
  onkeydown={onKeydown}
>
  {#each tabs as t (t.id)}
    {@const active = t.id === activeId}
    {@const Icon = t.icon}
    <!-- style-allow : primitive d'onglet (rôle tab, roving tabindex), non couverte par Button --><button
      type="button"
      id={tabDomId(idPrefix, t.id)}
      class="tab"
      class:tab--on={active}
      class:tab--off={t.disabled}
      role="tab"
      aria-selected={active}
      aria-controls={panelDomId(idPrefix, t.id)}
      aria-disabled={t.disabled ? true : undefined}
      title={t.label}
      tabindex={t.id === stopId ? 0 : -1}
      onclick={() => select(t)}
    >
      <Icon size={16} aria-hidden="true" />
      <span class="tab-label">{t.label}</span>
    </button>
  {/each}
</div>

<style>
  .tabs {
    display: flex;
    align-items: stretch;
    gap: 0;
    min-width: 0;
    overflow: hidden;
    background: var(--color-panel);
    border-bottom: 1px solid var(--color-border);
  }
  /* Largeur égale pour tous (flex: 1 1 0) : le passage d'un onglet à l'autre ne déplace rien. */
  .tab {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    min-width: 0;
    height: 48px;
    padding: 0 var(--sp-2);
    font-family: inherit;
    font-size: var(--fs-xs);
    line-height: 1.1;
    white-space: nowrap;
    color: var(--color-subtext);
    background: transparent;
    border: 0;
    border-radius: 0;
    cursor: pointer;
    transition:
      background calc(0.12s * var(--motion-scale, 1)) var(--ease),
      color calc(0.12s * var(--motion-scale, 1)) var(--ease),
      box-shadow calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .tab > :global(svg) { flex: 0 0 auto; }
  .tab-label { max-width: 100%; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .tab:hover { color: var(--color-text); background: var(--color-field); }
  .tab--on,
  .tab--on:hover {
    color: var(--color-text);
    background: var(--color-content);
    box-shadow: inset 0 -2px 0 var(--color-accent);
  }
  .tab--off,
  .tab--off:hover {
    color: var(--color-subtext2);
    background: transparent;
    opacity: 0.5;
    cursor: default;
  }
  .tab:focus-visible {
    outline: 1px solid var(--color-accent);
    outline-offset: -2px;
  }
</style>
