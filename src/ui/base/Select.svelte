<!--
  Select — liste déroulante « ComboBox » Windows 11, à la place du <select> natif (dont la liste système ne suit ni le
  thème, ni la police, ni les animations de l'app).

  Motif WAI-ARIA « select-only combobox » : le focus reste sur le champ (`role="combobox"`), l'option active est désignée
  par `aria-activedescendant`. Clavier (logique pure : #lib/ui/selectModel, testée) :
    fermée  : Entrée / Espace / Alt+↓ / F4 ouvrent ; ↑ ↓ Début Fin changent la valeur directement ; une lettre cherche.
    ouverte : ↑ ↓ Début Fin Page↑ Page↓ déplacent ; Entrée / Tab / Alt+↑ valident ; Échap ferme sans changer.
  Souris : l'option est choisie au relâchement du bouton ; le clavier est entièrement porté par le champ. Les touches gérées ne remontent pas (la liste de fichiers et les raccourcis globaux ne les voient pas) ; Échap ouverte ne
  ferme pas la fenêtre qui contient le champ.

  La liste est montée sur <body> (un ancêtre transformé — fenêtre déplaçable — ou rogné ne la décale pas), au-dessus des
  modales, sous le champ ou au-dessus s'il manque de la place. `data-surface="menu"` : mêmes animations que les menus.

  Usage :
    <Select options={[{ value: "a", label: "A" }]} bind:value aria-label="…" />
    <Select options={…} value={x} onchange={(v) => …} size="sm" />
  `value` absent des options : le champ affiche `placeholder` (ou rien).
-->
<script lang="ts" generics="T">
  import { tick } from "svelte";
  import { Check, ChevronDown } from "@lucide/svelte";
  import { createTypeahead, typeaheadIndex } from "#lib/menu/menuBehavior";
  import { moveIndex, edgeIndex, placeList, selectKeyAction, type SelectOption } from "#lib/ui/selectModel";

  interface Props {
    options: readonly SelectOption<T>[];
    value: T;
    /** Appelé après un changement fait par l'utilisateur (pas quand `value` change depuis le parent). */
    onchange?: (value: T) => void;
    size?: "sm" | "md" | "lg";
    disabled?: boolean;
    invalid?: boolean;
    /** Texte affiché quand `value` ne correspond à aucune option. */
    placeholder?: string;
    id?: string;
    title?: string;
    class?: string;
    "aria-label"?: string;
    "aria-labelledby"?: string;
    tabindex?: number;
    "aria-hidden"?: boolean | "true" | "false";
  }

  const uid = $props.id();
  let {
    options,
    value = $bindable(),
    onchange,
    size = "md",
    disabled = false,
    invalid = false,
    placeholder = "",
    id,
    title,
    class: cls = "",
    "aria-label": ariaLabel,
    "aria-labelledby": ariaLabelledby,
    tabindex,
    "aria-hidden": ariaHidden,
  }: Props = $props();

  const listId = `select-${uid}-list`;
  const optId = (i: number) => `select-${uid}-opt-${i}`;

  let triggerEl = $state<HTMLButtonElement | null>(null);
  let listEl = $state<HTMLDivElement | null>(null);
  let open = $state(false);
  let active = $state(-1);
  let place = $state<{ left: number; top: number; minWidth: number; maxHeight: number } | null>(null);
  // Sens d'ouverture (liste au-dessus du champ ou dessous) : oriente le glissement d'entrée (motion-menu-in, app.css).
  let dir = $state<"up" | "down">("down");

  const selectedIndex = $derived(options.findIndex((o) => o.value === value));
  const selected = $derived(selectedIndex >= 0 ? options[selectedIndex] : null);
  const labels = $derived(options.map((o) => o.label));
  const typeahead = createTypeahead();

  function commit(i: number) {
    const o = options[i];
    if (!o || o.disabled || o.value === value) return;
    value = o.value;
    onchange?.(o.value);
  }

  async function openList() {
    if (disabled || open) return;
    active = selectedIndex >= 0 ? selectedIndex : edgeIndex(options, "first");
    place = null;
    open = true;
    await tick();
    position();
    scrollActive();
  }

  function close(commitActive: boolean) {
    if (!open) return;
    if (commitActive) commit(active);
    open = false;
    typeahead.reset();
  }

  function position() {
    if (!triggerEl || !listEl) return;
    const r = triggerEl.getBoundingClientRect();
    const p = placeList(
      { left: r.left, top: r.top, width: r.width, height: r.height },
      { width: listEl.scrollWidth, height: listEl.scrollHeight },
      { w: window.innerWidth, h: window.innerHeight },
    );
    place = p;
    dir = p.top < r.top ? "up" : "down";
  }

  function scrollActive() {
    if (active < 0) return;
    listEl?.querySelector<HTMLElement>(`[id="${optId(active)}"]`)?.scrollIntoView({ block: "nearest" });
  }

  function onKeydown(e: KeyboardEvent) {
    if (disabled) return;
    const action = selectKeyAction(e, open, typeahead.active());
    if (action.type === "none") return;
    // Tab valide puis laisse le focus partir normalement.
    if (!(action.type === "close" && e.key === "Tab")) e.preventDefault();
    e.stopPropagation();
    switch (action.type) {
      case "open":
        void openList();
        break;
      case "close":
        close(action.commit);
        break;
      case "move": {
        const idx = moveIndex(options, open ? active : selectedIndex, action.to);
        if (idx < 0) break;
        if (open) { active = idx; scrollActive(); } else commit(idx);
        break;
      }
      case "type": {
        const idx = typeaheadIndex(labels, open ? active : selectedIndex, typeahead.push(action.char));
        if (idx < 0 || options[idx].disabled) break;
        if (open) { active = idx; scrollActive(); } else commit(idx);
        break;
      }
    }
  }

  // Ouverte : clic hors du champ et de la liste, défilement hors de la liste, redimensionnement ou perte de focus → fermée.
  $effect(() => {
    if (!open) return;
    const outside = (t: EventTarget | null) =>
      !(t instanceof Node) || !(triggerEl?.contains(t) || listEl?.contains(t));
    const onDown = (e: PointerEvent) => { if (outside(e.target)) close(false); };
    const onScroll = (e: Event) => { if (outside(e.target)) close(false); };
    const onResize = () => close(false);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", onResize);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onResize);
    };
  });

  // Le champ devient désactivé (encodage lancé…) pendant que la liste est ouverte : on la ferme.
  $effect(() => { if (disabled) close(false); });

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy() { node.remove(); } };
  }
</script>

<!-- style-allow : primitive de liste déroulante (rôle combobox, aria-activedescendant), non couverte par Button --><button
  bind:this={triggerEl}
  type="button"
  {id}
  class={["select", size !== "md" && `select--${size}`, open && "select--open", cls]}
  role="combobox"
  aria-haspopup="listbox"
  aria-expanded={open}
  aria-controls={listId}
  aria-activedescendant={open && active >= 0 ? optId(active) : undefined}
  aria-label={ariaLabel}
  aria-labelledby={ariaLabelledby}
  aria-invalid={invalid || undefined}
  aria-hidden={ariaHidden}
  {tabindex}
  title={title ?? selected?.title ?? selected?.label}
  {disabled}
  onclick={() => (open ? close(false) : void openList())}
  onkeydown={onKeydown}
  onblur={() => close(false)}
>
  <span class={["select-value", !selected && "select-value--empty"]}>{selected?.label ?? placeholder}</span>
  <!-- Chevron vers le bas (maquettes L1-16, L2-01…). -->
  <ChevronDown class="select-chevron" aria-hidden="true" />
</button>

{#if open}
  <div
    bind:this={listEl}
    use:portal
    id={listId}
    class="select-list"
    class:select-list--placing={place === null}
    role="listbox"
    aria-label={ariaLabel}
    aria-labelledby={ariaLabelledby}
    data-surface="menu"
    data-dir={dir}
    style:left={place ? `${place.left}px` : undefined}
    style:top={place ? `${place.top}px` : undefined}
    style:min-width={place ? `${place.minWidth}px` : undefined}
    style:max-height={place ? `${place.maxHeight}px` : undefined}
  >
    {#each options as o, i (i)}
      <div
        id={optId(i)}
        class="select-opt"
        class:select-opt--active={i === active}
        class:select-opt--selected={i === selectedIndex}
        role="option"
        tabindex="-1"
        aria-selected={i === selectedIndex}
        aria-disabled={o.disabled || undefined}
        title={o.title}
        onpointerdown={(e) => e.preventDefault()}
        onpointermove={() => { if (!o.disabled) active = i; }}
        onpointerup={(e) => { if (e.button !== 0 || o.disabled) return; active = i; close(true); }}
      >
        <span class="select-opt-label">{o.label}</span>
        {#if o.hint}<span class="select-opt-hint">{o.hint}</span>{/if}
        <span class="select-opt-check" aria-hidden="true">{#if i === selectedIndex}<Check class="ico-sm" />{/if}</span>
      </div>
    {/each}
  </div>
{/if}

<style>
  /* Champ « plein et doux » : voile neutre (s'adapte à la couche et au thème), sans filet ; coins qui suivent le réglage
     « Arrondi des coins » (--radius-md) ; icône ↕. La bordure reste réservée aux états (invalide, désactivé). */
  .select {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-4);
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
    min-height: var(--ctl-h-md);
    padding: 0 var(--sp-3) 0 var(--sp-5);
    font-family: inherit;
    font-size: var(--fs-sm);
    font-weight: 400;
    line-height: 1.2;
    text-align: left;
    color: var(--color-text);
    background-color: var(--hover-veil);
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    user-select: none;
    transition: background-color calc(0.1s * var(--motion-scale, 1)) var(--ease);
  }
  /* La classe `.select` de Skeleton (liseré `ring-inset` des <select> natifs) touche aussi ce champ : on l'annule, et
     l'anneau de focus clavier commun (masqué par cette règle plus spécifique) est remis. */
  .select { box-shadow: none; }
  .select:focus-visible { outline: none; box-shadow: var(--sh-focus-ring); }
  /* Survol, liste ouverte : voile un cran plus dense. */
  .select:hover:not(:disabled), .select--open { background-color: var(--pressed-veil); }
  .select[aria-invalid="true"] { border-color: var(--color-danger); }
  .select:disabled { color: var(--color-subtext2); background-color: transparent; border-color: var(--color-border); }
  .select--sm { min-height: var(--ctl-h-sm); padding-left: var(--sp-4); padding-right: var(--sp-2); gap: var(--sp-2); }
  .select--lg { min-height: var(--ctl-h-lg); }
  .select-value { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .select-value--empty { color: var(--color-subtext); }
  /* `margin: 0` : l'utilitaire `select` de Skeleton (pensé pour les <select> natifs) pose `margin-top` sur `> * + *`,
     ce qui décalait la flèche de 8 px vers le bas. */
  .select :global(.select-chevron) { width: 16px; height: 16px; flex: none; margin: 0; color: var(--color-subtext); }
  .select:disabled :global(.select-chevron) { color: var(--color-subtext2); }

  /* Liste : surface de menu (couche 3, ombre flottante), au-dessus des modales ; coins un cran plus ronds que le champ. */
  .select-list {
    position: fixed;
    z-index: var(--z-popup);
    box-sizing: border-box;
    max-width: min(480px, calc(100vw - 16px));
    max-height: 320px;
    overflow-x: hidden;
    overflow-y: auto;
    padding: var(--sp-2);
    background: var(--color-layer-3);
    border: 1px solid var(--color-border2);
    border-radius: var(--radius-lg);
    box-shadow: var(--sh-menu-elev);
    font-family: var(--font-ui), sans-serif;
  }
  /* Mesure avant placement : hors écran, invisible, une image. */
  .select-list--placing { left: -9999px; top: 0; visibility: hidden; }

  /* Option : libellé, détail atténué éventuel, puis la coche de l'option choisie (emplacement fixe : tout reste aligné). */
  .select-opt {
    display: flex;
    align-items: center;
    gap: var(--sp-5);
    min-height: 28px;
    padding: var(--sp-2) var(--sp-3) var(--sp-2) var(--sp-4);
    font-size: var(--fs-sm);
    color: var(--color-text);
    border-radius: var(--radius-sm);
    white-space: nowrap;
  }
  .select-opt--active { background: var(--menu-item-hover); }
  .select-opt[aria-disabled="true"] { color: var(--color-subtext2); background: transparent; }
  .select-opt-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .select-opt-hint { flex: none; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .select-opt-check { flex: none; display: inline-flex; width: 16px; justify-content: center; color: var(--color-accent); }

  @media (forced-colors: active) {
    .select { border: 1px solid ButtonText; }
    .select-opt--active { outline: 1px solid Highlight; outline-offset: -1px; }
    .select-opt-check { color: Highlight; }
  }
</style>
