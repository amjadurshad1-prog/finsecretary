// Serves dist/ for local use: node tools/serve.mjs. Each site gets its own origin. FinSecretary
// opens on 127.0.0.1 and the partners on localhost, so a local key cookie never reaches them.
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { extname, join, resolve, sep, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { GROCERS, PARTNERS } from "../partners/partners.mjs";
const dist = resolve(dirname(fileURLToPath(import.meta.url)), "../dist");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
function serve(name, port, host) {
  const base = join(dist, name);
  createServer((req, res) => {
    let file;
    try { file = resolve(base, `.${decodeURIComponent(new URL(req.url, "http://x").pathname)}`); } catch { res.writeHead(400).end(); return; }
    if (file !== base && !file.startsWith(base + sep)) { res.writeHead(403).end(); return; }
    try { if (statSync(file).isDirectory()) file = join(file, "index.html"); statSync(file); } catch { res.writeHead(404, { "Access-Control-Allow-Origin": "*" }).end("Not found"); return; }
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache" });
    if (req.method === "HEAD") res.end(); else createReadStream(file).pipe(res);
  }).listen(port, "127.0.0.1", () => console.log(`${name}: http://${host}:${port}/`));
}
serve("finsecretary", 8080, "127.0.0.1");
for (const p of [...PARTNERS, ...GROCERS]) serve(p.id, p.port, "localhost");
