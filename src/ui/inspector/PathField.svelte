<!--
  PathField — chemin de dossier affiché comme un champ ; double-clic (ou Entrée / F2) = édition au clavier.
  Lecture : le chemin tronqué avec son infobulle complète, texte sélectionnable.
  Édition : un <Field> pré-rempli et sélectionné. Entrée valide, Échap annule, quitter le champ valide.
  Le texte saisi ou collé est nettoyé (espaces et guillemets de « Copier en tant que chemin » retirés) ;
  une valeur vide est transmise telle quelle : c'est à l'appelant de la traiter (ex. retour au dossier par défaut).
  Les boutons « Choisir… » / « Par défaut » restent ceux de l'appelant.
  `openOnCtrlClick` : Ctrl+clic (en lecture) ouvre le dossier dans l'Explorateur.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { Field } from "#components/base";
  import { OPEN_FOLDER_HINT, isOpenClick, revealPath } from "#lib/revealPath";

  interface Props {
    /** Texte affiché en lecture. */
    value: string;
    /** Valeur de départ de l'édition (défaut : `value`). */
    editValue?: string;
    placeholder?: string;
    disabled?: boolean;
    /** Appelé avec le chemin nettoyé (éventuellement vide) quand il a changé. */
    onCommit: (dir: string) => void;
    /** Ctrl+clic en lecture : ouvre le dossier (rien si le champ est vide). */
    openOnCtrlClick?: boolean;
    class?: string;
  }

  let { value, editValue, placeholder = "Non défini", disabled = false, onCommit, openOnCtrlClick = false, class: cls = "" }: Props = $props();

  let editing = $state(false);
  let draft = $state("");
  let input = $state<HTMLInputElement | null>(null);
  let finished = false;

  const clean = (s: string) => s.trim().replace(/^["']+|["']+$/g, "").trim();

  async function start() {
    if (disabled || editing) return;
    draft = editValue ?? value;
    finished = false;
    editing = true;
    await tick();
    input?.focus();
    input?.select();
  }
  function finish(commit: boolean) {
    if (finished) return;
    finished = true;
    editing = false;
    if (!commit) return;
    const next = clean(draft);
    if (next !== clean(editValue ?? value)) onCommit(next);
  }
  const canOpen = $derived(openOnCtrlClick && value.trim() !== "");
  function onViewClick(e: MouseEvent) {
    if (!canOpen || !isOpenClick(e)) return;
    e.preventDefault();
    void revealPath(value);
  }
  function onViewKey(e: KeyboardEvent) {
    if (canOpen && e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void revealPath(value); return; }
    if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); void start(); }
  }
  function onEditKey(e: KeyboardEvent) {
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
  }
</script>

{#if editing}
  <Field
    bind:el={input}
    bind:value={draft}
    size="sm"
    mono
    class={`w-full ${cls}`}
    aria-label="Dossier de sortie (Entrée pour valider, Échap pour annuler)"
    spellcheck={false}
    onkeydown={onEditKey}
    onblur={() => finish(true)}
  />
{:else}
  <div
    class={["pf-view", disabled && "pf-view--off", cls]}
    role="textbox"
    aria-readonly="true"
    tabindex={disabled ? -1 : 0}
    title={disabled ? value : `${value || placeholder}\nDouble-clic pour modifier${canOpen ? `\n${OPEN_FOLDER_HINT}` : ""}`}
    onclick={onViewClick}
    ondblclick={start}
    onkeydown={onViewKey}
  >
    {#if value}<span class="pf-text">{value}</span>{:else}<span class="pf-text pf-empty">{placeholder}</span>{/if}
  </div>
{/if}

<style>
  .pf-view {
    display: flex;
    align-items: center;
    box-sizing: border-box;
    min-height: var(--ctl-h-sm);
    padding: 0 var(--sp-4);
    min-width: 0;
    font-size: var(--fs-sm);
    color: var(--color-text);
    background: var(--color-field);
    border: 1px solid var(--color-border2);
    border-radius: var(--r-ctl);
    user-select: text;
    cursor: text;
    transition: border-color calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .pf-view:hover:not(.pf-view--off) { border-color: var(--color-subtext2); }
  /* Désactivé : couleur et filet atténués, jamais d'opacité sur le texte (contraste ≥ 4,5:1). */
  .pf-view--off { color: var(--color-subtext); border-color: var(--color-border); cursor: default; }
  .pf-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pf-empty { color: var(--color-subtext); }
</style>
