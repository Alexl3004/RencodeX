<!-- ShortcutsModal.svelte — les raccourcis configurables sont lus depuis shortcuts.store -->
<script lang="ts">
  import { X, Keyboard } from "@lucide/svelte";
  import { draggable } from "$lib/actions/draggable";
  import { shortcutsStore, bindingLabel } from "$lib/stores/prefs/shortcuts.store.svelte";

  let { onclose }: { onclose: () => void } = $props();

  type Item = { keys: string[]; description: string };
  type Group = { label: string; shortcuts: Item[] };

  // Raccourcis NON configurables (gérés ailleurs ou par motif) — restent statiques.
  // Ils s'ajoutent après les raccourcis du store dans le groupe du même nom.
  const STATIC_EXTRAS: Record<string, Item[]> = {
    Encodage: [
      { keys: ["Échap"], description: "Annuler / Réinitialiser" },
    ],
  };

  // Groupes 100 % statiques, affichés avant « Interface ».
  const STATIC_GROUPS: Group[] = [
    {
      label: "Sélection clavier (liste de fichiers)",
      shortcuts: [
        { keys: ["↑ / ↓"],       description: "Déplacer le curseur" },
        { keys: ["⇧", "↑ / ↓"], description: "Étendre la sélection" },
        { keys: ["↑ / ↓"],       description: "Naviguer dans le menu contextuel" },
        { keys: ["↵"],           description: "Confirmer l'action du menu" },
      ],
    },
  ];

  // Ordre d'affichage. Les libellés « store » viennent de shortcuts.store (champ group).
  const ORDER = ["Fichiers", "Encodage", "Navigation", "Sélection clavier (liste de fichiers)", "Interface"];

  // Réactif : se met à jour dès qu'un raccourci est modifié dans les Paramètres.
  const GROUPS = $derived.by<Group[]>(() => {
    const byLabel = new Map<string, Group>();
    for (const s of shortcutsStore.shortcuts) {
      const g = byLabel.get(s.group) ?? { label: s.group, shortcuts: [] };
      g.shortcuts.push({ keys: bindingLabel(s.binding), description: s.description });
      byLabel.set(s.group, g);
    }
    for (const [label, extras] of Object.entries(STATIC_EXTRAS)) {
      const g = byLabel.get(label) ?? { label, shortcuts: [] };
      g.shortcuts.push(...extras);
      byLabel.set(label, g);
    }
    // Un groupe statique est FUSIONNÉ avec le groupe du store de même nom (ses lignes en premier).
    for (const g of STATIC_GROUPS) {
      const existing = byLabel.get(g.label);
      byLabel.set(g.label, existing ? { label: g.label, shortcuts: [...g.shortcuts, ...existing.shortcuts] } : g);
    }

    const known = ORDER.filter((l) => byLabel.has(l)).map((l) => byLabel.get(l)!);
    // Groupes ajoutés plus tard dans le store : conservés en fin de liste.
    const extra = [...byLabel.values()].filter((g) => !ORDER.includes(g.label));
    return [...known, ...extra];
  });

  const toggleKeys = $derived(
    bindingLabel(
      shortcutsStore.shortcuts.find((s) => s.id === "toggle-modal")!.binding,
    ).join("+"),
  );

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      onclose();
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<!-- Backdrop -->
<div
  class="backdrop"
  data-surface="modal-backdrop"
  role="dialog"
  aria-modal="true"
  aria-label="Raccourcis clavier"
  tabindex="-1"
  onkeydown={handleKeydown}
  onclick={onclose}
>
  <!-- Panneau centré -->
  <div
    class="panel"
    role="document"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
    data-surface="modal"
    use:draggable={{
      handle: ".modal-header",
      ignoreFrom: "button",
      resizable: { minWidth: 380, minHeight: 320 },
    }}
  >
    <!-- En-tête -->
    <header class="modal-header">
      <div class="header-title">
        <Keyboard size={15} class="header-icon" />
        <span>Raccourcis clavier</span>
      </div>
      <button class="close-btn" type="button" onclick={onclose} aria-label="Fermer">
        <X size={14} />
      </button>
    </header>

    <!-- Corps -->
    <div class="modal-body">
      {#each GROUPS as group}
        <section class="group">
          <h3 class="group-label">{group.label}</h3>
          <ul class="shortcut-list">
            {#each group.shortcuts as item}
              <li class="shortcut-row">
                <span class="shortcut-desc">{item.description}</span>
                <span class="keys-wrap">
                  {#each item.keys as key, i}
                    {#if i > 0}<span class="key-plus">+</span>{/if}
                    <kbd class="key">{key}</kbd>
                  {/each}
                </span>
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    </div>

    <!-- Pied -->
    <footer class="modal-footer">
      <span class="footer-hint">Appuyez sur <kbd class="key key--sm">Échap</kbd> ou <kbd class="key key--sm">{toggleKeys}</kbd> pour fermer</span>
    </footer>
  </div>
</div>

<style>
  /* ── Backdrop ─────────────────────────────────────────────────────────── */
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 9000;
    display: flex;
    align-items: center;
    justify-content: center;
    background: color-mix(in srgb, var(--color-surface) 60%, transparent);
    animation: fade-in calc(0.12s * var(--motion-scale, 1)) ease;
  }
  @keyframes fade-in {
    from { opacity: 0; }
    to   { opacity: 1; }
  }

  /* ── Panneau ──────────────────────────────────────────────────────────── */
  .panel {
    width: min(520px, 94vw);
    height: min(680px, 90vh);
    display: flex;
    flex-direction: column;
    background: var(--color-panel);
    border: 1px solid var(--color-border2);
    border-radius: var(--radius-md);
    box-shadow: 0 24px 64px rgba(0,0,0,.55);
    animation: slide-up calc(0.15s * var(--motion-scale, 1)) cubic-bezier(0.22,1,0.36,1) backwards;
    overflow: hidden;
  }
  @keyframes slide-up {
    /* Opacité uniquement : toute animation de `transform`/`scale`/`translate` peut
       entrer en conflit avec le déplacement/redimensionnement (draggable). */
    from { opacity: 0; }
    to   { opacity: 1; }
  }

  /* ── En-tête ──────────────────────────────────────────────────────────── */
  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px 12px;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }
  .header-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-md);
    font-weight: 600;
    color: var(--color-text);
  }
  :global(.header-icon) {
    color: var(--color-accent);
  }
  .close-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: none;
    border-radius: var(--radius-xs);
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .close-btn:hover {
    background: var(--color-muted);
    color: var(--color-text);
  }

  /* ── Corps ────────────────────────────────────────────────────────────── */
  .modal-body {
    flex: 1 1 0;
    overflow-y: auto;
    padding: 12px 16px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  /* ── Groupe ───────────────────────────────────────────────────────────── */
  .group {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .group-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-accent);
    margin-bottom: 6px;
  }

  /* ── Liste des raccourcis ─────────────────────────────────────────────── */
  .shortcut-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .shortcut-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 6px 8px;
    border-radius: var(--radius-xs);
    transition: background calc(0.1s * var(--motion-scale, 1));
  }
  .shortcut-row:hover {
    background: color-mix(in srgb, var(--color-muted) 30%, transparent);
  }
  .shortcut-desc {
    font-size: var(--fs-sm);
    color: var(--color-text);
    flex: 1;
    min-width: 0;
  }
  .keys-wrap {
    display: flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
  }
  .key-plus {
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    margin: 0 1px;
  }

  /* ── Touche kbd ───────────────────────────────────────────────────────── */
  .key {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 26px;
    height: 22px;
    padding: 0 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-text);
    background: var(--color-panel2);
    border: 1px solid var(--color-border2);
    border-bottom-width: 2px;
    border-radius: var(--radius-xs);
    white-space: nowrap;
    box-shadow: 0 1px 0 color-mix(in srgb, var(--color-border2) 80%, transparent);
  }
  .key--sm {
    height: 18px;
    font-size: var(--fs-2xs);
    min-width: 22px;
    padding: 0 5px;
  }

  /* ── Pied ─────────────────────────────────────────────────────────────── */
  .modal-footer {
    padding: 10px 16px;
    border-top: 1px solid var(--color-border);
    flex-shrink: 0;
    display: flex;
    justify-content: center;
  }
  .footer-hint {
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
    justify-content: center;
  }
</style>