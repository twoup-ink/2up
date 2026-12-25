import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const target = "http://127.0.0.1:3791"

export default defineConfig({
  root: "web",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true },
  server: {
    port: 3790,
    strictPort: true,
    proxy: {
      "/v1": target,
      "/community/api": target,
      "/ws": { target, ws: true },
    },
  },
})
