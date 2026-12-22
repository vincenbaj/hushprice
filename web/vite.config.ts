import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// These headers let the browser use several processor cores to encrypt.
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  plugins: [react()],
  server: { headers },
  preview: { headers },
});
