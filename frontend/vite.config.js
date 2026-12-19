import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Fixed port: the API's CORS allow-list contains http://localhost:5173
  server: { port: 5173, strictPort: true },
});