import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { fakes, origin, project, seen, server, startPairing } from "./setup.mjs";

after(() => { server.close(); server.closeAllConnections(); fakes.close(); fakes.closeAllConnections(); });

async function call(path, { cookie, input, headers } = {}) {
  const response = await fetch(`${origin}/api/${path}`, {
    method: input ? "POST" : "GET", body: input && JSON.stringify(input),
    headers: { ...(input && { "x-flip": "1" }), ...(cookie && { cookie }), ...headers },
  });
  return { status: response.status, cookie: response.headers.get("set-cookie")?.split(";")[0], ...(await response.json()) };
}
const pair = async (name, code) => (await call("pair", { input: { code: startPairing(name, code) } })).cookie;

async function until(path, cookie, done) {
  let version = 0;
  const messages = new Map();
  for (;;) {
    const answer = await call(`${path}?since=${version}`, { cookie });
    assert.equal(answer.status === 404, false);
    if (answer.reset) messages.clear();
    for (const message of answer.messages) messages.set(message.id, message);
    version = answer.version;
    if (done(answer)) return { ...answer, messages: [...messages.values()] };
  }
}
const idle = ({ status }) => status === "idle";

test("a phone gets in with a code, once, and five wrong tries end it", async () => {
  assert.equal((await call("home")).status, 401);
  const code = startPairing("alex", true);
  const wrong = code === "00000000" ? "1" : "00000000";
  assert.equal((await call("pair", { input: { code } })).status, 200);
  assert.equal((await call("pair", { input: { code } })).status, 403);
  const second = startPairing("alex", true);
  for (let n = 0; n < 5; n++) assert.equal((await call("pair", { input: { code: wrong } })).status, 403);
  assert.equal((await call("pair", { input: { code: second } })).status, 403);
  assert.equal((await call("home", { cookie: "phone=nonsense" })).status, 401);
});

test("another website can't act in the phone's name", async () => {
  const cookie = await pair("alex", true);
  const response = await fetch(`${origin}/api/chats`, { method: "POST", headers: { cookie }, body: '{"assistant":"gemini","text":"hi"}' });
  assert.equal(response.status, 403);
});

test("only the installed app is handed its secret, and it works without a cookie", async () => {
  const app = { origin: "http://assistants.localhost" };
  const page = await call("pair", { input: { code: startPairing("alex", true), app: true }, headers: { origin: "https://elsewhere.example" } });
  assert.equal(page.secret, undefined);
  const { secret } = await call("pair", { input: { code: startPairing("alex", true), app: true }, headers: app });
  assert.equal((await call("home", { headers: { authorization: `Bearer ${secret}` } })).status, 200);
  const ask = (from) => fetch(`${origin}/api/home`, { method: "OPTIONS", headers: { origin: from } });
  assert.equal((await ask(app.origin)).headers.get("access-control-allow-origin"), app.origin);
  assert.equal((await ask("http://assistants.localhost.example")).headers.get("access-control-allow-origin"), null);
});

test("each assistant answers, with its own key, and remembers the chat", async () => {
  const cookie = await pair("alex", true);
  for (const assistant of ["claude", "gemini", "chatgpt", "muse"]) {
    const { id } = await call("chats", { cookie, input: { assistant, text: "soup" } });
    const first = await until(`chats/${id}`, cookie, idle);
    assert.deepEqual(first.messages.map(({ role }) => role), ["user", "assistant"], assistant);
    await call(`chats/${id}/send`, { cookie, input: { text: "and bread" } });
    const { messages } = await until(`chats/${id}`, cookie, idle);
    assert.equal(messages.length, 4, assistant);
    const { key, input } = seen.at(-1);
    assert.match(key, new RegExp(`test-${assistant === "chatgpt" ? "openai" : assistant}`));
    assert.deepEqual(input.messages.filter(({ role }) => role !== "system").map(({ role }) => role), ["user", "assistant", "user"]);
  }
});

test("an API error is shown, and a slow reply can be stopped", async () => {
  const cookie = await pair("alex", true);
  const grok = await call("chats", { cookie, input: { assistant: "grok", text: "hi" } });
  const failed = await until(`chats/${grok.id}`, cookie, idle);
  assert.match(failed.messages.at(-1).text, /429.*Quota used up/);
  const slow = await call("chats", { cookie, input: { assistant: "gemini", text: "slow" } });
  await until(`chats/${slow.id}`, cookie, ({ messages }) => messages.some(({ role }) => role === "assistant"));
  await call(`chats/${slow.id}/stop`, { cookie, input: {} });
  assert.equal((await until(`chats/${slow.id}`, cookie, idle)).messages.at(-1).text, "Stopped.");
});

test("people see only their own chats, and a chats-only phone gets no Claude Code", async () => {
  const alex = await pair("alex", true);
  const other = await pair("sam", false);
  const { id } = await call("chats", { cookie: alex, input: { assistant: "gemini", text: "private" } });
  await until(`chats/${id}`, alex, idle);
  assert.equal((await call(`chats/${id}`, { cookie: other })).status, 404);
  assert.deepEqual((await call("chats?assistant=gemini", { cookie: other })).items, []);
  for (const path of ["code", "code/folders"]) assert.equal((await call(path, { cookie: other })).status, 404);
  assert.equal((await call("code", { cookie: other, input: { folder: project, text: "hi" } })).status, 404);
});

test("Claude Code: start, approve, refuse, answer a question, and find the session again", { timeout: 180_000 }, async () => {
  const cookie = await pair("alex", true);
  assert.equal((await call("code", { cookie, input: { folder: "/etc", text: "hi" } })).status, 400);
  const { id } = await call("code", { cookie, input: { folder: project, text: "make the file" } });
  const waiting = ({ ask }) => ask;

  const { ask } = await until(`code/${id}`, cookie, waiting);
  assert.match(ask.detail, /touch made-from-the-phone\.txt/);
  assert.equal(existsSync(join(project, "made-from-the-phone.txt")), false);
  assert.equal((await call(`code/${id}/answer`, { cookie, input: { ask: "another", choice: "allow" } })).status, 409);
  assert.equal((await call(`code/${id}/answer`, { cookie, input: { ask: ask.id, choice: "allow" } })).status, 200);
  const done = await until(`code/${id}`, cookie, idle);
  assert.equal(existsSync(join(project, "made-from-the-phone.txt")), true);
  assert.deepEqual(done.messages.map(({ role }) => role), ["user", "note", "assistant"]);

  const { items } = await call("code", { cookie });
  assert.equal(items.find((item) => item.id === id).folder, "garden-site");
  await call(`code/${id}/send`, { cookie, input: { text: "thanks" } });
  const again = await until(`code/${id}`, cookie, idle);
  assert.equal(again.messages.filter(({ role }) => role === "user").length, 2);

  const asked = await call("code", { cookie, input: { folder: project, text: "ask me" } });
  const question = (await until(`code/${asked.id}`, cookie, waiting)).ask;
  assert.equal(question.questions[0].options.length, 2);
  await call(`code/${asked.id}/answer`, { cookie, input: { ask: question.id, answers: { "Which colour should the button be?": "Green" } } });
  assert.match((await until(`code/${asked.id}`, cookie, idle)).messages.at(-1).text, /Green/);

  const refused = await call("code", { cookie, input: { folder: project, text: "make the file" } });
  const second = (await until(`code/${refused.id}`, cookie, waiting)).ask;
  await call(`code/${refused.id}/answer`, { cookie, input: { ask: second.id, choice: "deny" } });
  assert.match((await until(`code/${refused.id}`, cookie, idle)).messages.at(-1).text, /said no/);
});
