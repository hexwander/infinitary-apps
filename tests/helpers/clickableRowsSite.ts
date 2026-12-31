import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { CrewmateBrowser } from "../../src/core/browser/taskBrowsers";

/**
 * Rows only a page's own script makes clickable, as outside issue #2065
 * showed them: a plain one, and two whose middle holds a button and another
 * site's frame. The page writes down each real click and what it reached.
 */
const rowsPage = (port: number) => `<!doctype html><title>Rows</title>
<style>body{font:20px sans-serif;margin:12px}.row{cursor:pointer;width:480px;margin:0 0 10px;padding:12px;text-align:center}</style>
<div class="row" id="plain">Plain row</div>
<div class="row" id="holding">Row around <button id="inner">Inner button</button> it</div>
<div class="row" id="framed">Row with<br><iframe title="Another site" width="300" height="60" src="http://localhost:${port}/framed"></iframe></div>
<p id="heard">Heard:</p>
<script>const hear=name=>{heard.textContent+=' '+name};
onclick=event=>{if(event.isTrusted)hear(event.target.id)};onmessage=event=>hear(event.data)</script>`;

/** The frame tells the page around it when a click reaches it. */
const FRAMED = `<!doctype html><title>Framed</title><p>Frame words</p><script>onclick=()=>parent.postMessage('frame','*')</script>`;

/** Answers the rows page at `/rows`, and its frame. False for any other address. */
export function answerRows(request: IncomingMessage, response: ServerResponse): boolean {
  const page =
    request.url === "/rows"
      ? rowsPage((request.socket.address() as AddressInfo).port)
      : request.url === "/framed"
        ? FRAMED
        : undefined;
  if (!page) return false;
  response.writeHead(200, { "content-type": "text/html" }).end(page);
  return true;
}

/** The rows page on a site of its own, for a test that serves no other. */
export async function serveRows(): Promise<{ url: string; close(): Promise<unknown> }> {
  const server = createServer((request, response) => {
    if (!answerRows(request, response)) response.writeHead(404).end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/rows`,
    close: () => new Promise((done) => server.close(done)),
  };
}

type Call = (
  method: Extract<keyof CrewmateBrowser, "navigate" | "act" | "inspect">,
  input: unknown,
) => Promise<{ text: string }>;

/** What `clickEachRow` reads when each click reached the row it named, and the button only its own. */
export const EACH_ROW_HEARD = "Heard: plain holding framed inner";

/**
 * Clicks each row by the ref the task browser gave it, then the button, and
 * reads what the page heard. The task browser lets a page reach only a server
 * here that it opened, by that name, so it opens the frame's page first: a
 * frame left blocked could never tell of a click.
 */
export async function clickEachRow(call: Call, url: string): Promise<string | undefined> {
  await call("navigate", { url: `http://localhost:${new URL(url).port}/framed` });
  const { text } = await call("navigate", { url });
  if (!text.includes("Frame words")) throw new Error(`The frame did not load: ${text}`);
  for (const name of ["Plain row", "Row around it", "Row with", "Inner button"]) {
    const line = text.split("\n").find((each) => each.includes(`"${name}"`));
    const ref = line && /\[(g\d+:e\d+)\]/.exec(line)?.[1];
    if (!ref) throw new Error(`No ref for ${name}: ${text}`);
    await call("act", { action: "click", ref });
  }
  const after = await call("inspect", {});
  return /Heard:[a-z ]*/.exec(after.text)?.[0];
}
