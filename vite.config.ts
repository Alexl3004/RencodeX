import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { configDefaults } from 'vitest/config';

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      preprocess: vitePreprocess(),
      compilerOptions: {
        runes: true
      },
      // Le projet est en mode runes ; @number-flow/svelte est écrit en syntaxe Svelte 4 et doit rester
      // compilé en mode « legacy » (les autres dépendances, ex. layerchart, restent en runes).
      dynamicCompileOptions({ filename }: { filename: string }) {
        if (filename.replace(/\\/g, '/').includes('/node_modules/@number-flow/')) return { runes: false };
      },
      adapter: adapter()
    })
  ],
  server: {
    fs: {
      allow: ['.']
    },
    // src-tauri/ est surveillé par la CLI Tauri, pas par Vite. Sans cette exclusion, le watcher parcourt
    // src-tauri/target (des dizaines de milliers de fichiers, réécrits par cargo pendant `tauri dev`) : le premier
    // chargement dépassait alors le délai de 60 s du module runner SSR (« transport invoke timed out »).
    watch: {
      ignored: ['**/src-tauri/**']
    }
  },
  test: {
    // Les worktrees de .claude/ sont des copies du dépôt (autres branches) : leurs tests ne concernent pas celui-ci.
    exclude: [...configDefaults.exclude, '.claude/**']
  }
});