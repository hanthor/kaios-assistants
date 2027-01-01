// Screens are addresses after the #, so that the phone's Back key works by itself and each assistant can be bookmarked.
// Every action is both a key and something to click: the KaiOS browser shows a pointer on web pages.

const $ = (id) => document.getElementById(id);
const main = $("screen");
let home = null; // what this phone may use
let leave = () => {}; // ends the current screen's work
let keys = {};
const drafts = new Map(); // what was typed but not sent, by address

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((child) => child != null));
  return node;
}

// The installed app is told its server's address when it is packaged, and keeps its own secret, since a cookie would
// not go from the app to the server. As a web page it has neither: the server is where the page came from.
const server = document.querySelector("meta[name=server]").content;

async function api(path, input, signal) {
  const secret = server && localStorage.getItem("secret");
  const headers = { ...(input !== undefined && { "content-type": "application/json", "x-flip": "1" }), ...(secret && { authorization: `Bearer ${secret}` }) };
  const response = await fetch(`${server}/api/${path}`, { signal, headers, ...(input !== undefined && { method: "POST", body: JSON.stringify(input) }) });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(answer.error || `Error ${response.status}`), { status: response.status });
  return answer;
}

function setKeys(next) {
  keys = next;
  for (const id of ["left", "ok", "right"]) $(id).textContent = next[id]?.[0] ?? "";
}

function row(title, detail, run, className = "row") {
  return el("button", { className, onclick: run }, el("b", {}, title), detail ? el("span", {}, detail) : null);
}

const rows = (root = main) => [...root.querySelectorAll(".row, input, textarea, .ask pre")];
const go = (hash) => { location.hash = hash; };
const clickFocused = () => document.activeElement?.matches(".row") && document.activeElement.click();

function ago(time) {
  const minutes = Math.round((Date.now() - time) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return new Date(time).toLocaleDateString();
}

function screen(title, theme, ...children) {
  document.body.dataset.theme = theme;
  $("title").textContent = document.title = title;
  main.replaceChildren(...children);
}

const problem = (error) => el("p", { className: "note error" },
  error instanceof TypeError ? "Can't reach your server. Check the connection." : error.message);

// Keys. One press of the TCL Flip 4's centre key sends Enter, and MicrophoneToggle about 8 ms later.
const OK = ["Enter", "MicrophoneToggle"];
let okKey = "";
let okAt = -Infinity;
let askedAt = -Infinity; // when a question last appeared

document.addEventListener("keydown", (event) => {
  const { key } = event;
  const at = document.activeElement;
  const field = at.matches("input, textarea") ? at : null;
  const menu = document.querySelector(".menu");
  if (key === "ArrowUp" || key === "ArrowDown") {
    const step = key === "ArrowUp" ? -1 : 1;
    if (!menu && at.matches(".write textarea")) {
      // Within what is typed first, then the conversation scrolls.
      if (step < 0 ? at.selectionStart > 0 : at.selectionEnd < at.value.length) return;
      main.querySelector(".log").scrollBy(0, step * 70);
    } else if (at.matches("pre") && (step < 0 ? at.scrollTop > 0 : at.scrollTop + at.clientHeight < at.scrollHeight - 1)) {
      at.scrollBy(0, step * 40);
    } else {
      const all = rows(menu ?? main.querySelector(".ask") ?? main);
      const next = all[Math.max(0, Math.min(all.length - 1, all.indexOf(at) + step))];
      next?.focus();
      next?.scrollIntoView({ block: "nearest" });
    }
  } else if (key === "SoftLeft" || key === "F1") {
    press("left");
  } else if (key === "SoftRight" || key === "F2") {
    press("right");
  } else if (OK.includes(key)) {
    const now = performance.now();
    const echo = key !== okKey && now - okAt < 150;
    if (!echo) [okKey, okAt] = [key, now];
    // A press that was meant for what was on the screen before must not answer a question that just appeared.
    if (event.repeat || echo || now - askedAt < 500) return event.preventDefault();
    if (menu || (at.matches(".row") && !field)) at.matches(".row") && at.click();
    else press("ok");
  } else if (key === "Escape" || key === "GoBack" || (key === "Backspace" && !field?.value)) {
    if (menu) closeMenu();
    else if (location.hash.length > 1) history.back();
    else return; // leaves the page to the browser
  } else {
    return;
  }
  event.preventDefault();
});

const press = (id) => keys[id]?.[1]();
for (const id of ["left", "ok", "right"]) $(id).onclick = () => press(id);
$("keys").onmousedown = (event) => event.preventDefault(); // keeps the focus in the message box

let beforeMenu = null;
function menu(items) {
  if (document.querySelector(".menu")) return closeMenu();
  beforeMenu = document.activeElement;
  const box = el("div", { className: "menu" }, ...items.map(([label, run]) => row(label, "", () => { closeMenu(); run(); })));
  document.body.append(box);
  box.firstChild.focus();
}
function closeMenu() {
  document.querySelector(".menu")?.remove();
  beforeMenu?.focus();
}

// Screens

function showPair() {
  const code = el("input", { id: "pair", type: "tel", autocomplete: "off", maxLength: 9 });
  const note = el("p", { className: "note" }, "Type the 8 digits that \u201cnpm run pair\u201d shows on your computer.");
  screen("Pair this phone", "", note, el("div", { className: "pad" }, code));
  code.focus();
  setKeys({
    ok: ["Pair", async () => {
      try {
        const { secret } = await api("pair", { code: code.value, app: Boolean(server) });
        if (secret) localStorage.setItem("secret", secret);
        route();
      } catch (error) {
        note.replaceWith(problem(error));
        code.value = "";
      }
    }],
  });
}

function showHome() {
  const ready = home.assistants.filter((assistant) => assistant.ready);
  const missing = home.assistants.filter((assistant) => !assistant.ready);
  screen("Assistants", "",
    home.code ? row("Claude Code", "Sessions on your computer", () => go("code")) : null,
    ...ready.map(({ id, name, model }) => row(name, model, () => go(`chats/${id}`))),
    row("Their websites", "Your own accounts and history", () => go("sites")),
    ...missing.map(({ name, keyName }) => row(name, "Needs a key", () => alertNote(`Add ${keyName} to .env on your computer, then restart the server.`))));
  rows()[0]?.focus();
  setKeys({ ok: ["Open", clickFocused] });
}

function alertNote(text) {
  main.querySelector(".note")?.remove();
  main.prepend(el("p", { className: "note" }, text));
  main.scrollTop = 0;
}

/** In the phone's browser, which an installed app has to ask for. */
function openSite(url) {
  if (!server) location.href = url;
  else if (window.WebActivity) new WebActivity("view", { type: "url", url }).start().catch((error) => alertNote(`The browser didn't open: ${error}`));
  else window.open(url);
}

function showSites() {
  const link = (name, url, detail) => {
    const node = row(name, detail, () => openSite(url));
    return node;
  };
  screen("Their websites", "",
    el("p", { className: "note" }, "These are made for bigger screens. Use the pointer, and sign in there."),
    link("Claude Code cloud sessions", "https://claude.ai/code", "claude.ai/code"),
    ...home.assistants.map(({ name, site }) => link(name, site, site.replace("https://", ""))));
  rows()[0].focus();
  setKeys({ ok: ["Open", clickFocused] });
}

async function showList(kind, assistant) {
  const isCode = kind === "code";
  const name = isCode ? "Claude Code" : home.assistants.find(({ id }) => id === assistant)?.name;
  const start = () => go(isCode ? "folders" : `new/${assistant}`);
  screen(name, isCode ? "code" : assistant, row(isCode ? "New session" : "New chat", "", start), el("p", { className: "note" }, "Loading\u2026"));
  rows()[0].focus();
  setKeys({ left: ["New", start], ok: ["Open", clickFocused] });
  const gone = ending();
  try {
    const { items } = await api(isCode ? "code" : `chats?assistant=${assistant}`);
    if (gone.aborted) return;
    main.querySelector(".note").remove();
    main.append(...items.map(({ id, title, updated, folder, status }) => row(title || "Untitled",
      [status === "waiting" ? "Needs your answer" : status === "running" ? "Working" : "", folder, ago(updated)].filter(Boolean).join(" \u00b7 "),
      () => go(`${isCode ? "code" : "chat"}/${id}`))));
  } catch (error) {
    if (!gone.aborted) failed(error);
  }
}

async function showFolders() {
  screen("Where?", "code", el("p", { className: "note" }, "Loading\u2026"));
  setKeys({ ok: ["Choose", clickFocused] });
  const gone = ending();
  try {
    const { items } = await api("code/folders");
    if (gone.aborted) return;
    main.replaceChildren(...items.map((folder) => row(folder.split(/[\\/]/).pop(), folder, () => location.replace(`#new/code/${encodeURIComponent(folder)}`))));
    if (!items.length) main.append(el("p", { className: "note" }, "Add a folder to CODE_FOLDERS in .env on your computer, then restart the server."));
    rows()[0]?.focus();
  } catch (error) {
    if (!gone.aborted) failed(error);
  }
}

function failed(error) {
  if (error.status === 401) return showPair();
  main.querySelector(".note")?.remove();
  main.append(problem(error));
}

/** A box to type in. Its text is kept when the person leaves, and when sending fails. */
function writer() {
  const address = location.hash;
  const box = el("textarea", { rows: 2, value: drafts.get(address) ?? "", oninput: () => drafts.set(address, box.value) });
  return { box, clear() { box.value = ""; drafts.delete(address); } };
}

function showNew(kind, folder) {
  const isCode = kind === "code";
  const { box, clear } = writer();
  const log = el("div", { className: "log" }, el("p", { className: "note" }, isCode ? `A new session in ${folder}` : "What do you want to ask?"));
  screen(isCode ? "New session" : "New chat", kind, log, el("div", { className: "write" }, box));
  box.focus();
  let busy = false;
  setKeys({
    ok: ["Send", async () => {
      if (!box.value.trim() || busy) return;
      busy = true;
      try {
        const { id } = await api(isCode ? "code" : "chats", { text: box.value, folder, assistant: kind });
        clear();
        location.replace(`#${isCode ? "code" : "chat"}/${id}`); // Back goes to the list, not to this empty page
      } catch (error) {
        log.append(problem(error));
      }
      busy = false;
    }],
  });
}

const QUICK = ["Continue", "Yes, go ahead", "No, don\u2019t do that", "Where are we? Two sentences.", "Commit and push this"];

async function showConversation(kind, id) {
  const isCode = kind === "code";
  const path = `${isCode ? "code" : "chats"}/${encodeURIComponent(id)}`;
  const { box, clear } = writer();
  const log = el("div", { className: "log" }, el("p", { className: "note" }, "Loading\u2026"));
  const foot = el("div", { className: "write" }, box);
  screen("\u2026", isCode ? "code" : "", log, foot);
  box.focus();
  const gone = ending();
  const shown = new Map(); // message id to its element
  let state = { version: 0, status: "idle" };
  let askShown = null;
  let note = null;

  const say = (error) => {
    note?.remove();
    log.append(note = problem(error));
    log.scrollTop = log.scrollHeight;
  };
  const act = async (action, input = {}) => {
    try {
      await api(`${path}/${action}`, input);
      note?.remove();
      return true;
    } catch (error) {
      say(error);
      return false;
    }
  };
  let sending = false;
  const send = async (text) => {
    if (!text.trim() || sending) return false;
    sending = true;
    const sent = await act("send", { text });
    sending = false;
    return sent;
  };
  const options = () => menu([
    ...(isCode ? [] : [["Delete this chat", async () => { if (await act("delete")) history.back(); }]]),
    ["Go to the end", () => { log.scrollTop = log.scrollHeight; }],
    ["All assistants", () => go("")],
  ]);
  const labels = () => {
    const busy = state.status !== "idle";
    setKeys({
      left: busy ? ["Stop", () => act("stop")] : isCode ? ["Quick", () => menu(QUICK.map((text) => [text, () => send(text)]))] : undefined,
      ok: busy ? [state.status === "waiting" ? "Choose" : "Working\u2026", clickFocused] : ["Send", async () => { if (await send(box.value)) clear(); }],
      right: ["Options", options],
    });
  };

  const draw = (answer) => {
    const atEnd = log.scrollTop + log.clientHeight > log.scrollHeight - 30;
    if (answer.reset) {
      log.replaceChildren();
      shown.clear();
    }
    for (const message of answer.messages) {
      const fresh = drawMessage(message);
      if (shown.has(message.id)) shown.get(message.id).replaceWith(fresh);
      else log.append(fresh);
      shown.set(message.id, fresh);
    }
    $("title").textContent = document.title = answer.title || "Untitled";
    if (answer.assistant) document.body.dataset.theme = answer.assistant;
    state = answer;
    if ((answer.ask?.id ?? null) !== askShown) {
      askShown = answer.ask?.id ?? null;
      main.querySelector(".ask")?.remove();
      foot.hidden = Boolean(answer.ask);
      if (answer.ask) {
        const panel = el("div", { className: "ask" });
        main.append(panel);
        let answering = false; // once, however often OK is pressed while the answer is on its way
        drawAsk(panel, answer.ask, async (input) => {
          if (answering) return;
          answering = true;
          if (!await act("answer", { ask: answer.ask.id, ...input })) answering = false;
        });
      } else {
        box.focus();
      }
    }
    if (answer.reset || atEnd || answer.messages.some(({ role }) => role === "user")) log.scrollTop = log.scrollHeight;
    labels();
  };

  labels();
  let wait = 1000;
  while (!gone.aborted) {
    try {
      const answer = await api(`${path}?since=${state.version}`, undefined, gone);
      if (gone.aborted) return;
      if (wait > 1000) note?.remove();
      wait = 1000;
      draw(answer);
    } catch (error) {
      if (gone.aborted) return;
      if (error.status === 401) return showPair();
      if (error.status === 404) return say(error);
      // The connection comes and goes on a phone. Say so, and keep trying.
      say(error);
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait = Math.min(wait * 2, 15_000);
    }
  }
}

/** A permission or a question from Claude Code. */
function drawAsk(panel, ask, answer) {
  askedAt = performance.now();
  if (!ask.questions) {
    const text = el("pre", { tabIndex: 0 }, ask.detail);
    panel.append(el("p", {}, ask.title), text,
      row("No", "", () => answer({ choice: "deny" })),
      row("Yes, once", "", () => answer({ choice: "allow" })),
      ask.always ? row("Yes, and stop asking this turn", "", () => answer({ choice: "always" })) : "");
    // It opens on No, one step from Yes, unless there is more to read than fits.
    (text.scrollHeight > text.clientHeight + 1 ? text : panel.querySelector(".row")).focus();
    return;
  }
  const answers = {};
  const next = (at) => {
    const question = ask.questions[at];
    if (!question) return void answer({ answers });
    const chosen = new Set();
    const other = el("input", { placeholder: "Or type an answer" });
    const done = () => {
      const typed = other.value.trim();
      const all = [...chosen, ...(typed ? [typed] : [])];
      if (!all.length) return;
      answers[question.question] = all.join(", ");
      next(at + 1);
    };
    panel.replaceChildren(el("p", {}, question.question),
      ...question.options.map(({ label, description }) => {
        const option = row(label, description, () => {
          if (!question.multiSelect) {
            chosen.add(label);
            return done();
          }
          chosen.has(label) ? chosen.delete(label) : chosen.add(label);
          option.firstChild.textContent = (chosen.has(label) ? "\u2713 " : "") + label;
        }, "row wrap");
        return option;
      }),
      el("div", { className: "pad" }, other),
      row(question.multiSelect ? "Done" : "Send what I typed", "", done));
    panel.querySelector(".row").focus();
  };
  next(0);
}

/** Text as it is written by the models: code blocks, bold, headings and links, and nothing as HTML. */
function drawMessage({ role, text }) {
  if (role === "note") return el("p", { className: "tool" }, text);
  if (role !== "assistant") return el("p", { className: role }, text);
  const box = el("div", { className: "assistant" });
  text.split(/^```.*$/m).forEach((part, index) => {
    part = part.replace(/^\n+|\s+$/g, "");
    if (!part) return;
    if (index % 2) return box.append(el("pre", {}, part));
    const p = el("p");
    const tidy = part.replace(/^#{1,6} +(.*)$/gm, "**$1**").replace(/^(\s*)[*-] +/gm, "$1\u2022 ").replace(/\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g, "$1 ($2)");
    for (const piece of tidy.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/)) {
      if (/^\*\*.+\*\*$/.test(piece)) p.append(el("b", {}, piece.slice(2, -2)));
      else if (/^`.+`$/.test(piece)) p.append(el("code", {}, piece.slice(1, -1)));
      else p.append(piece);
    }
    box.append(p);
  });
  return box;
}

function ending() {
  const abort = new AbortController();
  leave = () => abort.abort();
  return abort.signal;
}

async function route() {
  leave();
  leave = () => {};
  document.querySelector(".menu")?.remove();
  setKeys({});
  const address = location.hash;
  try {
    home ??= await api("home");
  } catch (error) {
    if (error.status === 401) return showPair();
    screen("Assistants", "", problem(error));
    return setKeys({ ok: ["Try again", route] });
  }
  if (address !== location.hash) return;
  const [kind, ...rest] = address.slice(1).split("/");
  const last = decodeURIComponent(rest.at(-1) ?? "");
  if (kind === "code") return last ? showConversation("code", last) : showList("code");
  if (kind === "chats") return showList("chats", last);
  if (kind === "chat") return showConversation("chat", last);
  if (kind === "folders") return showFolders();
  if (kind === "new") return showNew(rest[0], rest[0] === "code" ? last : undefined);
  if (kind === "sites") return showSites();
  showHome();
}

addEventListener("hashchange", route);
route();
