import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: {
    rollupOptions: {
      input: {
        main: new URL("./index.html", import.meta.url).pathname,
        homepage: new URL("./homepage.html", import.meta.url).pathname,
      },
    },
  },
});
