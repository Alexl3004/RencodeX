<script lang="ts">
  // Renommage seul : aperçu avant / après, puis renommage SUR PLACE des sources (aucune copie, aucun encodage).
  // Pilotée par `renameOnly` (une seule instance, montée dans la page). Rien ne bouge avant « Renommer ».
  import { Button, Modal } from "#components/base";
  import { renameOnly } from "#lib/stores/app/renameOnly.svelte";
  import { baseName } from "#lib/stores/encoding/libraryReview";
  import { ArrowRight, PencilLine } from "@lucide/svelte";

  const rows = $derived(renameOnly.rows);
  const todo = $derived(rows?.filter((r) => r.status === "ok").length ?? 0);
  const blocked = $derived(rows?.filter((r) => r.status === "conflict" || r.status === "empty").length ?? 0);

  const STATUS: Record<string, string> = {
    same: "déjà à ce nom",
    conflict: "nom en double dans le lot",
    empty: "pas de nom de sortie",
  };
</script>

{#if rows}
  <Modal title="Renommer les sources sans encoder" icon={PencilLine} size="lg" dim busy={renameOnly.busy} onclose={() => renameOnly.close()}>
    <p class="msg">
      Chaque source prend son nom de sortie, dans son dossier. Aucune copie, aucun encodage : le fichier d'origine change de
      nom. Un fichier existant n'est jamais écrasé.
    </p>
    <ul class="list" aria-label="Avant et après">
      {#each rows as r (r.from)}
        <!-- Deux lignes : le nom actuel (atténué), puis le nouveau nom en entier, sans troncature au milieu. -->
        <li class="row" class:row--off={r.status !== "ok"} title={r.from}>
          <span class="name from">{baseName(r.from)}</span>
          <span class="line2">
            <ArrowRight class="ico-sm arrow" aria-hidden="true" />
            {#if r.status === "ok"}
              <span class="name to">{baseName(r.to)}</span>
            {:else}
              <span class="state" class:state--warn={r.status !== "same"}>{STATUS[r.status]}</span>
            {/if}
          </span>
        </li>
      {/each}
    </ul>
    {#if blocked > 0}
      <p class="note">{blocked} fichier{blocked > 1 ? "s" : ""} ignoré{blocked > 1 ? "s" : ""} : corrigez le nom de sortie pour {blocked > 1 ? "les" : "le"} inclure.</p>
    {/if}

    {#snippet footer()}
      <span class="foot-info">Vous pourrez revenir en arrière juste après, depuis le message de confirmation.</span>
      <div class="actions">
        <Button variant="ghost" onclick={() => renameOnly.close()} disabled={renameOnly.busy}>Annuler</Button>
        <Button variant="primary" disabled={todo === 0 || renameOnly.busy} onclick={() => renameOnly.run()}>
          Renommer {todo} fichier{todo > 1 ? "s" : ""}
        </Button>
      </div>
    {/snippet}
  </Modal>
{/if}

<style>
  .msg { margin: 0 0 var(--sp-5); font-size: var(--fs-body); line-height: 1.5; color: var(--color-subtext); }
  .list { margin: 0; padding: 0; list-style: none; max-height: 50vh; overflow: auto; border-top: 1px solid var(--row-line); }
  .row { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-3) var(--sp-2); border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); }
  .line2 { display: flex; align-items: center; gap: var(--sp-3); min-width: 0; }
  .name { min-width: 0; overflow-wrap: anywhere; }
  .from { color: var(--color-subtext); }
  .to { color: var(--color-text); }
  .row :global(.arrow) { color: var(--color-subtext2); }
  .row--off .from { color: var(--color-subtext2); }
  .state { color: var(--color-subtext2); }
  .state--warn { color: var(--color-warning); }
  .note { margin: var(--sp-4) 0 0; font-size: var(--fs-xs); color: var(--color-warning); }
  .foot-info { min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .actions { display: flex; align-items: center; gap: var(--sp-3); }
</style>
