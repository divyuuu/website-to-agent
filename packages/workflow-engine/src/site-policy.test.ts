import { describe, expect, it } from "vitest";
import { addressAllowed, isPublicAddress, parseSite, sitePolicyFromEnv, SiteNotAllowed } from "./site-policy.js";

const dev = { allowLocal: true, internalOrigins: [] };

describe("parseSite", () => {
  it("accepts public https sites and keeps only the origin", () => {
    expect(parseSite("https://Quotes.ToScrape.com/tag/love/?a=1", dev)).toMatchObject({ kind: "public", origin: "https://quotes.toscrape.com" });
    expect(parseSite("https://xn--bcher-kva.example.com", dev).kind).toBe("public");
    expect(parseSite("https://example.com:443", dev).origin).toBe("https://example.com");
  });

  it("accepts sites on this computer only while local sites are allowed", () => {
    for (const url of ["http://localhost:4100", "http://127.0.0.1:9", "http://[::1]:80"]) expect(parseSite(url, dev).kind, url).toBe("local");
    expect(() => parseSite("http://localhost:4100", { ...dev, allowLocal: false })).toThrow(SiteNotAllowed);
  });

  it("refuses private, numeric, odd-port, non-https and disguised addresses", () => {
    const bad = [
      "http://example.com", "https://example.com:8443", "https://10.0.0.5", "https://169.254.169.254/latest/meta-data",
      "https://[::1]", "https://[fd00::1]", "https://127.0.0.1", "https://2130706433", "https://0x7f.1", "https://localhost",
      "https://printer", "https://db.internal", "https://nas.local", "https://a.localhost", "https://1.0.0.127.in-addr.arpa",
      "https://user:secret@example.com", "https://example.com.", "file:///etc/passwd", "data:text/html,hi", "javascript:alert(1)",
      "ftp://example.com", "example.com", "", "https://",
    ];
    for (const url of bad) expect(() => parseSite(url, dev), url).toThrow(SiteNotAllowed);
  });

  it("accepts internal origins only when the operator listed exactly that origin", () => {
    const policy = sitePolicyFromEnv({ NODE_ENV: "production", INTERNAL_SITE_ORIGINS: "http://demo-site:4100, https://intranet.corp" });
    expect(policy.allowLocal).toBe(false);
    expect(parseSite("http://demo-site:4100/students", policy)).toMatchObject({ kind: "internal", origin: "http://demo-site:4100" });
    expect(parseSite("https://intranet.corp", policy).kind).toBe("internal");
    for (const url of ["http://demo-site:4101", "https://demo-site:4100", "http://other:4100"]) expect(() => parseSite(url, policy), url).toThrow(SiteNotAllowed);
    expect(() => sitePolicyFromEnv({ INTERNAL_SITE_ORIGINS: "demo-site:4100" })).toThrow(/INTERNAL_SITE_ORIGINS/);
  });

  it("allows local sites in production only when asked to", () => {
    expect(sitePolicyFromEnv({ NODE_ENV: "development" }).allowLocal).toBe(true);
    expect(sitePolicyFromEnv({ NODE_ENV: "production", ALLOW_LOCAL_SITES: "true" }).allowLocal).toBe(true);
    expect(sitePolicyFromEnv({ NODE_ENV: "development", ALLOW_LOCAL_SITES: "false" }).allowLocal).toBe(false);
  });
});

describe("addresses", () => {
  it("knows public addresses from private and reserved ones", () => {
    for (const ip of ["1.1.1.1", "93.184.216.34", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
    const closed = [
      "0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "127.9.9.9", "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.168.1.1",
      "198.18.0.1", "203.0.113.7", "224.0.0.1", "255.255.255.255", "::", "::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::a00:1",
      "fc00::1", "fd12::1", "fe80::1", "ff02::1", "2001:db8::1", "2002:7f00:1::", "2001:0:7f00:1::", "not an ip", "",
    ];
    for (const ip of closed) expect(isPublicAddress(ip), ip).toBe(false);
  });

  it("keeps local sites on this computer", () => {
    expect(addressAllowed("local", "127.0.0.1")).toBe(true);
    expect(addressAllowed("local", "::1")).toBe(true);
    expect(addressAllowed("local", "192.168.1.10")).toBe(false);
    expect(addressAllowed("local", "1.1.1.1")).toBe(false);
    expect(addressAllowed("internal", "172.20.0.3")).toBe(true);
    expect(addressAllowed("internal", "nonsense")).toBe(false);
  });
});
