// Stand-ins for the assistants' APIs, so that the tests need no keys and cost nothing. Claude Code itself is real.
import { createServer } from "node:http";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const seen = [];

export const fakes = createServer(async (request, response) => {
  let text = "";
  for await (const part of request) text += part;
  if (request.method !== "POST") return response.writeHead(200).end("{}");
  const input = JSON.parse(text || "{}");
  seen.push({ url: request.url, key: request.headers.authorization ?? request.headers["x-api-key"], input });
  if (request.url.includes("/chat/completions")) {
    if (input.model === "broken") return response.writeHead(429).end(JSON.stringify({ error: { message: "Quota used up" } }));
    response.writeHead(200, { "content-type": "text/event-stream" });
    const last = input.messages.at(-1).content;
    const reply = last === "long" ? Array.from({ length: 40 }, (_, n) => `Line ${n + 1} `).join("\n\n")
      : `**Sure.** You said \u201c${last}\u201d.\n\n- Thaw the soup\n- Warm it slowly`;
    for (const word of reply.split(/(?<= )/)) {
      response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: word } }] })}\n\n`);
      await wait(last.includes("slow") ? 150 : 5);
    }
    response.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
    return response.end();
  }
  if (!request.url.includes("/v1/messages") || request.url.includes("count_tokens")) {
    return response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ input_tokens: 10 }));
  }
  const blocks = input.messages.flatMap(({ content }) => (typeof content === "string" ? [{ type: "text", text: content }] : content));
  const results = blocks.filter(({ type }) => type === "tool_result");
  const said = blocks.filter(({ type }) => type === "text").map(({ text }) => text).join("\n");
  const has = (name) => input.tools?.some((tool) => tool.name === name);
  let block = { type: "text", text: results.length ? `Done. The tool said: ${JSON.stringify(results.at(-1).content).slice(0, 300)}` : "Hello from Claude." };
  if (!results.length && said.includes("make the file") && has("Bash")) {
    block = { type: "tool_use", id: `toolu_${Date.now()}`, name: "Bash", input: { command: "touch made-from-the-phone.txt", description: "Create a file" } };
  } else if (!results.length && said.includes("ask me") && has("AskUserQuestion")) {
    block = { type: "tool_use", id: `toolu_${Date.now()}`, name: "AskUserQuestion", input: { questions: [{
      question: "Which colour should the button be?", header: "Colour", multiSelect: false,
      options: [{ label: "Green", description: "Like the logo" }, { label: "Blue", description: "Like the links" }] }] } };
  }
  const message = { id: `msg_${Date.now()}`, type: "message", role: "assistant", model: input.model, usage: { input_tokens: 10, output_tokens: 10 } };
  const stop_reason = block.type === "tool_use" ? "tool_use" : "end_turn";
  if (!input.stream) {
    return response.writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify({ ...message, content: [block], stop_reason, stop_sequence: null }));
  }
  response.writeHead(200, { "content-type": "text/event-stream" });
  const send = (type, data) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  send("message_start", { message: { ...message, content: [], stop_reason: null, stop_sequence: null } });
  send("content_block_start", { index: 0, content_block: block.type === "text" ? { type: "text", text: "" } : { ...block, input: {} } });
  send("content_block_delta", { index: 0, delta: block.type === "text"
    ? { type: "text_delta", text: block.text } : { type: "input_json_delta", partial_json: JSON.stringify(block.input) } });
  send("content_block_stop", { index: 0 });
  send("message_delta", { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 10 } });
  send("message_stop", {});
  response.end();
});
