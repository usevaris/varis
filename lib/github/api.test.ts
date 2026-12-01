import { createVerify, generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearInstallationTokens,
  createAppJwt,
  GithubApiError,
  githubRequest,
  installationToken,
  repositoryPath,
} from "./api";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const NOW = new Date("2026-12-01T12:00:00Z");

beforeEach(() => {
  process.env.GITHUB_APP_ID = "424242";
  // One line with literal \n, as Vercel holds it.
  process.env.GITHUB_APP_PRIVATE_KEY = privateKey.replace(/\n/g, "\\n");
  clearInstallationTokens();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createAppJwt", () => {
  it("signs an RS256 JWT GitHub accepts: issued in the past, under 10 minutes", () => {
    const jwt = createAppJwt("424242", privateKey, NOW);
    const [header, payload, signature] = jwt.split(".");

    expect(JSON.parse(Buffer.from(header, "base64url").toString())).toEqual({
      alg: "RS256",
      typ: "JWT",
    });
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
    const seconds = NOW.getTime() / 1000;
    expect(claims).toEqual({ iat: seconds - 60, exp: seconds + 540, iss: "424242" });
    expect(claims.exp - claims.iat).toBeLessThanOrEqual(600);

    const valid = createVerify("RSA-SHA256")
      .update(`${header}.${payload}`)
      .verify(publicKey, signature, "base64url");
    expect(valid).toBe(true);
  });
});

describe("installationToken", () => {
  it("mints a token with the app JWT, then reuses it while it has time left", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ token: "ghs_one", expires_at: "2026-12-01T13:00:00Z" }, { status: 201 })
    );
    vi.stubGlobal("fetch", fetchMock);

    expect(await installationToken(5001, NOW)).toBe("ghs_one");
    expect(await installationToken(5001, new Date(NOW.getTime() + 30 * 60_000))).toBe("ghs_one");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.github.com/app/installations/5001/access_tokens");
    expect(init.method).toBe("POST");
    const authorization = (init.headers as Record<string, string>).Authorization;
    const jwt = authorization.replace("Bearer ", "");
    const [header, payload, signature] = jwt.split(".");
    expect(
      createVerify("RSA-SHA256").update(`${header}.${payload}`).verify(publicKey, signature, "base64url"),
    ).toBe(true);
  });

  it("mints a fresh one when under 5 minutes remain", async () => {
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ token: `ghs_${++n}`, expires_at: "2026-12-01T13:00:00Z" })),
    );

    await installationToken(5001, NOW);
    expect(await installationToken(5001, new Date("2026-12-01T12:56:00Z"))).toBe("ghs_2");
  });
});

describe("githubRequest", () => {
  it("throws the status and path, never the query", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 404 })));

    const call = githubRequest("/user/installations?page=1", { token: "t" });
    await expect(call).rejects.toBeInstanceOf(GithubApiError);
    await expect(githubRequest("/user/installations?page=1", { token: "t" })).rejects.toThrow(
      "GitHub answered 404 for /user/installations",
    );
  });
});

describe("repositoryPath", () => {
  it("escapes each part", () => {
    expect(repositoryPath("ada/my.skills")).toBe("ada/my.skills");
    expect(repositoryPath("ada/a b")).toBe("ada/a%20b");
  });
});
