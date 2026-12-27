import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export interface DiscoveryUrlPolicy {
  allowLocalhost: boolean;
}

const METADATA_HOSTS = new Set([
  "metadata.google.internal",
  "metadata",
  "instance-data",
  "169.254.169.254",
]);

const ASSET_EXTENSIONS = [
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".avif",
  ".svg",
  ".ico",
  ".css",
  ".js",
  ".mjs",
  ".map",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".pdf",
  ".zip",
  ".mp4",
  ".webm",
  ".mp3",
  ".xml",
];

const UNSAFE_PATH_WORDS = [
  "logout",
  "log-out",
  "signout",
  "sign-out",
  "login",
  "signin",
  "sign-in",
  "register",
  "checkout",
  "cart",
  "basket",
  "account",
  "profile",
  "wishlist",
  "admin",
  "delete",
  "remove",
  "unsubscribe",
];

export function isLocalhostHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost");
}

export function isMetadataHost(hostname: string): boolean {
  return METADATA_HOSTS.has(hostname.toLowerCase().replace(/^\[|\]$/g, ""));
}

function ipv4ToInt(ip: string): number {
  return ip
    .split(".")
    .map((part) => Number(part))
    .reduce((acc, part) => (acc << 8) + part, 0) >>> 0;
}

function isPrivateIpv4(ip: string): boolean {
  const value = ipv4ToInt(ip);
  const ranges: Array<[string, number]> = [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
  ];
  return ranges.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (value & mask) === (ipv4ToInt(base) & mask);
  });
}

function isPrivateIpv6(ip: string): boolean {
  const value = ip.toLowerCase();
  if (value === "::" || value === "::1") return true;
  if (value.startsWith("fc") || value.startsWith("fd")) return true;
  if (
    value.startsWith("fe8") ||
    value.startsWith("fe9") ||
    value.startsWith("fea") ||
    value.startsWith("feb")
  ) {
    return true;
  }
  const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIpv4(mapped[1]);
  return false;
}

export function isPrivateIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) return isPrivateIpv6(ip);
  return false;
}

export function parseDiscoveryUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("Enter a valid website URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http and https URLs are supported.");
  }
  if (url.username || url.password) {
    throw new Error("URLs with embedded credentials are not allowed.");
  }
  if (!url.hostname) throw new Error("The URL must include a hostname.");
  return url;
}

export function normalizeDiscoveryUrl(raw: string, base?: string): string {
  const url = base ? new URL(raw, base) : parseDiscoveryUrl(raw);
  url.hash = "";
  url.hostname = url.hostname.toLowerCase();
  if (
    (url.protocol === "http:" && url.port === "80") ||
    (url.protocol === "https:" && url.port === "443")
  ) {
    url.port = "";
  }
  url.searchParams.sort();
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.slice(0, -1);
  }
  return url.toString();
}

export function isSameOrigin(url: URL | string, origin: string): boolean {
  try {
    const parsed = typeof url === "string" ? new URL(url) : url;
    return parsed.origin === origin;
  } catch {
    return false;
  }
}

export function isLikelyAssetUrl(url: URL): boolean {
  const path = url.pathname.toLowerCase();
  return ASSET_EXTENSIONS.some((ext) => path.endsWith(ext));
}

export function isUnsafeDiscoveryPath(url: URL): boolean {
  const target = `${url.pathname}${url.search}`.toLowerCase();
  return UNSAFE_PATH_WORDS.some((word) => target.includes(word));
}

export function scoreDiscoveryUrl(url: URL): number {
  const path = url.pathname.toLowerCase();
  const search = url.search.toLowerCase();
  if (isLikelyAssetUrl(url) || isUnsafeDiscoveryPath(url)) return -100;
  if (/\/(product|products|item|items|p|dp)\//.test(path)) return 100;
  if (/(product|item|sku|variant)/.test(path)) return 90;
  if (/(category|categories|collection|collections|shop|store|catalog)/.test(path)) return 80;
  if (/(search|results)/.test(path) || /(^|[?&])(q|query|search)=/.test(search)) return 70;
  if (/(filter|sort)/.test(path) || /(^|[?&])(filter|sort|size|color|price)=/.test(search)) return 60;
  if (path === "/" || path === "") return 50;
  return 10;
}

export async function assertSafeDestination(
  url: URL,
  policy: DiscoveryUrlPolicy
): Promise<void> {
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isMetadataHost(hostname)) {
    throw new Error("This destination is not allowed.");
  }
  if (isLocalhostHostname(hostname)) {
    if (!policy.allowLocalhost) {
      throw new Error("Localhost discovery is disabled.");
    }
    return;
  }
  if (isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error("Private network destinations are not allowed.");
    }
    return;
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error("The website hostname could not be resolved.");
  }
  if (addresses.length === 0) {
    throw new Error("The website hostname could not be resolved.");
  }
  if (addresses.some((entry) => isPrivateIp(entry.address))) {
    throw new Error("Private network destinations are not allowed.");
  }
}

export function assertNavigationOrigin(url: URL, allowedOrigin: string): void {
  if (url.origin !== allowedOrigin) {
    throw new Error("Navigation outside the approved website is not allowed.");
  }
}
