# Assistants for a KaiOS flip phone

One app with Claude Code, Claude, Gemini, ChatGPT, Grok and Muse, made for a 240 by 320 screen and a keypad. A small server on your computer keeps the API keys and runs Claude Code. The phone uses it as an installed app, or as a web page.

![The app's screens, with made-up chats](docs/screens.png)

It is tested in Firefox 123, the engine of KaiOS 4, at the phone's size, with real Claude Code and pretend model replies. The installed app and a real Claude Code session also worked on a rooted TCL Flip 4 (KaiOS 4). **The other assistants have not been tried with real API keys yet.** If you try it, please open an issue and say which phone you used.

This is not made or endorsed by Anthropic, Google, OpenAI, xAI or Meta. You use your own accounts and keys.

## Set it up

You need Node 20.11 or newer, on a computer that stays on. For Claude Code sessions, use the computer where you run Claude Code and are signed in.

```sh
git clone https://github.com/hanthor/kaios-assistants
cd kaios-assistants
npm install
cp .env.example .env      # add the keys you want, and CODE_FOLDERS
npm start
```

The server only accepts connections from its own computer. To try it from the phone, run a temporary tunnel in a second terminal:

```sh
cloudflared tunnel --url http://localhost:8787
```

It prints an address that ends in `trycloudflare.com` and changes each time. For everyday use, [make a named tunnel](https://developers.cloudflare.com/tunnel/get-started/) with an address of your own.

### Put it on the phone

**As an installed app (needs a rooted phone).** This is the better way, because the soft keys and arrows reach the app. Use your server's address, then install with [appscmd](https://github.com/kaiostech/appscmd):

```sh
npm run package -- https://flip.example.com
adb root
appscmd install phone-app
```

The address is built in, so package and install again if it changes. To try it over USB with no tunnel, package it with `http://localhost:8787` and run `adb reverse tcp:8787 tcp:8787`.

**As a web page (any phone).** Open the server's address in the phone's browser. On a TCL Flip 4 the browser keeps the arrows and soft keys for its pointer, so move the pointer to the words on the bottom line and press the centre key.

### Pair it

Make a code and type it on the phone:

```sh
npm run pair -- alex                 # everything
npm run pair -- sam --chats-only     # the chats, without Claude Code
npm run pair -- --list
npm run pair -- --remove alex        # if a phone is lost
```

A phone paired for everything can run commands on this computer through Claude Code. Keep a lock code on it.

On the web page, each assistant can have its own bookmark: `/#code`, `/#chats/claude`, `/#chats/gemini`, `/#chats/chatgpt`, `/#chats/grok`, `/#chats/muse`.

## Keys

| Key | Does |
| --- | --- |
| Up, Down | Move through a list, or scroll a conversation |
| Centre | Open, send or choose |
| Soft keys | What the bottom line says |
| Back, or Clear in an empty box | One step back |

## What it can't do

- **Cloud sessions.** Anthropic documents no way for another app to read them. The app links to claude.ai/code, and it is unknown how well that page works on the phone. Sessions on your computer work fully.
- **History from the official apps.** The chats use each company's API and start empty. They are billed by the API, not by a Claude, ChatGPT or other plan.
- **Notifications, pictures, voice and web search.**
- **The same session in two places at once.** Finish in the terminal before you continue it on the phone.

## Test it

```sh
npm test                               # the server, with real Claude Code and pretend APIs
npm run test:phone -- <folder>         # the installed app by keypad in Firefox 123; saves screenshots
AS=page npm run test:phone             # the same as a web page
```

The second needs Firefox 123 and geckodriver. Both are on conda-forge, and `FIREFOX` and `GECKODRIVER` can name them:

```sh
micromamba create -n kaios4 -c conda-forge firefox=123.0 geckodriver=0.34.0
```

## License

[MIT](LICENSE)
