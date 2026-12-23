import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, '../../packages/shared/src'),
      '@client': path.resolve(__dirname, 'src'),
      '@data': path.resolve(__dirname, '../../data')
    }
  },
server: {
  port: 5173,
  strictPort: true,
  open: false,
  watch: {
    ignored: ['**/src-tauri/**'],
  },
},
  build: {
    target: 'esnext',
  },
});
