import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { staticPublishPlugin } from './vite/staticPublishPlugin';

export default defineConfig({
  plugins: [react(), staticPublishPlugin()],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
