import { beforeEach, describe, expect, it, vi } from "vitest";

// Storage as a map of keys to bytes; the pipeline itself is mocked, because
// pipeline.test.ts covers it. This proves the upload's own work: signing,
// reading back, the source it builds, and cleaning up.
const fake = vi.hoisted(() => ({
  objects: new Map<string, Uint8Array>(),
  removed: [] as string[],
  signed: [] as string[],
  sources: [] as unknown[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/error-reporting", () => ({ reportError: () => {} }));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    storage: {
      from: () => ({
        createSignedUploadUrl: async (key: string) => {
          fake.signed.push(key);
          return {
            data: { token: `t-${key}`, signedUrl: "", path: key },
            error: null,
          };
        },
        download: async (key: string) => {
          const bytes = fake.objects.get(key);
          return bytes
            ? { data: new Blob([new Uint8Array(bytes)]), error: null }
            : { data: null, error: { message: "not found" } };
        },
        remove: async (keys: string[]) => {
          fake.removed.push(...keys);
          return { error: null };
        },
      }),
    },
  }),
}));
vi.mock("../publishing/pipeline", () => ({
  publishSkills: async (source: unknown) => {
    fake.sources.push(source);
    return {
      skills: [{
        name: "notes",
        folder: "",
        outcome: {
          kind: "published",
          versionNumber: 1,
          created: true,
          replaces: null,
          status: "approved",
          reasons: [],
        },
        notices: [],
      }],
      deprecated: [],
      warnings: [],
    };
  },
}));

const { prepareUpload, publishUpload, uploadSource } = await import("./upload");

const ACTOR = { userId: "u", ownerId: "var_ownr_ada00000000001" };
const UPLOAD = "0b8a6d2e-1c4f-4a7b-9e3d-5f6a7b8c9d0e";
const text = (s: string) => new TextEncoder().encode(s);

beforeEach(() => {
  fake.objects.clear();
  fake.removed = [];
  fake.signed = [];
  fake.sources = [];
});

describe("prepareUpload", () => {
  it("signs one URL per file in the owner's staging folder", async () => {
    const prepared = await prepareUpload(ACTOR, [
      { path: "SKILL.md", size: 10 },
      { path: "a b.md", size: 5 },
    ]);
    expect(prepared.ok).toBe(true);
    expect(fake.signed).toHaveLength(2);
    expect(fake.signed.every((k) => k.startsWith(`uploads/${ACTOR.ownerId}/`)))
      .toBe(true);
  });

  it("refuses a list with problems, signing nothing", async () => {
    expect(await prepareUpload(ACTOR, [{ path: "../x", size: 1 }]))
      .toMatchObject({ ok: false });
    expect(fake.signed).toEqual([]);
  });
});

describe("publishUpload", () => {
  const staged = (path: string, bytes: Uint8Array) =>
    fake.objects.set(`uploads/${ACTOR.ownerId}/${UPLOAD}/${path}`, bytes);

  it("publishes the staged files under the folder's name, then deletes them", async () => {
    staged("SKILL.md", text("---\nname: notes\n---\n"));
    const published = await publishUpload(ACTOR, {
      uploadId: UPLOAD,
      folderName: "Notes",
      files: [{ path: "SKILL.md", size: 20 }],
    });
    expect(published).toMatchObject({
      ok: true,
      result: {
        conclusion: "success",
        skills: [{ name: "notes", problem: false }],
      },
    });
    expect(fake.sources[0]).toMatchObject({
      kind: "upload",
      rootName: "notes",
      publisherUserId: "u",
      github: null,
    });
    expect(fake.removed).toEqual([
      `uploads/${ACTOR.ownerId}/${UPLOAD}/SKILL.md`,
    ]);
  });

  it("says which file never arrived, and still cleans up", async () => {
    const published = await publishUpload(ACTOR, {
      uploadId: UPLOAD,
      folderName: "notes",
      files: [{ path: "SKILL.md", size: 20 }],
    });
    expect(published).toMatchObject({
      ok: false,
      problems: [expect.stringContaining("SKILL.md")],
    });
    expect(fake.removed).toHaveLength(1);
  });

  it("refuses an upload ID that isn't one Varis made", async () => {
    expect(
      await publishUpload(ACTOR, {
        uploadId: "../../x",
        folderName: "n",
        files: [],
      }),
    ).toMatchObject({ ok: false });
  });
});

describe("uploadSource", () => {
  it("gives Git's blob SHA, and makes a file with a shebang executable", async () => {
    const source = uploadSource(ACTOR, "notes", [
      { path: "SKILL.md", bytes: text("hello\n") },
      { path: "scripts/run.sh", bytes: text("#!/bin/sh\necho hi\n") },
    ]);
    // `git hash-object` of "hello\n".
    expect(source.files[0]).toEqual({
      path: "SKILL.md",
      blobSha: "ce013625030ba8dba906f756967f9e9ca394464a",
      size: 6,
      mode: "100644",
    });
    expect(source.files[1].mode).toBe("100755");
    expect(
      new TextDecoder().decode(await source.readBlob(source.files[0].blobSha)),
    ).toBe("hello\n");
  });
});
