import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";

// (The config runs in Node, but this project has no @types/node; this is all we use.)
declare const process: { env: Record<string, string | undefined> };

// Short commit id of the build, shown in the status bar so it's always clear
// which build is installed (the in-app version only changes on releases).
// GitHub Actions provides GITHUB_SHA; local builds show "dev".
const buildId = process.env.GITHUB_SHA ? process.env.GITHUB_SHA.slice(0, 7) : "dev";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    __BUILD_ID__: JSON.stringify(buildId),
  },
  server: {
    allowedHosts: [
      "",
    ],
  },
});
