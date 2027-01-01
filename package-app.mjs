// npm run package -- https://your.address   makes phone-app/, the app to install on a rooted phone.
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = import.meta.dirname;

export function packageApp(address, out) {
  const url = new URL(address);
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !local) throw new Error("The address must start with https://, or be localhost.");
  rmSync(out, { recursive: true, force: true });
  cpSync(join(root, "public"), out, { recursive: true });
  const page = join(out, "index.html");
  const html = readFileSync(page, "utf8");
  const slot = '<meta name="server" content="">';
  if (!html.includes(slot)) throw new Error("index.html has no place for the address.");
  writeFileSync(page, html.replace(slot, `<meta name="server" content="${url.origin}">`));
  // KaiOS wants the manifest under its language's name as well.
  const manifest = JSON.parse(readFileSync(join(out, "manifest.webmanifest"), "utf8"));
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const text = JSON.stringify({
    ...manifest, lang: "en-US", start_url: "/index.html",
    b2g_features: { version, origin: "assistants", developer: { name: "hanthor", url: "https://github.com/hanthor/kaios-assistants" } },
  }, null, 2);
  for (const name of ["manifest.webmanifest", "manifest.en-US.webmanifest"]) writeFileSync(join(out, name), text);
}

if (process.argv[1] === import.meta.filename) {
  const address = process.argv[2];
  if (!address) {
    console.error("Give your server's address, for example: npm run package -- https://flip.example.com");
    process.exitCode = 1;
  } else {
    packageApp(address, join(root, "phone-app"));
    console.log("Made phone-app/. Install it with: adb root && appscmd install phone-app");
  }
}
