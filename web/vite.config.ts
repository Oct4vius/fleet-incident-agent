import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development the console calls /api on the Vite server, which forwards to the agent API.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { "/api": process.env.API_URL ?? "http://127.0.0.1:3000" },
  },
});
