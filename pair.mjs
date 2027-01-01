// npm run pair -- <name>               a phone that may do everything, Claude Code included
// npm run pair -- <name> --chats-only  a phone that only gets the chats
// npm run pair -- --list               the phones that are paired
// npm run pair -- --remove <name>      locks out every phone of that name
import { read, startPairing, write } from "./auth.mjs";

const args = process.argv.slice(2);
const name = args.find((arg) => !arg.startsWith("--"));
const phones = read().phones;

if (args.includes("--list")) {
  for (const { person, code, paired } of phones) console.log(`${person}\t${code ? "everything" : "chats only"}\t${paired}`);
  if (!phones.length) console.log("No phone is paired.");
} else if (!name || !/^[a-z0-9_-]{1,30}$/.test(name)) {
  console.error("Give a name in small letters, for example: npm run pair -- alex");
  process.exitCode = 1;
} else if (args.includes("--remove")) {
  const left = phones.filter(({ person }) => person !== name);
  write({ ...read(), phones: left });
  console.log(`Removed ${phones.length - left.length} phone(s) of ${name}.`);
} else {
  const digits = startPairing(name, !args.includes("--chats-only"));
  console.log(`Type this on the phone within 10 minutes: ${digits.slice(0, 4)} ${digits.slice(4)}`);
}
