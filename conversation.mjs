// A conversation as the phone sees it. The phone asks "what changed since version N?" and the answer waits until
// something did. That survives dropped mobile connections, and proxies that hold back event streams.

const SHOWN = 80; // messages sent to the phone; it has little memory

export class Conversation {
  version = 1;
  status = "idle"; // idle, running or waiting (for an answer on the phone)
  title = "";
  messages = []; // {id, role: user | assistant | note | error, text, version}
  ask = null; // the permission or question that is waiting
  resetAt = 0; // the version at which the messages were replaced as a whole
  #waiting = new Set();
  #ids = 0;

  changed(message) {
    this.version++;
    if (message) message.version = this.version;
    for (const wake of [...this.#waiting]) wake();
  }

  add(role, text) {
    const message = { id: ++this.#ids, role, text, version: 0 };
    this.messages.push(message);
    this.changed(message);
    return message;
  }

  replace(messages) {
    this.messages = messages.map(({ role, text }) => ({ id: ++this.#ids, role, text, version: this.version + 1 }));
    this.resetAt = this.version + 1;
    this.changed();
  }

  set(fields) {
    Object.assign(this, fields);
    this.changed();
  }

  since(version) {
    const fresh = version === 0 || version < this.resetAt || version > this.version;
    const messages = fresh ? this.messages.slice(-SHOWN) : this.messages.filter((message) => message.version > version);
    return {
      version: this.version, status: this.status, title: this.title, ask: this.ask, reset: fresh,
      messages: messages.map(({ id, role, text }) => ({ id, role, text })),
    };
  }

  /** Resolves when there is something newer than `version`, or after `ms`. */
  async wait(version, ms, signal) {
    if (this.version === version) {
      await new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer);
          this.#waiting.delete(done);
          resolve();
        };
        const timer = setTimeout(done, ms);
        this.#waiting.add(done);
        signal?.addEventListener("abort", done);
      });
    }
    // Gather a few words per answer while a reply streams in.
    if (this.status === "running") await new Promise((resolve) => setTimeout(resolve, 300));
  }
}
