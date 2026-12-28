import { BlockList, isIP } from "node:net";

/**
 * Which websites may be connected, and which network addresses they may resolve to.
 *
 * - local: http on this computer. For development and the demo site; off in production.
 * - internal: exact origins the operator lists in INTERNAL_SITE_ORIGINS (for example a demo container).
 * - public: https on the standard port, by domain name, resolving only to public addresses.
 */
export type SiteKind = "local" | "internal" | "public";

export interface Site {
  origin: string;
  url: URL;
  kind: SiteKind;
}

export interface SitePolicy {
  allowLocal: boolean;
  internalOrigins: string[];
}

export class SiteNotAllowed extends Error {}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const DOMAIN = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
/** Names that never belong to a public website. */
const PRIVATE_SUFFIX = /\.(local|localhost|localdomain|internal|intranet|lan|home|corp|private|test|invalid|onion|arpa)$/;

export function sitePolicyFromEnv(env: NodeJS.ProcessEnv = process.env): SitePolicy {
  const flag = env.ALLOW_LOCAL_SITES?.trim();
  const internalOrigins = (env.INTERNAL_SITE_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((raw) => {
      if (!URL.canParse(raw) || !/^https?:$/.test(new URL(raw).protocol)) {
        throw new Error("INTERNAL_SITE_ORIGINS must be a comma-separated list of http(s) origins");
      }
      return new URL(raw).origin;
    });
  return { allowLocal: flag ? flag === "true" : env.NODE_ENV !== "production", internalOrigins };
}

/** Checks a website address against the policy. Throws SiteNotAllowed with a message for the user. */
export function parseSite(raw: string, policy: SitePolicy = sitePolicyFromEnv()): Site {
  if (!URL.canParse(raw)) throw new SiteNotAllowed("Enter a full address, for example https://example.com");
  const url = new URL(raw);
  const site = (kind: SiteKind): Site => ({ origin: url.origin, url: new URL(url.origin), kind });
  if (url.username || url.password) throw new SiteNotAllowed("The address must not contain a user name or password");
  if (policy.internalOrigins.includes(url.origin)) return site("internal");
  if (LOCAL_HOSTS.has(url.hostname)) {
    if (url.protocol !== "http:") throw new SiteNotAllowed("Local websites must use http");
    if (!policy.allowLocal) throw new SiteNotAllowed("Websites on this server cannot be connected");
    return site("local");
  }
  if (url.protocol !== "https:") throw new SiteNotAllowed("Public websites must use https");
  if (url.port) throw new SiteNotAllowed("Public websites must use the standard https port");
  const host = url.hostname;
  if (isIP(host) || host.startsWith("[") || !DOMAIN.test(host) || PRIVATE_SUFFIX.test(host)) {
    throw new SiteNotAllowed("Use the website's public domain name");
  }
  return site("public");
}

const notPublicV4 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) notPublicV4.addSubnet(net, bits, "ipv4");

// IPv6: only global unicast counts as public, minus ranges that are reserved or embed an IPv4 address.
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const notPublicV6 = new BlockList();
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  notPublicV6.addSubnet(net, bits, "ipv6");
}
const loopback = new BlockList();
loopback.addSubnet("127.0.0.0", 8, "ipv4");
loopback.addAddress("::1", "ipv6");

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !notPublicV4.check(ip, "ipv4");
  if (family === 6) return globalV6.check(ip, "ipv6") && !notPublicV6.check(ip, "ipv6");
  return false;
}

/** May a site of this kind live at this address? Checked for the exact address that is connected to. */
export function addressAllowed(kind: SiteKind, ip: string): boolean {
  if (kind === "public") return isPublicAddress(ip);
  if (kind === "local") return loopback.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");
  return isIP(ip) !== 0;
}
