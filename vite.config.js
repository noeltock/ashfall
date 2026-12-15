import { defineConfig } from "vite";
import { resolve } from "node:path";
export default defineConfig({
  root: "app",
  input: { field: resolve("app/field/index.html") },
  build: { outDir: "../dist", emptyOutDir: true },
});
