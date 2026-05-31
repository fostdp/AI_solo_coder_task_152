import { defineConfig } from 'vite'
import path from 'path'

export default defineConfig({
  root: 'public',
  base: './',
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
    sourcemap: false,
    minify: 'esbuild',
    target: 'es2018',
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'public/index.html')
      },
      output: {
        manualChunks: {
          'transport-core': ['./public/transport_model.js'],
          'transport-config': ['./public/transport_config.js'],
          'ui-components': ['./public/ui.js'],
          'api-client': ['./public/api.js']
        },
        chunkFileNames: 'assets/js/[name]-[hash].js',
        entryFileNames: 'assets/js/[name]-[hash].js',
        assetFileNames: 'assets/[ext]/[name]-[hash][extname]'
      }
    },
    chunkSizeWarningLimit: 100
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true
      }
    }
  }
})
