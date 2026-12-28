<!--
  NameChoice — « Comment nommer vos fichiers ? » (Nommage › Nom de sortie) : trois modèles prêts, et une quatrième carte
  quand un modèle personnalisé existe. Chaque carte montre le nom qu'elle donnerait à l'exemple.
-->
<script lang="ts">
  import { ChoiceCards } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { nameCards } from "#lib/stores/app/namingMenuModel";
  import { nameModels } from "#lib/stores/app/nameModels.svelte";
  import { nameExample } from "#lib/renaming/nameExample.svelte";

  const cards = $derived(nameCards(encoder.namingTemplates, nameModels.savedCustom));
</script>

<ChoiceCards title="Comment nommer vos fichiers ?" hint="S'applique aux films, aux séries et aux animés." {cards} onpick={(id) => nameModels.pick(id)}>
  {#snippet extra(c)}{nameExample.nameWith(c.templates) || "Nom vide"}<span class="nc-ext">{nameExample.ext}</span>{/snippet}
</ChoiceCards>

<style>
  .nc-ext { color: var(--color-subtext); }
</style>
