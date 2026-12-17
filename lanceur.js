// Lance le serveur des overlays et le relance tout seul après une mise à jour.
"use strict";
const { spawn, spawnSync } = require("child_process"), fs = require("fs"), path = require("path");
const args = process.argv.slice(2);
const pkg = () => { try { return JSON.stringify(JSON.parse(fs.readFileSync(path.join(__dirname, "package.json"), "utf8")).dependencies); } catch { return ""; } };
let deps = pkg();
function lancer() {
  const p = spawn(process.execPath, [path.join(__dirname, "serveur.js"), ...args], { stdio: "inherit", cwd: __dirname });
  p.on("exit", code => {
    if (code !== 3) process.exit(code || 0);
    console.log("\n🔄 Mise à jour installée, redémarrage...\n");
    if (pkg() !== deps) { deps = pkg(); spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["install"], { stdio: "inherit", cwd: __dirname, shell: true }); }
    setTimeout(lancer, 800);
  });
}
lancer();
