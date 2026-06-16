const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const frontendModules = [
  "script.js",
  "src/supabaseClient.js",
  "src/lineClient.js",
  "src/liff.js"
];
const backendFiles = [
  "api/_lib/supabase.js",
  "api/_lib/line.js",
  "api/_lib/inventory.js",
  "api/config.js",
  "api/users/sync.js",
  "api/tools/index.js",
  "api/issues/action.js",
  "api/line/webhook.js",
  "api/cron/daily-report.js"
];

for (const file of frontendModules) {
  const source = fs.readFileSync(path.join(root, file), "utf8");
  new vm.SourceTextModule(source, { identifier: file });
  console.log(`OK ${file}`);
}

for (const file of backendFiles) {
  const result = spawnSync(process.execPath, ["--check", path.join(root, file)], {
    encoding: "utf8"
  });
  if (result.status !== 0) {
    process.stderr.write(result.stderr);
    process.exit(result.status || 1);
  }
  console.log(`OK ${file}`);
}

for (const file of ["package.json", "vercel.json"]) {
  JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
  console.log(`OK ${file}`);
}

const forbidden = ["localStorage", "smart-tool-system-v5"];
for (const file of [...frontendModules, "tool-inventory-system.html"]) {
  const source = fs.readFileSync(path.join(root, file), "utf8");
  for (const token of forbidden) {
    if (source.includes(token)) {
      throw new Error(`${file} 仍包含禁止使用的 ${token}`);
    }
  }
}

console.log("All checks passed.");
