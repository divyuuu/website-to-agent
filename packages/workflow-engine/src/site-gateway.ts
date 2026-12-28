import { lookup } from "node:dns/promises";
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { connect, isIP, type AddressInfo, type LookupFunction, type Socket } from "node:net";
import { pipeline } from "node:stream";
import { addressAllowed, type Site } from "./site-policy.js";

export type Resolve = (hostname: string) => Promise<string[]>;

const systemResolve: Resolve = async (hostname) => (await lookup(hostname, { all: true, verbatim: true })).map((a) => a.address);

export interface SiteGateway {
  /** Proxy address for the browser. */
  url: string;
  /** Why the site itself could not be reached, or null. Set when its address is not allowed. */
  refusal(): string | null;
  /** Hosts other than the site that something in the browser tried to reach. */
  refusedHosts(): string[];
  close(): Promise<void>;
}

const CONNECT_TIMEOUT_MS = 10_000;
const HOP_HEADERS = new Set(["connection", "proxy-connection", "proxy-authorization", "keep-alive", "te", "trailer", "upgrade"]);

/**
 * The browser's only way to the network: a local proxy that connects to one site and nothing else.
 *
 * It sees every connection, including the ones page.route never shows (later redirect hops,
 * WebSockets, workers). The DNS answer is checked and then connected to directly, so a name
 * cannot resolve to a public address for the check and a private one for the connection.
 */
export async function openSiteGateway(site: Site, resolve: Resolve = systemResolve): Promise<SiteGateway> {
  const host = site.url.hostname;
  const port = Number(site.url.port) || (site.url.protocol === "https:" ? 443 : 80);
  const authority = `${host}:${port}`;
  const refused = new Set<string>();
  const sockets = new Set<Socket>();
  let refusal: string | null = null;

  /** Where to connect: the checked addresses are pinned, so nothing looks the name up again. */
  async function siteAddress(): Promise<{ host: string; lookup: LookupFunction }> {
    const name = host.replace(/^\[|\]$/g, "");
    const addresses = isIP(name) ? [name] : await resolve(name);
    if (addresses.length === 0) throw new Error("no address");
    // One forbidden address is enough to refuse: a mixed answer is a rebinding attempt or a misconfiguration.
    if (!addresses.every((ip) => addressAllowed(site.kind, ip))) {
      refusal = `blocked: ${host} points to a private or reserved network address`;
      throw new Error(refusal);
    }
    const pinned = addresses.map((address) => ({ address, family: isIP(address) }));
    return {
      host: name,
      lookup: (_name, options, done) => (options.all ? done(null, pinned) : done(null, pinned[0].address, pinned[0].family)),
    };
  }

  const track = (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  };

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const target = URL.canParse(req.url ?? "") ? new URL(req.url ?? "") : null;
      if (!target || target.origin !== site.origin || target.protocol !== "http:") {
        refused.add(target?.origin ?? "invalid address");
        return res.writeHead(403).end();
      }
      const address = await siteAddress();
      const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !HOP_HEADERS.has(k)));
      const upstream = httpRequest(
        { ...address, port, method: req.method, path: target.pathname + target.search, headers: { ...headers, host: target.host }, timeout: CONNECT_TIMEOUT_MS },
        (answer) => {
          const back = Object.fromEntries(Object.entries(answer.headers).filter(([k]) => !HOP_HEADERS.has(k)));
          res.writeHead(answer.statusCode ?? 502, back);
          pipeline(answer, res, () => undefined);
        }
      );
      upstream.on("timeout", () => upstream.destroy(new Error("timeout")));
      // Dropping the connection makes the browser report a network failure, as it would without a proxy.
      upstream.on("error", () => req.socket.destroy());
      res.on("close", () => upstream.destroy());
      pipeline(req, upstream, () => undefined);
    })().catch(() => req.socket.destroy());
  });

  // https and WebSockets arrive as CONNECT host:port; the content stays encrypted end to end.
  server.on("connect", (req: IncomingMessage, client: Socket, head: Buffer) => {
    track(client);
    client.on("error", () => client.destroy());
    void (async () => {
      if (req.url !== authority) {
        refused.add(req.url ?? "invalid address");
        return client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      }
      const upstream = connect({ ...(await siteAddress()), port });
      track(upstream);
      upstream.setTimeout(CONNECT_TIMEOUT_MS, () => upstream.destroy());
      upstream.on("error", () => client.destroy());
      upstream.on("connect", () => {
        upstream.setTimeout(0);
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        upstream.write(head);
        pipeline(client, upstream, client, () => undefined);
      });
    })().catch(() => client.destroy());
  });
  server.on("connection", track);

  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", done);
  });
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    refusal: () => refusal,
    refusedHosts: () => [...refused],
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        for (const socket of sockets) socket.destroy();
      }),
  };
}
