import { URL, fileURLToPath } from 'node:url'
import babel from '@rolldown/plugin-babel'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import tailwindcss from '@tailwindcss/vite'
import { devtools } from '@tanstack/devtools-vite'
import viteReact, { reactCompilerPreset } from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Plugin, Rolldown } from 'vite'

/** The files of the player page that the entry does not import. */
function getPlayerFiles(bundle: Rolldown.OutputBundle): Array<string> {
  const files = new Set<string>()
  const add = (fileName: string) => {
    const chunk = bundle[fileName]
    if (chunk.type !== 'chunk' || chunk.isEntry || files.has(fileName)) return
    files.add(fileName)
    chunk.imports.forEach(add)
  }
  for (const chunk of Object.values(bundle)) {
    if (
      chunk.type === 'chunk' &&
      chunk.moduleIds.some((id) =>
        /\/(PlayerItemRoute|EpisodeNavigation)\.tsx$/.test(id),
      )
    )
      add(chunk.fileName)
  }
  return [...files]
}

/**
 * Left out of the plugin build: its release job copies every link except icons
 * into Jellyfin's page.
 */
export const standaloneHead: Plugin = {
  name: 'standalone-head',
  transformIndexHtml: {
    order: 'post',
    handler: (_html, { bundle }) => [
      {
        tag: 'link',
        attrs: { rel: 'manifest', href: '/manifest.webmanifest' },
      },
      // The router asks for the player's files only once the entry has run.
      ...(bundle
        ? [
            {
              tag: 'script',
              children: `if(location.pathname.includes('/player/'))for(const f of ${JSON.stringify(getPlayerFiles(bundle))})document.head.append(Object.assign(document.createElement('link'),{rel:'modulepreload',href:'/'+f}))`,
            },
          ]
        : []),
    ],
  },
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    devtools({ removeDevtoolsOnBuild: false }),
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
    }),
    viteReact(),
    babel({
      presets: [reactCompilerPreset()],
    }),
    standaloneHead,
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    // JASSUB benefits from SharedArrayBuffer for multi-threading
    // Using 'credentialless' instead of 'require-corp' to allow cross-origin fetches
    // while still enabling SharedArrayBuffer support
    headers: {
      'Cross-Origin-Embedder-Policy': 'credentialless',
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  },
  preview: {
    // Same headers for preview server
    headers: {
      'Cross-Origin-Embedder-Policy': 'credentialless',
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    // The entry holds React, the router and the Jellyfin client.
    chunkSizeWarningLimit: 1200,
  },
})
