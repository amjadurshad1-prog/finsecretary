// Builds the four websites into dist/: FinSecretary and its three fictional partners.
//
//   node tools/build.mjs --kit <agentic-web repo>                      local addresses
//   node tools/build.mjs --kit <agentic-web repo> --main https://app.example.com \
//        --northlight https://a.example.com --commons https://b.example.com --harbourquill https://c.example.com
//
// --kit is a copy of https://github.com/cognizant-ai-labs/agentic-web. Its build script turns
// each .hocon into the published network file and checks it. Addresses may include a folder.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { GROCERS, PARTNERS } from "../partners/partners.mjs";
import { grocerFiles } from "../partners/grocer-template.mjs";
import { partnerFiles } from "../partners/template.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args[i + 1]; };
const kit = option("kit");
const builder = kit && resolve(kit, "skills/agentify-website/scripts/build_network.mjs");
if (!builder || !existsSync(builder)) { console.error("Pass --kit <folder of the agentic-web repository>."); process.exit(2); }
const dist = resolve(root, option("out", "dist"));
if (!relative(root, dist) || relative(root, dist).startsWith("..")) { console.error("--out must be a folder inside the project."); process.exit(2); }

const address = (name, fallback) => {
  const url = new URL(option(name, fallback));
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) { console.error(`--${name} must use https.`); process.exit(2); }
  return url.href.replace(/\/$/, "");
};
const main = address("main", "http://127.0.0.1:8080");
const SITES = [...PARTNERS.map((p) => ({ ...p, files: partnerFiles })), ...GROCERS.map((g) => ({ ...g, files: grocerFiles }))];
const at = Object.fromEntries(SITES.map((p) => [p.id, address(p.id, `http://localhost:${p.port}`)]));

const write = (folder, name, text) => { const file = join(folder, name); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
const walk = (folder) => readdirSync(folder).flatMap((n) => { const f = join(folder, n); return statSync(f).isDirectory() ? walk(f) : [f]; });

// Other sites must be able to read the public agent files and frame the bridge.
const HTACCESS = `# Apache and LiteSpeed (Hostinger)
<IfModule mod_headers.c>
  Header always set Access-Control-Allow-Origin "*"
  Header always set X-Content-Type-Options "nosniff"
  Header always set Referrer-Policy "no-referrer"
</IfModule>
<IfModule mod_mime.c>
  AddType application/json .json
  AddType text/javascript .js .mjs
  AddType application/manifest+json .webmanifest
</IfModule>
<FilesMatch "\\.(html|json|js|mjs|css)$">
  <IfModule mod_headers.c>
    Header set Cache-Control "no-cache"
  </IfModule>
</FilesMatch>
`;
const HEADERS = "/*\n  Access-Control-Allow-Origin: *\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Cache-Control: no-cache\n"; // Netlify, Cloudflare Pages

function network(folder, name) {
  const run = spawnSync(process.execPath, [builder, join(folder, `${name}.hocon`), "--manifest", join(folder, "agent-manifest.json")], { encoding: "utf8" });
  const text = `${run.stdout}${run.stderr}`;
  for (const line of text.split("\n")) if (/WARNING|ERROR/.test(line) || (run.status && line.trim())) console.log(`  ${line}`);
  if (run.status) { console.error(`Build of ${name} failed.`); process.exit(1); }
}
/** agent-network.json: a small discovery file that points at the manifest the spec defines. */
function discovery(folder, site) {
  const manifest = JSON.parse(readFileSync(join(folder, "agent-manifest.json"), "utf8"));
  const doc = (up) => JSON.stringify({
    version: 1, profile: "Open Agentic Web MVP 0.3", name: manifest.brand, manifest: `${up}agent-manifest.json`,
    note: "Discovery copy for people and tools. The manifest is the file the specification defines.",
    networks: manifest.networks.map((n) => ({ name: n.name, front_man: n.front_man, description: n.description, url: `${site}/${n.name}`, definition: `${up}${n.hocon.replace(/^\.\//, "")}` })),
    actions_bridge: `${up}${manifest.actions.bridge.replace(/^\.\//, "")}`, peer_policy: manifest.peer_policy.mode,
  }, null, 2);
  write(folder, "agent-network.json", doc("./"));
  write(folder, ".well-known/agent-network.json", doc("../"));
  write(folder, ".htaccess", HTACCESS); write(folder, "_headers", HEADERS); write(folder, ".nojekyll", "");
}

rmSync(dist, { recursive: true, force: true });
for (const p of SITES) {
  const folder = join(dist, p.id);
  for (const [name, text] of Object.entries(p.files(p))) write(folder, name, text);
  cpSync(join(root, "site/runtime"), join(folder, "runtime"), { recursive: true });
  network(folder, p.network); discovery(folder, at[p.id]);
  console.log(`${p.brand}: ${at[p.id]}/${p.network}`);
}
const home = join(dist, "finsecretary");
cpSync(join(root, "site"), home, { recursive: true });
for (const name of ["finsecretary.hocon", "partners.json", "agent-manifest.json"]) {
  let text = readFileSync(join(home, name), "utf8");
  for (const p of SITES) {
    text = text.replaceAll(`https://${p.id}.example/${p.network}`, `${at[p.id]}/${p.network}`).replaceAll(`"https://${p.id}.example"`, `"${new URL(at[p.id]).origin}"`);
  }
  if (name === "agent-manifest.json") { const m = JSON.parse(text); m.allowed_peers = [...new Set(m.allowed_peers)]; text = JSON.stringify(m, null, 2); }
  if (SITES.some((p) => new RegExp(`//${p.id}\\.example(?![.\\w-])`).test(text))) { console.error(`${name} still holds an example address.`); process.exit(1); }
  writeFileSync(join(home, name), text);
}
network(home, "finsecretary"); discovery(home, main);

// The offline copy: a list of the page's own files and a version that changes with them.
const files = walk(home).map((f) => relative(home, f).replaceAll("\\", "/")).filter((f) => !/^(\.|_headers|sw\.js|bridge\/)|\.hocon$|\.map$/.test(f)).sort();
const hash = createHash("sha256");
for (const f of files) hash.update(f).update(readFileSync(join(home, f)));
write(home, "sw.js", readFileSync(join(root, "tools/sw.template.js"), "utf8").replace("__VERSION__", hash.digest("hex").slice(0, 12)).replace("__FILES__", JSON.stringify(["./", ...files])));
console.log(`FinSecretary: ${main}/finsecretary\nBuilt into ${dist}`);
