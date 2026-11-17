<!--
  HistoryRowMenu — clic droit (ou Maj+F10 / touche Menu) sur une ligne des tableaux d'historique de Statistiques
  (Historique par fichier, Historique des encodages, Extraction). Même grammaire sur les trois onglets.
  Convention de l'Explorateur : un clic droit sur une ligne non cochée la sélectionne seule (fait par l'onglet avant
  d'ouvrir le menu) ; le menu agit ensuite sur la sélection : copier, tout sélectionner, désélectionner, supprimer.
  L'historique n'enregistre pas les chemins : ni « Ouvrir le dossier » ni « Remettre dans la file » ici.
  Présentation seulement : la suppression ouvre la même confirmation que le bouton « Supprimer… » de l'en-tête.
-->
<script lang="ts">
  import { Menu, MenuItem, MenuSeparator } from "#components/base";
  import { appLog } from "#lib/stores/app/appLog";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { Copy, ListChecks, ListX, Trash2 } from "@lucide/svelte";
  import "./fileContext/fileContextMenu.css";

  type Props = {
    menu: { x: number; y: number; title: string; info: string } | null;
    onclose: () => void;
    /** Nom des lignes (« fichier », « session ») : libellés et pluriels. */
    noun: string;
    /** Lignes sélectionnées (au moins la ligne cliquée) et lignes affichées. */
    count: number;
    total: number;
    /** Libellé de la copie et texte copié (une ligne par élément sélectionné). */
    copyLabel: string;
    copyText: () => string;
    onselectAll: () => void;
    onclear: () => void;
    ondelete: () => void;
  };

  let { menu, onclose, noun, count, total, copyLabel, copyText, onselectAll, onclear, ondelete }: Props = $props();

  const many = (n: number) => `${n} ${noun}${n > 1 ? "s" : ""}`;

  function act(fn: () => void) {
    onclose();
    fn();
  }
  async function copy() {
    const text = copyText();
    onclose();
    try {
      await navigator.clipboard.writeText(text);
      notice.show(count > 1 ? `${many(count)} copiés` : "Copié");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
      notice.show("Copie impossible : presse-papiers indisponible");
    }
  }
</script>

{#if menu}
  <Menu x={menu.x} y={menu.y} {onclose} label="Historique : {menu.title}" class="ctx-menu">
    <div class="ctx-filename"><span class="truncate" title={menu.title}>{count > 1 ? `${many(count)} sélectionnés` : menu.title}</span></div>
    {#if count <= 1 && menu.info}<div class="ctx-detect-info">{menu.info}</div>{/if}
    <MenuSeparator />

    <MenuItem onclick={() => void copy()}>
      <Copy class="ico-sm shrink-0" /> {copyLabel}{count > 1 ? ` (${count})` : ""}
    </MenuItem>

    <MenuSeparator />

    <MenuItem disabled={count >= total} onclick={() => act(onselectAll)}>
      <ListChecks class="ico-sm shrink-0" /> Tout sélectionner ({total})
    </MenuItem>
    <MenuItem onclick={() => act(onclear)}>
      <ListX class="ico-sm shrink-0" /> Désélectionner
    </MenuItem>

    <MenuSeparator />

    <MenuItem danger title="Suppression définitive, après confirmation" onclick={() => act(ondelete)}>
      <Trash2 class="ico-sm shrink-0" /> Supprimer de l'historique{count > 1 ? ` (${count})` : ""}…
    </MenuItem>
  </Menu>
{/if}
