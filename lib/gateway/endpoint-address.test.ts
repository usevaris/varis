import { describe, expect, it } from "vitest";
import {
  isPrivateAddress,
  type Lookup,
  resolvesToPublicAddress,
} from "./endpoint-address";

/** A DNS answer, without touching the network. */
const answers = (...addresses: string[]): Lookup => async () =>
  addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));

describe("isPrivateAddress", () => {
  it.each([
    ["127.0.0.1", "loopback"],
    ["10.1.2.3", "private network"],
    ["172.16.0.1", "private network"],
    ["172.31.255.255", "private network"],
    ["192.168.1.1", "private network"],
    ["169.254.169.254", "cloud metadata, link-local"],
    ["100.64.0.1", "carrier-grade NAT"],
    ["0.0.0.0", "unspecified"],
    ["224.0.0.1", "multicast"],
    ["255.255.255.255", "broadcast"],
    ["::1", "IPv6 loopback"],
    ["[::1]", "IPv6 loopback in URL brackets"],
    ["fd12:3456::1", "IPv6 unique local"],
    ["fe80::1", "IPv6 link-local"],
    ["::ffff:127.0.0.1", "IPv4-mapped loopback"],
    ["[::ffff:7f00:1]", "IPv4-mapped loopback as a URL writes it"],
    ["::ffff:10.0.0.1", "IPv4-mapped private network"],
    ["64:ff9b::a00:1", "NAT64 of a private address"],
  ])("blocks %s (%s)", (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each([
    "8.8.8.8",
    "172.32.0.1",
    "100.128.0.1",
    "2606:4700:4700::1111",
  ])("allows the public address %s", (address) => {
    expect(isPrivateAddress(address)).toBe(false);
  });

  it("is false for a hostname, which only DNS can judge", () => {
    expect(isPrivateAddress("api.example.com")).toBe(false);
  });

  it("catches decimal and hex IPv4, which the URL parser normalises", () => {
    expect(isPrivateAddress(new URL("https://2130706433/").hostname)).toBe(true);
    expect(isPrivateAddress(new URL("https://0x7f.1/").hostname)).toBe(true);
  });
});

describe("resolvesToPublicAddress", () => {
  it("allows a host whose every address is public", async () => {
    expect(
      await resolvesToPublicAddress("api.example.com", answers("93.184.216.34", "2606:2800:220:1::1")),
    ).toBe(true);
  });

  it("refuses a host that resolves privately, as after a DNS change", async () => {
    expect(await resolvesToPublicAddress("rebound.example.com", answers("10.0.0.5"))).toBe(false);
  });

  it("refuses a host with any private address among public ones", async () => {
    expect(
      await resolvesToPublicAddress("mixed.example.com", answers("93.184.216.34", "127.0.0.1")),
    ).toBe(false);
  });

  it("refuses a host that doesn't resolve", async () => {
    const failing: Lookup = async () => {
      throw Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
    };
    expect(await resolvesToPublicAddress("missing.example.com", failing)).toBe(false);
  });

  it("refuses an empty answer", async () => {
    expect(await resolvesToPublicAddress("empty.example.com", answers())).toBe(false);
  });

  it("judges an IP host directly, without a lookup", async () => {
    const neverCalled: Lookup = async () => {
      throw new Error("looked up an IP address");
    };
    expect(await resolvesToPublicAddress("169.254.169.254", neverCalled)).toBe(false);
    expect(await resolvesToPublicAddress("8.8.8.8", neverCalled)).toBe(true);
  });
});
