import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `npm run dev` proxies the API to `jobbird serve --dev` on 8765.
const api = { target: "http://127.0.0.1:8765", changeOrigin: true };

export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": api, "/files": api } },
});
