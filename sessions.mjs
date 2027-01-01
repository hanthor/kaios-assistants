// The Claude Code sessions on this computer, through the Claude Agent SDK. It runs Claude Code as the account that is
// signed in here; no sign-in or token of that account ever reaches the phone.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { basename } from "node:path";
import { getSessionInfo, getSessionMessages, listSessions, query } from "@anthropic-ai/claude-agent-sdk";
import { code } from "./config.mjs";
import { Conversation } from "./conversation.mjs";

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const open = new Map(); // session id to its conversation

export async function list() {
  const sessions = await listSessions({ limit: 40 });
  return sessions.map(({ sessionId, summary, lastModified, cwd }) => ({
    id: sessionId, title: summary, updated: lastModified, folder: cwd ? basename(cwd) : "",
    status: open.get(sessionId)?.status ?? "idle",
  }));
}

/** Where a new session may start: folders from the settings, and those of earlier sessions. */
export async function folders() {
  const used = (await listSessions({ limit: 200 })).map(({ cwd }) => cwd);
  return [...new Set([...code.folders, ...used])].filter((folder) => folder && existsSync(folder)).slice(0, 30);
}

export async function get(id) {
  if (!ID.test(id)) return null;
  let session = open.get(id);
  if (!session) {
    const info = await getSessionInfo(id);
    if (!info) return null;
    session = open.get(id) ?? Object.assign(new Conversation(), { id, folder: info.cwd, title: info.summary, started: true });
    open.set(id, session);
  }
  await refresh(session);
  return session;
}

/** Picks up what was said in a terminal since. */
export async function refresh(session) {
  if (session.status !== "idle" || !session.started) return;
  const info = await getSessionInfo(session.id);
  if (!info || info.lastModified === session.readAt) return;
  const messages = (await getSessionMessages(session.id)).flatMap(shown);
  if (session.status !== "idle") return;
  session.readAt = info.lastModified;
  const same = messages.length === session.messages.filter(({ role }) => role !== "error").length &&
    messages.at(-1)?.text === session.messages.filter(({ role }) => role !== "error").at(-1)?.text;
  if (!same) session.replace(messages);
}

export async function create(folder, text) {
  if (!(await folders()).includes(folder)) return null;
  const session = Object.assign(new Conversation(), { id: randomUUID(), folder, title: text.slice(0, 60), started: false });
  open.set(session.id, session);
  send(session, text);
  return session;
}

export function send(session, text) {
  session.status = "running";
  session.add("user", text);
  void run(session, text);
}

export function stop(session) {
  session.answer?.({ behavior: "deny", message: "Stopped from the phone.", interrupt: true });
  session.abort?.abort();
}

/** The phone's answer to a permission prompt or to Claude's questions. False when it is no longer waiting. */
export function answer(session, { ask, choice, answers }) {
  if (!session.ask || session.ask.id !== ask) return false;
  const { input, updates } = session.pending;
  if (session.ask.questions) {
    if (!answers || typeof answers !== "object") return false;
    session.answer({ behavior: "allow", updatedInput: { ...input, answers } });
  } else if (choice === "allow") {
    session.answer({ behavior: "allow" });
  } else if (choice === "always" && updates.length) {
    session.answer({ behavior: "allow", updatedPermissions: updates });
  } else {
    session.answer({ behavior: "deny", message: "The person said no on their phone." });
  }
  return true;
}

async function run(session, prompt) {
  const abort = (session.abort = new AbortController());
  let live = null; // the message that is being written
  try {
    const turn = query({
      prompt,
      options: {
        ...(session.started ? { resume: session.id } : { sessionId: session.id }),
        cwd: session.folder,
        abortController: abort,
        permissionMode: code.permissionMode,
        systemPrompt: { type: "preset", preset: "claude_code" },
        includePartialMessages: true,
        canUseTool: (tool, input, options) => ask(session, tool, input, options),
      },
    });
    for await (const event of turn) {
      if (event.type === "system" && event.subtype === "init") session.started = true;
      if (event.parent_tool_use_id) continue; // a subagent's own talk
      if (event.type === "stream_event" && event.event.type === "content_block_delta" && event.event.delta.type === "text_delta") {
        live ??= session.add("assistant", "");
        live.text += event.event.delta.text;
        session.changed(live);
      } else if (event.type === "assistant") {
        for (const { role, text } of shown(event)) {
          if (role === "assistant" && live) {
            live.text = text;
            session.changed(live);
            live = null;
          } else {
            session.add(role, text);
          }
        }
      } else if (event.type === "result" && event.is_error) {
        session.add("error", (event.errors?.join(" ") || event.result || "Claude Code stopped with an error.").slice(0, 300));
      }
    }
  } catch (error) {
    session.add("error", abort.signal.aborted ? "Stopped." : `Claude Code: ${String(error.message).slice(0, 300)}`);
  }
  session.pending = session.answer = null;
  session.set({ status: "idle", ask: null });
  const info = await getSessionInfo(session.id).catch(() => null);
  session.readAt = info?.lastModified;
  if (info?.summary && info.summary !== session.title) session.set({ title: info.summary });
}

/** Puts one prompt in front of the person at a time, and waits for the phone. */
function ask(session, tool, input, { signal, title, suggestions = [], suppressAlwaysAllowRule, toolUseID }) {
  const turn = (session.asking ?? Promise.resolve()).then(() => new Promise((resolve) => {
    if (signal.aborted) return resolve({ behavior: "deny", message: "Stopped." });
    const updates = suppressAlwaysAllowRule ? [] : suggestions.map((update) => ({ ...update, destination: "session" }));
    const finish = (result) => {
      session.pending = session.answer = null;
      signal.removeEventListener("abort", cancel);
      session.set({ ask: null, status: "running" });
      resolve(result);
    };
    const cancel = () => finish({ behavior: "deny", message: "Stopped." });
    signal.addEventListener("abort", cancel);
    session.pending = { input, updates };
    session.answer = finish;
    session.set({
      status: "waiting",
      ask: tool === "AskUserQuestion"
        ? { id: toolUseID, questions: input.questions }
        : { id: toolUseID, title: title || `Claude wants to use ${tool}`, detail: detail(input), always: updates.length > 0 },
    });
  }));
  session.asking = turn;
  return turn;
}

/** All that a prompt is about. Nothing is left out without saying so, since the person decides by it. */
function detail(input) {
  const text = Object.entries(input)
    .filter(([name]) => name !== "description")
    .map(([name, value]) => (name === "command" ? "" : `${name}: `) + (typeof value === "string" ? value : JSON.stringify(value)))
    .join("\n");
  return text.length > 4000 ? `${text.slice(0, 4000)}\n[${text.length - 4000} more characters are not shown]` : text;
}

/** A transcript entry as lines for the phone: what was said, and one line for each tool. */
function shown({ type, message, parent_tool_use_id }) {
  if (parent_tool_use_id || !message) return [];
  const blocks = typeof message.content === "string" ? [{ type: "text", text: message.content }] : message.content ?? [];
  return blocks.flatMap((block) => {
    if (block.type === "text" && block.text.trim()) {
      // Commands and reminders that Claude Code puts in the person's name.
      if (type === "user" && /^\s*<[a-z-]+>/.test(block.text)) return [];
      return [{ role: type, text: block.text }];
    }
    if (block.type === "tool_use") return [{ role: "note", text: toolLine(block) }];
    return [];
  });
}

function toolLine({ name, input = {} }) {
  const about = input.description || input.command || input.file_path || input.pattern || input.query || input.url || "";
  return `${name.replace(/^mcp__/, "").replaceAll("__", ": ")}${about ? `: ${String(about).split("\n")[0].slice(0, 120)}` : ""}`;
}
