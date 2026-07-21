// Runs after `vite build`. Vite regenerates dist/ from scratch each build,
// so the server bundle has to be copied in afterward, not before.
const fs = require("fs");
const path = require("path");

const SERVER_SRC = path.join(__dirname, "..", "..", "server");
const DEST = path.join(__dirname, "..", "dist", "server");
const VITE_ROOT = path.join(__dirname, "..")

function copyServerBundle() {
  if (!fs.existsSync(path.join(SERVER_SRC, "dist", "index.js"))) {
    console.error(
      "server/dist/index.js not found — run `npx tsc` in server/ before building the frontend.",
    );
    process.exit(1);
  }

  fs.mkdirSync(DEST, { recursive: true });

  fs.cpSync(path.join(SERVER_SRC, "dist"), path.join(DEST, "dist"), {
    recursive: true,
  });
  fs.cpSync(
    path.join(SERVER_SRC, "node_modules"),
    path.join(DEST, "node_modules"),
    {
      recursive: true,
    },
  );
  fs.copyFileSync(
    path.join(SERVER_SRC, "package.json"),
    path.join(DEST, "package.json"),
  );

  // If cloudflared was already downloaded during your own dev/testing, ship
  // it too — saves the first-run download for whoever installs the app.
  // If it's not there yet, that's fine: the installer downloads it on first
  // launch regardless.
  const binSrc = path.join(SERVER_SRC, "bin");
  if (fs.existsSync(binSrc)) {
    fs.cpSync(binSrc, path.join(DEST, "bin"), { recursive: true });
  }

  console.log("Server bundle copied into", DEST);
}

function copyFiles() {
  if (!fs.existsSync(path.join(VITE_ROOT, "Beacon.bat"))) {
    console.error(
      "Beacon.bat not found in " + VITE_ROOT
    );
    process.exit(1);
  }
  fs.cpSync(
    path.join(VITE_ROOT, "Beacon.bat"),
    path.join(DEST, "Beacon.bat"),
    {
      recursive: true,
    },
  );
  fs.copyFileSync(
    path.join(VITE_ROOT, "Beacon.ps1"),
    path.join(DEST, "Beacon.ps1"),
  );

  console.log("bat & ps1 bundle copied into", DEST);
}

copyServerBundle();
copyFiles();