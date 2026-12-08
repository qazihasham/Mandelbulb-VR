import { defineConfig, type Plugin } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const AUDIO_EXT = /\.(mp3|ogg|m4a|wav|flac)$/i;
const IMAGE_EXT = /\.(hdr|exr|jpg|jpeg|png|webp)$/i;

function assetLists(isPublic: boolean): Plugin {
  const id = 'virtual:assets';
  const list = (dir: string, ext: RegExp) => {
    const abs = resolve(import.meta.dirname, 'public', dir);
    return existsSync(abs) ? readdirSync(abs).filter((f) => ext.test(f)).map((f) => `${dir}/${f}`) : [];
  };
  return {
    name: 'asset-lists',
    resolveId: (source) => (source === id ? '\0' + id : undefined),
    load(loadId) {
      if (loadId !== '\0' + id) return;
      const music = isPublic ? [] : list('music', AUDIO_EXT);
      const backdrops = list('backdrops', IMAGE_EXT);
      return `export const music = ${JSON.stringify(music)};\nexport const backdrops = ${JSON.stringify(backdrops)};`;
    },
    closeBundle() {
      if (isPublic) rmSync(resolve(__dirname, 'dist/music'), { recursive: true, force: true });
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [basicSsl(), assetLists(mode === 'public')],
  server: { host: true, port: 5173 },
  preview: { host: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
}));
