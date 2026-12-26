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
  const chunks = Object.values(bundle)
  // The page already links what the entry imports.
  const linked = new Set(
    chunks.flatMap((chunk) =>
      chunk.type === 'chunk' && chunk.isEntry
        ? [chunk.fileName, ...chunk.imports]
        : [],
    ),
  )
  const files = new Set<string>()
  const add = (fileName: string) => {
    const chunk = bundle[fileName]
    if (chunk.type !== 'chunk' || linked.has(fileName) || files.has(fileName))
      return
    files.add(fileName)
    chunk.imports.forEach(add)
  }
  for (const chunk of chunks) {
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
      {
        tag: 'script',
        // The saved theme, for what shows before the app has run.
        children: `{const s=JSON.parse(localStorage.getItem('segment-editor-app')??'{}').state,c=document.documentElement;if(s?.theme==='light'||s?.theme==='dark'){c.classList.add(s.theme);c.style.colorScheme=s.theme}if(s?.monochrome)c.classList.add('monochrome')}`,
      },
      // The router asks for the player's files only once the entry has run.
      ...(bundle
        ? [
            {
              tag: 'script',
              children: `if(location.pathname.includes('/player/')){document.documentElement.classList.add('opens-player');for(const f of ${JSON.stringify(getPlayerFiles(bundle))})document.head.append(Object.assign(document.createElement('link'),{rel:'modulepreload',href:'/'+f}))}`,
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
    // Keep warning useful, but avoid noise for intentionally large media/vendor chunks
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Chrome runs the first page's code in shorter tasks from two files.
          groups: [
            {
              name: 'libraries',
              tags: ['$initial'],
              test: /[\\/]node_modules[\\/]/,
            },
            // Without it, what the first page shares gets many small files.
            { name: 'app', tags: ['$initial'] },
          ],
        },
      },
    },
  },
})
