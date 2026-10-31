import { fileURLToPath, URL } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { normalizePath } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

const require = createRequire(import.meta.url);
const pdfjsPath = path.dirname(require.resolve('pdfjs-dist/package.json'));

export default defineConfig({
    envDir: './env',
    plugins: [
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
    test: {
        globals: true,
        environment: 'jsdom',
        setupFiles: ['./src/test/setup.ts'],
        // Screen tests render whole HeroUI pages in jsdom; the 5 s default is too tight on slower machines.
        testTimeout: 30_000,
    },
});
