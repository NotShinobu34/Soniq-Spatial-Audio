import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'motion', 'lucide-react'],
          'vendor-three': ['three', '@react-three/fiber', '@react-three/drei'],
          'vendor-scroll': ['gsap', 'lenis'],
        },
      },
    },
  },
});
