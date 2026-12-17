import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `--mode demo` builds one self-contained HTML page with made-up data.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'demo' ? [viteSingleFile()] : [],
  build: { outDir: mode === 'demo' ? 'dist-demo' : 'dist' },
}));
