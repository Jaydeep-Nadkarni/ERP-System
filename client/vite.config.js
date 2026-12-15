import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  // client/.env (VITE_API_PROXY, VITE_PORT)
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const API = env.VITE_API_PROXY || 'http://localhost:4000';
  return {
  plugins: [react(), tailwindcss()],
  server: {
    port: Number(env.VITE_PORT) || 5173,
    proxy: {
      '/api': { target: API, changeOrigin: true },
      '/socket.io': { target: API, ws: true, changeOrigin: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          charts: ['recharts'],
          data: ['@tanstack/react-query', '@tanstack/react-table', 'axios', 'socket.io-client'],
        },
      },
    },
  },
  };
});
