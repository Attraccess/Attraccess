/// <reference types='vitest' />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import federation from '@originjs/vite-plugin-federation';
import { VitePWA } from 'vite-plugin-pwa';
// @ts-expect-error - site.webmanifest.json is not a module
import siteWebManifest from './src/service-worker/site.webmanifest.json';
import tailwindcss from '@tailwindcss/vite';
import frontendPackage from './package.json';
import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';
import { workspaceAliases } from '../../tools/vite/workspace-aliases';

export function normalizeFederationFsUrlsPlugin(): Plugin {
  return {
    name: 'attraccess:normalize-federation-fs-urls',
    enforce: 'post',
    transform(code, id) {
      if (id !== '\0virtual:__federation__') return;
      return code.replaceAll('/@fs//', '/@fs/');
    },
  };
}

const GRAPESJS_MJML_GLOBAL_SHIM = 'new Function("return this")()';

/**
 * grapesjs-mjml's bundle finds the global object with `new Function("return this")()`, which runs once Vite bundles it
 * as strict ESM; a script policy without 'unsafe-eval' reports that. Use `globalThis` instead. Fails the build when an
 * upgrade drops the shim, so this plugin is reviewed (and removed) then. Production build only: the dev server serves
 * grapesjs-mjml pre-bundled, which plugin transforms never see.
 */
export function grapesjsMjmlGlobalThisPlugin(): Plugin {
  return {
    name: 'attraccess:grapesjs-mjml-global-this',
    apply: 'build',
    transform(code, id) {
      if (!/[\\/]grapesjs-mjml[\\/]dist[\\/]index\.js$/.test(id.split('?')[0])) return;
      if (!code.includes(GRAPESJS_MJML_GLOBAL_SHIM)) {
        throw new Error(
          `grapesjs-mjml no longer contains ${GRAPESJS_MJML_GLOBAL_SHIM}: review grapesjsMjmlGlobalThisPlugin`,
        );
      }
      return { code: code.replaceAll(GRAPESJS_MJML_GLOBAL_SHIM, 'globalThis'), map: null };
    },
  };
}

function configuredPort(name: string, fallback: number): number {
  return Number(process.env[name]) || fallback;
}

export default defineConfig(({ command }) => {
  const isDev = command === 'serve';
  const apiProxyTarget = process.env.VITE_API_PROXY_TARGET || 'http://localhost:3000';

  return {
    resolve: {
      alias: workspaceAliases(),
    },
    root: __dirname,
    cacheDir: '../../node_modules/.vite/apps/frontend',
    server: {
      port: configuredPort('VITE_PORT', 4200),
      host: '0.0.0.0',
      ...(isDev
        ? {
            proxy: {
              '/api': {
                target: apiProxyTarget,
                // Keep the browser's Host so the API sees the address the page was served from and
                // approves it as the app's own website (any port, 127.0.0.1 or LAN address).
                changeOrigin: false,
                ws: true,
              },
              // OAuth discovery for MCP clients is served by the API at the origin root.
              '/.well-known': {
                target: apiProxyTarget,
                changeOrigin: false,
              },
              '/cdn': {
                target: apiProxyTarget,
                changeOrigin: true,
              },
            },
          }
        : {}),
    },
    preview: {
      port: configuredPort('VITE_PREVIEW_PORT', 4300),
      host: '0.0.0.0',
    },
    // Imported on first use by the QR scanner; unlisted, the dev server would reload the page when it finds it.
    optimizeDeps: { include: ['zxing-wasm/reader'] },
    plugins: [
      tailwindcss(),
      react(),
      federation({
        name: 'attraccess',
        remotes: {
          // Dynamic remotes will be loaded at runtime
          // dummy remote so that vite prepares the shared libs,
          // otherwise the shared libs are not loaded and the dynamic remotes are not working
          dummy: './dummy.js',
        },
        shared: {
          react: { requiredVersion: '*' },
          'react-dom': { requiredVersion: '*' },
          'react-router-dom': { requiredVersion: '*' },
          'react-pluggable': { requiredVersion: '*' },
          '@heroui/react': { requiredVersion: '*' },
          'lucide-react': { requiredVersion: '*' },
          '@tanstack/react-query': { requiredVersion: '*' },
          // Workspace libraries follow the host release; aliases have no node_modules/package.json.
          '@attraccess/plugins-frontend-ui': { requiredVersion: '*', version: frontendPackage.version },
        },
      }),
      normalizeFederationFsUrlsPlugin(),
      grapesjsMjmlGlobalThisPlugin(),
      VitePWA({
        workbox: {
          // Inert under `injectManifest`; kept in sync with `injectManifest` below.
          // Deliberately excludes `wasm`: apps/frontend/public/openscad/openscad.wasm
          // is 10.3 MB and is fetched on demand by the /printables page only.
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,jpeg,webp,bin,json}'],
          cleanupOutdatedCaches: true,
        },
        includeAssets: ['**/*.{js,css,html,ico,png,svg,jpg,jpeg,webp,bin,json}'],
        manifest: siteWebManifest,
        // 'prompt': nothing reloads the page on its own; src/pwa-update drives the update flow.
        registerType: 'prompt',
        // src/pwa-update/register.ts registers the worker; never inject the plugin's own registerSW.js.
        injectRegister: false,
        srcDir: 'src',
        filename: 'service-worker.ts',
        strategies: 'injectManifest',
        injectManifest: {
          minify: process.env.NODE_ENV === 'production',
          enableWorkboxModulesLogs: false,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          // With strategies: 'injectManifest', workbox-build reads globPatterns from
          // *this* object, not from the `workbox` option above (that one only applies
          // to the 'generateSW' strategy and is otherwise inert here). Its own default
          // is ['**/*.{js,wasm,css,html}'], which WOULD precache openscad.wasm.
          // Deliberately excludes `wasm`: apps/frontend/public/openscad/openscad.wasm
          // is 10.3 MB and is fetched on demand by the /printables page only.
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,jpeg,webp,bin,json}'],
          // Font Awesome's legacy SVG font (only very old iOS Safari reads it) for the email designer; browsers load
          // the woff2 on demand.
          globIgnores: ['**/fontawesome-webfont-*.svg'],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      nxReadySignal(),
    ],
    worker: {
      format: 'es',
    },
    build: {
      outDir: '../../dist/apps/frontend',
      emptyOutDir: true,
      reportCompressedSize: true,
      commonjsOptions: {
        transformMixedEsModules: true,
      },
      target: 'esnext',
      minify: 'esbuild',
    },
  };
});
