// Builds the phone app into outputs/phone: phone/ plus the extension's own
// models, unchanged, and a service worker that knows every file. `--serve`
// also serves it to phones on the same Wi-Fi.
import { createHash } from "node:crypto";
import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const extension = path.join(root, "outputs/cuims-clear-firefox");
const source = path.join(root, "phone");
const out = path.join(root, "outputs/phone");

const SHARED = ["themes.js", "academic-calendar.js", "attendance-model.js", "attendance-view.js", "forecast-model.js", "deadlines-model.js", "phone-pack.js", "phone-qr.js"];
const OWN = ["demo.js", "day-model.js", "view.js", "app.js"];

export function build() {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const file of SHARED) copyFileSync(path.join(extension, file), path.join(out, file));
  for (const file of readdirSync(source)) if (!file.startsWith(".")) copyFileSync(path.join(source, file), path.join(out, file));
  copyFileSync(path.join(extension, "icons/icon.svg"), path.join(out, "icon.svg"));

  const tags = [...SHARED, ...OWN].map((file) => `<script src="${file}"></script>`).join("\n    ");
  writeFileSync(path.join(out, "index.html"), readFileSync(path.join(source, "index.html"), "utf8").replace("<!-- scripts -->", tags));

  const files = readdirSync(out).filter((file) => file !== "sw.js").sort();
  const hash = createHash("sha256");
  for (const file of files) hash.update(file).update(readFileSync(path.join(out, file)));
  const worker = readFileSync(path.join(source, "sw.js"), "utf8")
    .replace('"dev"', JSON.stringify(`clear-${hash.digest("hex").slice(0, 12)}`))
    .replace("FILES = []", `FILES = ${JSON.stringify(["./", ...files])}`);
  writeFileSync(path.join(out, "sw.js"), worker);
  return out;
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };

export function serve(port = 0, host = "127.0.0.1") {
  const server = http.createServer((request, response) => {
    const name = path.basename(new URL(request.url, "http://x").pathname) || "index.html";
    const file = path.join(out, name);
    if (!existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, { "content-type": TYPES[path.extname(name)] || "application/octet-stream", "cache-control": "no-store" });
    createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  build();
  console.log(`Built ${path.relative(root, out)}`);
  if (process.argv.includes("--serve")) {
    const port = 8790;
    await serve(port, "0.0.0.0");
    const address = Object.values(networkInterfaces()).flat().find((entry) => entry.family === "IPv4" && !entry.internal)?.address;
    console.log(`On this Mac: http://localhost:${port}/\nOn a phone on the same Wi-Fi: http://${address}:${port}/`);
  }
}
