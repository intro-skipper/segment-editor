import { URL, fileURLToPath } from 'node:url'
import babel from '@rolldown/plugin-babel'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import tailwindcss from '@tailwindcss/vite'
import { devtools } from '@tanstack/devtools-vite'
import viteReact, { reactCompilerPreset } from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

/**
 * Left out of the plugin build: its release job copies every link except icons
 * into Jellyfin's page.
 */
export const manifestLink: Plugin = {
  name: 'manifest-link',
  transformIndexHtml: () => [
    { tag: 'link', attrs: { rel: 'manifest', href: '/manifest.webmanifest' } },
  ],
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
    manifestLink,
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
          groups: [
            {
              name: 'react-vendor',
              test: /[\\/]node_modules[\\/](react|react-dom|zod)[\\/]/,
            },
            {
              name: 'tanstack-vendor',
              test: /[\\/]node_modules[\\/]@tanstack[\\/](react-form|react-hotkeys|react-query|react-router)[\\/]/,
            },
            {
              name: 'ui-vendor',
              test: /[\\/]node_modules[\\/](@base-ui[\\/]react|lucide-react|sonner|class-variance-authority|clsx|tailwind-merge)[\\/]/,
            },
            {
              name: 'media-vendor',
              test: /[\\/]node_modules[\\/]fast-blurhash[\\/]/,
            },
            {
              name: 'hls-vendor',
              test: /[\\/]node_modules[\\/]hls\.js[\\/]/,
            },
            {
              name: 'subtitle-vendor',
              test: /[\\/]node_modules[\\/]jassub[\\/]/,
            },
            {
              name: 'jellyfin-vendor',
              test: /[\\/]node_modules[\\/](@jellyfin[\\/]sdk|axios)[\\/]/,
            },
            {
              name: 'i18n-vendor',
              test: /[\\/]node_modules[\\/](i18next|react-i18next)[\\/]/,
            },
          ],
        },
      },
    },
  },
})
