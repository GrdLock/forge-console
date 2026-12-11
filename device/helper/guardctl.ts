/**
 * guardctl: sends one request to a Forge socket and prints the answer. A test tool for the OS
 * image's virtual machine tests, which run it as each Linux user to prove what that user can and
 * can't get. Dev images only; a release image doesn't carry it. It has no powers of its own: the
 * socket's owner and the helper behind it decide everything.
 *
 *   guardctl <socket> '<json request>'
 */
import { connectChannel } from "../src/socket-channel.ts";

const [path, json] = process.argv.slice(2);
if (!path || json === undefined) {
  console.error("usage: guardctl <socket> '<json request>'");
  process.exit(2);
}
let request: unknown;
try {
  request = JSON.parse(json);
} catch {
  console.error("guardctl: the request is not JSON");
  process.exit(2);
}
const channel = connectChannel(path);
try {
  console.log(JSON.stringify((await channel.send(request)) ?? null));
  channel.close();
} catch {
  // Could not connect (not this user's socket) or the connection was dropped.
  console.log(JSON.stringify({ ok: false, code: "no-connection" }));
  channel.close();
  process.exit(1);
}
