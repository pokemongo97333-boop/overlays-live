// Pour moi (Claude) : prépare version.json avant de pousser une nouvelle version.
// node outils_version.js "ce qui change"
"use strict";
const fs = require("fs"), path = require("path");
const f = path.join(__dirname, "version.json");
const ancien = (() => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return { version: 0 }; } })();
const fichiers = ["serveur.js", "maj.js", "lanceur.js", "package.json", "LISEZMOI.txt",
  ...fs.readdirSync(path.join(__dirname, "public")).map(n => "public/" + n)];
fs.writeFileSync(f, JSON.stringify({ version: ancien.version + 1, notes: process.argv[2] || "", fichiers }, null, 1) + "\n");
console.log("version", ancien.version + 1, fichiers.length, "fichiers");
