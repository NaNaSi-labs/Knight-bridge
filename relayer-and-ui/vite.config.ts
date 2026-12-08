import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: process.env.GITHUB_PAGES === 'true' ? '/Knight-bridge/' : '/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api/relay': 'http://127.0.0.1:3002',
      '/api/ledger': 'http://127.0.0.1:3002',
      '/api/credentials': 'http://127.0.0.1:3002',
      '/api/live-eth-header': 'http://127.0.0.1:3002',
      '/api/verify-pairing': 'http://127.0.0.1:3001',
      '/api/generate-header-proof': 'http://127.0.0.1:3001',
      '/api/attester-key': 'http://127.0.0.1:3001',
      '/api/benchmarks': 'http://127.0.0.1:3001',
    },
  },
});
