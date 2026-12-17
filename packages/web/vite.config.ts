// SPDX-License-Identifier: Apache-2.0
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  plugins: [tailwindcss()],
  build: {
    rollupOptions: {
      treeshake: {
        moduleSideEffects: (id) => !id.includes("/transliteration/"),
      },
    },
  },
  esbuild: {
    jsx: "automatic",
  },
});
