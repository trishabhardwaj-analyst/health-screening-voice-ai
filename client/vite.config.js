import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // Not used for the WebSocket (client connects directly to VITE_WS_URL),
      // but handy if you add REST endpoints later.
      "/api": "http://localhost:8787",
    },
  },
});
