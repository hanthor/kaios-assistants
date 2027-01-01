// Uses the app by keypad in Firefox 123, the engine of KaiOS 4, at the size of the phone's screen.
// npm run test:phone -- [folder for screenshots]. FIREFOX and GECKODRIVER name the programs, if they aren't on the path.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { Builder, By, Key, until } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";
import { dir, origin as web, server, startPairing } from "./setup.mjs";
import { packageApp } from "../package-app.mjs";

// As the installed app, on an address like the one KaiOS gives it; or with AS=page, as a web page.
let origin = web;
if (process.env.AS !== "page") {
  const app = join(dir, "phone-app");
  packageApp(web.replace("127.0.0.1", "localhost"), app);
  const types = { html: "text/html", js: "text/javascript", css: "text/css", png: "image/png" };
  const host = createServer((request, response) => {
    const name = request.url === "/" ? "index.html" : request.url.slice(1).split("?")[0];
    try {
      response.writeHead(200, { "content-type": types[name.split(".").pop()] ?? "application/json" }).end(readFileSync(join(app, name)));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => host.listen(0, "127.0.0.1", resolve));
  origin = `http://assistants.localhost:${host.address().port}`;
}
const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const options = new firefox.Options().addArguments("-headless").enableBidi()
  .setPreference("layout.css.devPixelsPerPx", "2") // sharper screenshots
  .setPreference("network.proxy.type", 0);
if (process.env.FIREFOX) options.setBinary(process.env.FIREFOX);
const service = new firefox.ServiceBuilder(process.env.GECKODRIVER);
const driver = await new Builder().forBrowser("firefox").setFirefoxOptions(options).setFirefoxService(service).build();

const run = (script, ...args) => driver.executeScript(script, ...args);
// The Flip 4's centre key sends a second key right after Enter.
const press = async (...keys) => { for (const key of keys) key === ENTER ? await ok() : await driver.actions().sendKeys(key).perform(); };
const ok = () => run(`for (const key of ["Enter", "MicrophoneToggle"])
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))`);
const type = (text) => driver.actions().sendKeys(text).perform();
const soft = (key) => run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: arguments[0], bubbles: true, cancelable: true }))", key);
const sees = (text) => driver.wait(() => run("return document.body.innerText.includes(arguments[0])", text), 20_000, `Never saw: ${text}`);
const holds = (script) => driver.wait(() => run(`return ${script}`), 20_000, `Never true: ${script}`);
const ready = () => holds("document.getElementById('ok').textContent === 'Send'");
const shot = async (name) => { if (out) writeFileSync(`${out}/${name}.png`, await driver.takeScreenshot(), "base64"); };
const { UP, DOWN, ENTER, BACK_SPACE } = Key;

try {
  const { browserVersion } = Object.fromEntries((await driver.getCapabilities()).map_);
  await driver.get(origin);
  // Firefox's own windows can't be this narrow, but its viewport can.
  await (await driver.getBidi()).send({ method: "browsingContext.setViewport",
    params: { context: await driver.getWindowHandle(), viewport: { width: 240, height: 294 } } });
  await holds("innerWidth === 240");
  const size = await run("return [innerWidth, innerHeight]");
  console.log(`Firefox ${browserVersion}, ${size.join(" by ")}`);

  await sees("Pair this phone");
  await type("11112222");
  const code = startPairing("alex", true);
  await press(ENTER);
  await sees("Wrong or expired code");
  await type(code);
  await press(ENTER);
  await sees("Sessions on your computer");
  await shot("1-home");

  await press(DOWN, DOWN, ENTER); // Gemini
  await sees("New chat");
  await press(ENTER);
  await sees("What do you want to ask?");
  await type("how do I reheat soup?");
  await press(ENTER);
  await sees("Warm it slowly");
  await ready();
  await shot("2-chat");
  await type("x");
  await press(BACK_SPACE); // erases
  assert.match(await driver.getCurrentUrl(), /#chat\//);
  await press(BACK_SPACE); // goes back
  await holds("location.hash === '#chats/gemini'");
  await sees("how do I reheat soup?");

  // A long reply scrolls with Up and Down while the box stays ready to type in.
  await driver.get(`${origin}/#new/gemini`);
  await sees("What do you want to ask?");
  await type("long");
  await press(ENTER);
  await sees("Line 40");
  await ready();
  const top = () => run("return document.querySelector('.log').scrollTop");
  const end = await top();
  await press(UP, UP);
  assert.ok(await top() < end);
  await press(DOWN, DOWN, DOWN);
  assert.equal(await top(), end);

  await driver.get(`${origin}/#code`);
  await sees("New session");
  await press(ENTER);
  await sees("garden-site");
  await press(ENTER);
  await sees("A new session in");
  await type("make the file");
  await press(ENTER);
  await sees("Yes, once");
  await shot("3-approve");
  assert.equal(await run("return document.activeElement.innerText"), "No");
  await driver.sleep(600); // a press as the question appears is ignored
  await press(DOWN, ENTER);
  await sees("Done. The tool said");
  assert.equal(await run("return document.body.innerText.includes('already answered')"), false);
  await ready();
  await soft("SoftLeft");
  await sees("Where are we?");
  await shot("4-quick");
  await press(DOWN, DOWN, DOWN, ENTER);
  await holds("document.querySelectorAll('.user').length === 2");
  await ready();
  await press(BACK_SPACE);
  await holds("location.hash === '#code'");
  await sees("garden-site");
  await shot("5-sessions");

  await driver.get(`${origin}/#new/code/${encodeURIComponent(process.env.CODE_FOLDERS)}`);
  await sees("A new session in");
  await type("ask me");
  await press(ENTER);
  await sees("Which colour");
  await driver.sleep(600);
  await shot("6-question");
  await press(DOWN, ENTER);
  await sees("Blue");
  await ready();

  await driver.get(`${origin}/#sites`);
  await sees("claude.ai/code");
  await shot("7-sites");
  assert.equal(await run("return document.documentElement.scrollWidth"), 240);

  // With the browser's pointer instead of keys, and with the server out of reach for a while.
  await driver.get(`${origin}/#new/gemini`);
  const box = await driver.wait(until.elementLocated(By.css("textarea")), 5000);
  await box.sendKeys("lunch?");
  await driver.findElement(By.id("ok")).click();
  await sees("You said \u201clunch?\u201d");
  await ready();
  const { port } = server.address();
  await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
  await sees("Can't reach your server");
  await driver.findElement(By.css("textarea")).sendKeys("offline");
  await driver.findElement(By.id("ok")).click();
  assert.equal(await run("return document.querySelector('textarea').value"), "offline");
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  await driver.wait(async () => {
    await driver.findElement(By.id("ok")).click();
    return run("return document.body.innerText.includes('You said \u201coffline\u201d')");
  }, 20_000);
  console.log("The whole app works.");
} catch (error) {
  await shot("failed");
  console.error(error);
  process.exitCode = 1;
} finally {
  await driver.quit();
  process.exit();
}
