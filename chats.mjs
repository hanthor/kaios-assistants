// Chats with the assistants over their APIs. Each is one JSON file under data/chats/<person>/.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { assistants, dataDir } from "./config.mjs";
import { Conversation } from "./conversation.mjs";

const STYLE =
  "The person reads your replies on a flip phone with a 240 pixel wide screen and types on a number pad. " +
  "Keep replies short unless they ask for more. Use plain paragraphs and simple lists, with no tables and no headings.";
const ID = /^[0-9a-f-]{36}$/;
const open = new Map(); // "<person>/<id>" to its conversation

const folder = (person) => join(dataDir, "chats", person);

async function load(person, id) {
  if (!ID.test(id)) return null;
  const key = `${person}/${id}`;
  if (open.has(key)) return open.get(key);
  let saved;
  try {
    saved = JSON.parse(await readFile(join(folder(person), `${id}.json`), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  if (open.has(key)) return open.get(key); // opened by another request in the meantime
  const chat = Object.assign(new Conversation(), { id, person, assistant: saved.assistant, title: saved.title });
  chat.replace(saved.messages);
  open.set(key, chat);
  return chat;
}

async function save(chat) {
  const messages = chat.messages.map(({ role, text }) => ({ role, text }));
  const file = join(folder(chat.person), `${chat.id}.json`);
  const text = JSON.stringify({ assistant: chat.assistant, title: chat.title, updated: Date.now(), messages });
  // One after another, and never half a file.
  chat.saving = (chat.saving ?? Promise.resolve()).catch(() => {}).then(async () => {
    if (chat.deleted) return;
    await mkdir(folder(chat.person), { recursive: true, mode: 0o700 });
    await writeFile(`${file}.new`, text, { mode: 0o600 });
    await rename(`${file}.new`, file);
  });
  await chat.saving;
}

export async function list(person, assistant) {
  const names = await readdir(folder(person)).catch(() => []);
  const chats = [];
  for (const name of names.filter((name) => name.endsWith(".json"))) {
    const saved = JSON.parse(await readFile(join(folder(person), name), "utf8"));
    if (saved.assistant === assistant) {
      chats.push({ id: name.slice(0, -5), title: saved.title, updated: saved.updated });
    }
  }
  return chats.sort((a, b) => b.updated - a.updated).slice(0, 50);
}

export const get = load;

export async function create(person, assistant, text) {
  const chat = Object.assign(new Conversation(), { id: randomUUID(), person, assistant, title: text.slice(0, 60) });
  open.set(`${person}/${chat.id}`, chat);
  await send(chat, text);
  return chat;
}

export async function remove(chat) {
  chat.deleted = true;
  stop(chat);
  await chat.saving?.catch(() => {});
  await unlink(join(folder(chat.person), `${chat.id}.json`)).catch(() => {});
  open.delete(`${chat.person}/${chat.id}`);
}

export function stop(chat) {
  chat.abort?.abort();
}

export async function send(chat, text) {
  chat.status = "running";
  chat.add("user", text);
  await save(chat);
  void reply(chat);
}

async function reply(chat) {
  const abort = (chat.abort = new AbortController());
  const assistant = assistants[chat.assistant];
  // Errors are shown in the chat but aren't part of what was said.
  const history = chat.messages
    .filter(({ role, text }) => (role === "user" || role === "assistant") && text)
    .map(({ role, text }) => ({ role, content: text }));
  let answer;
  const write = (text) => {
    if (!text) return;
    answer ??= chat.add("assistant", "");
    answer.text += text;
    chat.changed(answer);
  };
  try {
    const note = chat.assistant === "claude"
      ? await askClaude(assistant, history, write, abort.signal)
      : await askOpenAiStyle(assistant, history, write, abort.signal);
    if (note) chat.add("error", note);
    else if (!answer) chat.add("error", `${assistant.name} sent an empty reply.`);
  } catch (error) {
    chat.add("error", abort.signal.aborted ? "Stopped." : `${assistant.name}: ${String(error.message).slice(0, 300)}`);
  }
  chat.set({ status: "idle" });
  await save(chat).catch((error) => console.error("Could not save a chat:", error.message));
}

/** Each writes the reply as it arrives, and returns what to tell the person if it was cut short. */
async function askClaude({ key, baseURL, model }, messages, write, signal) {
  const client = new Anthropic({ apiKey: key, baseURL });
  const stream = client.beta.messages.stream({
    model, max_tokens: 16000, system: STYLE, messages,
    cache_control: { type: "ephemeral" },
    // If a safety check declines the request, a second model answers it instead.
    betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
  }, { signal });
  stream.on("text", write);
  const { stop_reason } = await stream.finalMessage();
  if (stop_reason === "refusal") return "Claude declined to answer this.";
  if (stop_reason === "max_tokens") return "The reply was too long and was cut off.";
}

async function askOpenAiStyle({ key, baseURL, model }, messages, write, signal) {
  const response = await fetch(`${baseURL.replace(/\/$/, "")}/chat/completions`, {
    method: "POST", signal,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model, stream: true, messages: [{ role: "system", content: STYLE }, ...messages] }),
  });
  if (!response.ok) {
    const body = await response.text();
    let message = body;
    try {
      const parsed = JSON.parse(body);
      message = (Array.isArray(parsed) ? parsed[0] : parsed).error?.message ?? body;
    } catch {}
    throw new Error(`error ${response.status}. ${message}`);
  }
  const decoder = new TextDecoder();
  let rest = "";
  let finish;
  for await (const chunk of response.body) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split(/\r?\n/);
    rest = lines.pop();
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      const event = JSON.parse(data);
      if (event.error) throw new Error(event.error.message ?? "the reply failed");
      write(event.choices?.[0]?.delta?.content);
      finish = event.choices?.[0]?.finish_reason ?? finish;
    }
  }
  if (finish === "length") return "The reply was too long and was cut off.";
  if (finish === "content_filter") return "The reply was blocked by a safety filter.";
  if (!finish) return "The connection was lost before the reply ended.";
}
