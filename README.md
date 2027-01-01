# Assistants for a KaiOS flip phone

One web app with Claude Code, Claude, Gemini, ChatGPT, Grok and Muse, made for a 240 by 320 screen and a keypad. A small server on your computer serves it, keeps the API keys, and runs Claude Code.

![The app's screens, with made-up chats](docs/screens.png)

It is tested in Firefox 123, the engine of KaiOS 4, at the phone's size, with real Claude Code and pretend model replies. **It has not been tried on a KaiOS phone or with real API keys yet.** If you try it, please open an issue and say which phone you used.

This is not made or endorsed by Anthropic, Google, OpenAI, xAI or Meta. You use your own accounts and keys.

## Set it up

You need Node 20.6 or newer, on a computer that stays on. For Claude Code sessions, use the computer where you run Claude Code and are signed in.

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

Then make a code, open the address in the phone's browser, and type the code there:

```sh
npm run pair -- alex                 # everything
npm run pair -- sam --chats-only     # the chats, without Claude Code
npm run pair -- --list
npm run pair -- --remove alex        # if a phone is lost
```

A phone paired for everything can run commands on this computer through Claude Code. Keep a lock code on it.

To give each assistant its own bookmark, bookmark its page: `/#code`, `/#chats/claude`, `/#chats/gemini`, `/#chats/chatgpt`, `/#chats/grok`, `/#chats/muse`.

## Keys

| Key | Does |
| --- | --- |
| Up, Down | Move through a list, or scroll a conversation |
| Centre | Open, send or choose |
| Soft keys | What the bottom line says. With the browser's pointer, click the words |
| Back, or Clear in an empty box | One step back |

## What it can't do

- **Cloud sessions.** Anthropic documents no way for another app to read them. The app links to claude.ai/code, and it is unknown how well that page works on the phone. Sessions on your computer work fully.
- **History from the official apps.** The chats use each company's API and start empty. They are billed by the API, not by a Claude, ChatGPT or other plan.
- **Notifications, pictures, voice and web search.**
- **The same session in two places at once.** Finish in the terminal before you continue it on the phone.

## Test it

```sh
npm test                               # the server, with real Claude Code and pretend APIs
npm run test:phone -- <folder>         # the app by keypad in Firefox 123; saves screenshots
```

The second needs Firefox 123 and geckodriver. Both are on conda-forge, and `FIREFOX` and `GECKODRIVER` can name them:

```sh
micromamba create -n kaios4 -c conda-forge firefox=123.0 geckodriver=0.34.0
```

## License

[MIT](LICENSE)
