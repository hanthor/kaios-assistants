import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import * as auth from "./auth.mjs";
import * as chats from "./chats.mjs";
import * as sessions from "./sessions.mjs";
import { assistants, code, port, root } from "./config.mjs";

const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/manifest.webmanifest": ["manifest.webmanifest", "application/manifest+json"],
  "/icon-56.png": ["icon-56.png", "image/png"],
  "/icon-112.png": ["icon-112.png", "image/png"],
};
const COOKIE = "phone";
// Where KaiOS runs the installed app. A port is only there in the tests.
const APP = /^http:\/\/assistants\.localhost(:\d+)?$/;

class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const cookie = (request) =>
  (request.headers.cookie ?? "").split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);

async function body(request) {
  // A page on another site can't set this header, so it can't act in the phone's name.
  if (request.headers["x-flip"] !== "1") throw new Refused(403, "Missing header");
  const parts = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > 64_000) throw new Refused(413, "Too long");
    parts.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString() || "{}") ?? {};
  } catch {
    throw new Refused(400, "Not JSON");
  }
}

function said({ text }) {
  if (typeof text !== "string" || !text.trim()) throw new Refused(400, "Nothing to send");
  return text.trim();
}

async function api(request, url, response) {
  const { method } = request;
  const [, , kind, id, action] = url.pathname.split("/");

  if (kind === "pair" && method === "POST") {
    const input = await body(request);
    const token = auth.pair(String(input.code ?? "").replace(/\D/g, ""));
    if (!token) throw new Refused(403, "Wrong or expired code");
    // The installed app keeps the secret itself. A web page never gets to see it.
    if (input.app === true && APP.test(request.headers.origin ?? "")) return { secret: token };
    const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(request.headers.host ?? "");
    response.setHeader("set-cookie",
      `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=34560000${local ? "" : "; Secure"}`);
    return { ok: true };
  }

  const phone = auth.phone(request.headers.authorization?.replace(/^Bearer /, "") ?? cookie(request));
  if (!phone) throw new Refused(401, "Pair this phone first");
  const mayCode = code.enabled && phone.code;

  if (kind === "home") {
    return {
      code: mayCode,
      assistants: Object.entries(assistants).map(([id, { name, key, keyName, model, site }]) =>
        ({ id, name, model, site, ready: Boolean(key), keyName })),
    };
  }

  const isCode = kind === "code";
  if (isCode ? !mayCode : kind !== "chats") throw new Refused(404, "Not found");

  if (!id) {
    if (method === "GET") {
      if (isCode) return { items: await sessions.list() };
      return { items: await chats.list(phone.person, url.searchParams.get("assistant")) };
    }
    if (method !== "POST") throw new Refused(405, "Not allowed");
    const input = await body(request);
    const text = said(input);
    if (isCode) {
      const session = await sessions.create(input.folder, text);
      if (!session) throw new Refused(400, "Claude Code can't start in that folder");
      return { id: session.id };
    }
    if (!Object.hasOwn(assistants, input.assistant) || !assistants[input.assistant].key) throw new Refused(400, "No key for that assistant");
    return { id: (await chats.create(phone.person, input.assistant, text)).id };
  }

  if (isCode && id === "folders" && method === "GET") return { items: await sessions.folders() };

  const from = isCode ? sessions : chats;
  const conversation = isCode ? await sessions.get(id) : await chats.get(phone.person, id);
  if (!conversation) throw new Refused(404, "Not found");

  if (method === "GET") {
    const version = Number(url.searchParams.get("since") ?? 0);
    const gone = new AbortController();
    response.on("close", () => gone.abort());
    await conversation.wait(version, 20_000, gone.signal);
    return { assistant: conversation.assistant, folder: conversation.folder, ...conversation.since(version) };
  }
  if (method !== "POST") throw new Refused(405, "Not allowed");
  const input = await body(request);
  if (action === "send") {
    const text = said(input);
    if (conversation.status !== "idle") throw new Refused(409, "Still busy. Stop it first, or wait.");
    await from.send(conversation, text);
  } else if (action === "stop") {
    from.stop(conversation);
  } else if (action === "answer" && isCode) {
    if (!sessions.answer(conversation, input)) throw new Refused(409, "That was already answered");
  } else if (action === "delete" && !isCode) {
    await chats.remove(conversation);
  } else {
    throw new Refused(404, "Not found");
  }
  return { ok: true };
}

export const server = createServer(async (request, response) => {
  const url = new URL(request.url, "http://localhost");
  response.setHeader("content-security-policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("referrer-policy", "no-referrer");
  try {
    if (url.pathname.startsWith("/api/")) {
      response.setHeader("vary", "origin");
      if (APP.test(request.headers.origin ?? "")) {
        response.setHeader("access-control-allow-origin", request.headers.origin);
        response.setHeader("access-control-allow-headers", "authorization, content-type, x-flip");
        response.setHeader("access-control-max-age", "86400");
        if (request.method === "OPTIONS") return response.writeHead(204).end();
      }
      const answer = await api(request, url, response);
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify(answer));
      return;
    }
    const file = Object.hasOwn(FILES, url.pathname) && FILES[url.pathname];
    if (!file) throw new Refused(404, "Not found");
    const content = await readFile(join(root, "public", file[0]));
    response.writeHead(200, { "content-type": file[1], "cache-control": "no-cache" });
    response.end(content);
  } catch (error) {
    if (!(error instanceof Refused)) console.error(error);
    if (response.headersSent) return response.end();
    response.writeHead(error.status ?? 500, { "content-type": "application/json", "cache-control": "no-store" });
    response.end(JSON.stringify({ error: error.status ? error.message : "Something went wrong on the server" }));
  }
});

// Only this computer can connect. A tunnel or a reverse proxy brings the phone here over HTTPS.
server.listen(port, "127.0.0.1", () => {
  const ready = Object.values(assistants).filter(({ key }) => key).map(({ name }) => name);
  console.log(`Listening on http://127.0.0.1:${port}`);
  console.log(`Claude Code sessions: ${code.enabled ? "on" : "off"}. Chats: ${ready.join(", ") || "none, add keys to .env"}.`);
});
