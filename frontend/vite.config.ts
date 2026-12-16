import { fileURLToPath, URL } from 'node:url';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { normalizePath } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

const require = createRequire(import.meta.url);
const pdfjsPath = path.dirname(require.resolve('pdfjs-dist/package.json'));
const branding = JSON.parse(
    readFileSync(new URL('../backend/src/po_automation/branding.json', import.meta.url), 'utf8'),
) as { name: string };

export default defineConfig({
    envDir: './env',
    plugins: [
        { name: 'app-branding', transformIndexHtml: (html) => html.replace('%APP_NAME%', branding.name) },
        react(),
        tailwindcss(),
        viteStaticCopy({
            targets: ['cmaps', 'standard_fonts', 'wasm'].map((directory) => ({
                src: normalizePath(path.join(pdfjsPath, directory)),
                dest: `pdfjs/${directory}`,
                rename: { stripBase: true },
            })),
        }),
    ],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
        // `pnpm dev` forwards API calls to the backend started with `uv run backend-dev`, so the relative
        // VITE_API_BASE_URL=/api/v1 works and no CORS setting is needed.
        proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false } },
    },
    test: {
        globals: true,
        environment: 'jsdom',
        setupFiles: ['./src/test/setup.ts'],
        // Screen tests render whole HeroUI pages in jsdom; the 5 s default is too tight on slower machines.
        testTimeout: 30_000,
    },
});
