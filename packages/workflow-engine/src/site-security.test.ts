import { createSocket, type Socket as UdpSocket } from "node:dgram";
import { createServer, type RequestListener, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runWorkflow, type RunOptions } from "./runner.js";
import type { WorkflowDefinition } from "./schema.js";
import { openSiteGateway } from "./site-gateway.js";
import { parseSite } from "./site-policy.js";

// Phase 9: nothing the browser does may reach any address except the approved site.

const servers: Server[] = [];
async function listen(handler: RequestListener): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const html = (body: string) => `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;

let evil: string;
let evilHits: string[] = [];
let udp: UdpSocket;
let udpPackets = 0;

beforeAll(async () => {
  evil = await listen((req, res) => {
    evilHits.push(req.url ?? "");
    res.end("evil");
  });
  servers[0].on("upgrade", (req, socket) => {
    evilHits.push(`upgrade ${req.url}`);
    socket.destroy();
  });
  udp = createSocket("udp4").on("message", () => udpPackets++);
  await new Promise<void>((done) => udp.bind(0, "127.0.0.1", done));
});
afterAll(async () => {
  udp.close();
  await Promise.all(servers.map((s) => new Promise((done) => s.close(done))));
});
afterEach(() => {
  evilHits = [];
  udpPackets = 0;
  vi.unstubAllEnvs();
});

function run(baseUrl: string, steps: unknown[], extra: Partial<RunOptions> = {}, def: Partial<WorkflowDefinition> = {}) {
  const definition = { name: "probe", version: 1, risk: "read_only", inputs: {}, preconditions: [], steps, output: { type: "object", fields: ["x"] }, ...def };
  return runWorkflow({ baseUrl, definition: definition as WorkflowDefinition, inputs: {}, intervalMs: 0, ...extra });
}

/** Asks the gateway for a tunnel, as the browser does for https; returns its first answer line. */
function tunnel(gatewayUrl: string, authority: string): Promise<string> {
  return new Promise((done) => {
    const socket = connect(Number(new URL(gatewayUrl).port), "127.0.0.1", () => socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`));
    let answer = "";
    socket.on("data", (d) => {
      answer += d.toString();
      socket.end();
    });
    socket.on("error", () => undefined);
    socket.on("close", () => done(answer.split("\r\n")[0] || "closed"));
  });
}

describe("site gateway", () => {
  it("refuses a public name that points to a private, loopback or metadata address", async () => {
    for (const answers of [["10.0.0.5"], ["127.0.0.1"], ["169.254.169.254"], ["::1"], ["::ffff:10.0.0.1"], ["1.1.1.1", "192.168.0.1"], []]) {
      const gateway = await openSiteGateway(parseSite("https://quotes.toscrape.com"), async () => answers);
      expect(await tunnel(gateway.url, "quotes.toscrape.com:443"), answers.join()).toBe("closed");
      if (answers.length) expect(gateway.refusal()).toContain("private or reserved");
      await gateway.close();
    }
  });

  it("checks the address of every connection, so a rebinding name is refused the moment it turns private", async () => {
    vi.stubEnv("INTERNAL_SITE_ORIGINS", "");
    const answers = [["127.0.0.1"], ["10.0.0.5"]];
    const asked: string[] = [];
    const site = parseSite(evil.replace("127.0.0.1", "localhost"));
    const gateway = await openSiteGateway(site, async (name) => {
      asked.push(name);
      return answers.shift() ?? [];
    });
    expect(await tunnel(gateway.url, site.url.host)).toContain("200");
    expect(await tunnel(gateway.url, site.url.host)).toBe("closed");
    expect(asked).toEqual(["localhost", "localhost"]);
    await gateway.close();
  });

  it("refuses every other host and port, by tunnel and by plain request", async () => {
    const site = parseSite("https://quotes.toscrape.com");
    const gateway = await openSiteGateway(site, async () => ["1.1.1.1"]);
    for (const other of ["example.com:443", "quotes.toscrape.com:22", "quotes.toscrape.com:80", "169.254.169.254:80", "127.0.0.1:443"]) {
      expect(await tunnel(gateway.url, other), other).toContain("403");
    }
    const port = Number(new URL(gateway.url).port);
    const plain = await new Promise<string>((done) => {
      const socket = connect(port, "127.0.0.1", () => socket.write(`GET ${evil}/plain HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
      let answer = "";
      socket.on("data", (d) => (answer += d.toString()));
      socket.on("close", () => done(answer));
    });
    expect(plain).toContain("403");
    expect(gateway.refusedHosts()).toContain("169.254.169.254:80");
    expect(evilHits).toEqual([]);
    await gateway.close();
  });
});

describe("runs stay on the approved site", () => {
  it("stops a redirect chain whose second hop leaves the site, before anything is sent", async () => {
    const site = await listen((req, res) => {
      if (req.url === "/one") return void res.writeHead(302, { location: "/two" }).end();
      return void res.writeHead(302, { location: `${evil}/steal?via=second-hop` }).end();
    });
    const result = await run(site, [{ navigate: "/one" }]);
    expect(result).toMatchObject({ status: "failed", error: `blocked off-origin navigation to ${evil}` });
    expect(evilHits).toEqual([]);
  }, 30_000);

  it("follows redirects that stay on the site", async () => {
    const site = await listen((req, res) => {
      if (req.url === "/one") return void res.writeHead(302, { location: "/two" }).end();
      if (req.url === "/two") return void res.writeHead(302, { location: "/three" }).end();
      return void res.end(html("<h1>Arrived</h1>"));
    });
    expect((await run(site, [{ navigate: "/one" }, { assert: { locator: { role: "heading", name: "Arrived" } } }])).status).toBe("succeeded");
  }, 30_000);

  it("gives page scripts no way out: fetch, WebSocket, worker, form, popup, beacon or WebRTC", async () => {
    const port = (udp.address() as AddressInfo).port;
    const site = await listen((_req, res) =>
      res.setHeader("content-type", "text/html").end(
        html(`<h1>Busy</h1><iframe src="${evil}/frame"></iframe><script>
          fetch("${evil}/fetch", { mode: "no-cors" }).catch(() => 0);
          navigator.sendBeacon("${evil}/beacon", "x");
          new WebSocket("${evil.replace("http", "ws")}/socket");
          new Worker(URL.createObjectURL(new Blob(['fetch("${evil}/worker", { mode: "no-cors" })'])));
          const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:127.0.0.1:${port}" }] });
          pc.createDataChannel("x"); pc.createOffer().then((o) => pc.setLocalDescription(o));
        </script>`)
      )
    );
    const result = await run(site, [{ navigate: "/" }, { waitFor: { timeoutMs: 2000 } }, { assert: { locator: { role: "heading", name: "Busy" } } }]);
    expect(result.status).toBe("succeeded");
    expect(evilHits).toEqual([]);
    expect(udpPackets).toBe(0);
  }, 30_000);

  it("fails a run on a public site that redirects to the metadata address", async () => {
    const result = await run("https://quotes.toscrape.com", [{ navigate: "/" }], {
      respond: () => ({ status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } }),
    });
    expect(result).toMatchObject({ status: "failed", error: "blocked off-origin navigation to http://169.254.169.254" });
  }, 30_000);

  it("explains when an approved name turns out to point to a private address", async () => {
    const result = await run("https://quotes.toscrape.com", [{ navigate: "/" }], { resolve: async () => ["169.254.169.254"] });
    expect(result).toMatchObject({ status: "failed", error: "blocked: quotes.toscrape.com points to a private or reserved network address" });
  }, 30_000);

  it("reaches an internal site the operator listed, by name", async () => {
    const site = await listen((_req, res) => res.end(html("<h1>Inside</h1>")));
    const named = site.replace("127.0.0.1", "demo-site");
    expect((await run(named, [{ navigate: "/" }])).error).toContain("must use https");
    vi.stubEnv("INTERNAL_SITE_ORIGINS", named);
    const result = await run(named, [{ navigate: "/" }, { assert: { locator: { role: "heading", name: "Inside" } } }], { resolve: async () => ["127.0.0.1"] });
    expect(result.status).toBe("succeeded");
  }, 30_000);

  it("fails on error pages and unreachable sites instead of returning nothing as a success", async () => {
    const site = await listen((_req, res) => res.writeHead(404).end(html("<h1>Gone</h1>")));
    expect(await run(site, [{ navigate: "/x" }])).toMatchObject({ status: "failed", error: "the page answered with status 404" });
    expect(await run("http://127.0.0.1:9", [{ navigate: "/" }])).toMatchObject({ status: "failed", error: "could not reach the website; is it running?" });
  }, 30_000);

  it("ends a run that exceeds its time budget, even in the middle of a step", async () => {
    const site = await listen(() => undefined);
    const started = Date.now();
    expect(await run(site, [{ navigate: "/" }], { timeoutMs: 1500 })).toMatchObject({ status: "timed_out", error: "overall timeout" });
    expect(Date.now() - started).toBeLessThan(6000);
  }, 30_000);
});

describe("signing in", () => {
  const PASSWORD = "s3cret-Pa55";
  let echo = "";
  const school = () =>
    listen((req, res) => {
      res.setHeader("content-type", "text/html");
      const form = html(`<form method="post" action="/session"><input type="hidden" name="csrf" value="1"><label>Mail <input type="email" name="u"></label><input type="password" name="p"><button>Enter</button></form>`);
      if (req.url === "/login") return void res.end(form);
      if (req.url === "/session") {
        let body = "";
        req.on("data", (d) => (body += d));
        req.on("end", () => {
          const sent = new URLSearchParams(body);
          if (sent.get("u") !== "me@example.com" || sent.get("p") !== PASSWORD) return void res.end(form);
          res.writeHead(303, { location: "/home", "set-cookie": ["s=1; Path=/; HttpOnly", "t=2; Path=/"] }).end();
        });
        return;
      }
      if (!/s=1.*t=2|t=2.*s=1/.test(req.headers.cookie ?? "")) return void res.end(form);
      return void res.end(html(`<h1>Welcome</h1><table><thead><tr><th>Note</th></tr></thead><tbody><tr><td>${echo}</td></tr></tbody></table>`));
    });
  const secured = { preconditions: ["authenticated_session"] };
  const steps = [{ navigate: "/home" }, { extract: { fields: ["note"], columns: { note: "Note" } } }];

  it("uses the given details on any ordinary form, and strips the password from what the page returns", async () => {
    echo = `your password is ${PASSWORD}`;
    const result = await run(await school(), steps, { signIn: { path: "/login", username: "me@example.com", password: PASSWORD } }, secured);
    expect(result).toMatchObject({ status: "succeeded", extracted: { rows: [{ note: "your password is [redacted]" }] } });
  }, 30_000);

  it("reports refused details, a missing form and missing details without repeating them", async () => {
    const site = await school();
    const wrong = await run(site, steps, { signIn: { path: "/login", username: "me@example.com", password: "wrong-Pa55" } }, secured);
    expect(wrong).toMatchObject({ status: "blocked_for_auth", error: "the website did not accept the sign-in details" });
    const plain = await listen((_req, res) => res.end(html("<h1>No form</h1>")));
    const missing = await run(plain, steps, { signIn: { path: "/login", username: "me@example.com", password: PASSWORD } }, secured);
    expect(missing).toMatchObject({ status: "blocked_for_auth", error: "no sign-in form was found at /login" });
    const none = await run("https://quotes.toscrape.com", steps, { respond: () => ({ body: "" }) }, secured);
    expect(none.status).toBe("blocked_for_auth");
    expect(JSON.stringify([wrong, missing, none])).not.toMatch(/Pa55|me@example/);
  }, 60_000);
});
