import { readdir, readFile as readDisk, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFile, uploadFile } from "@/server/files/service";
import { addMember, contextFor, createOrg, info, ownerDb, PNG_1PX } from "../support/fixtures";

let org: Awaited<ReturnType<typeof createOrg>>;

beforeAll(async () => {
  org = await createOrg("Files A");
});
afterAll(async () => {
  await ownerDb.$disconnect();
});

describe("file uploads", () => {
  it("stores files encrypted and returns the original bytes", async () => {
    const ctx = await contextFor(org.org.id, org.admin.user.id);
    const up = await uploadFile(ctx.auth, { purpose: "org-logo", fileName: "../../etc/logo.png", bytes: PNG_1PX }, info);
    const row = await ownerDb.attachment.findUniqueOrThrow({ where: { id: up.id } });
    expect(row.fileName).not.toContain("/");
    const onDisk = await readDisk(path.join(process.env.STORAGE_LOCAL_DIR!, row.storageKey));
    expect(onDisk.subarray(0, 8).equals(PNG_1PX.subarray(0, 8))).toBe(false);
    expect(onDisk.includes(PNG_1PX.subarray(12, 30))).toBe(false);
    const back = await readFile(ctx.auth, up.id);
    expect(back.bytes.equals(PNG_1PX)).toBe(true);
    expect(back.mime).toBe("image/png");
  });

  it("checks the real content type, not the name", async () => {
    const ctx = await contextFor(org.org.id, org.admin.user.id);
    const html = Buffer.from("<script>alert(1)</script>");
    await expect(uploadFile(ctx.auth, { purpose: "org-logo", fileName: "x.png", bytes: html }, info)).rejects.toMatchObject({ code: "VALIDATION" });
    const pdf = Buffer.from("%PDF-1.7\n...");
    await expect(uploadFile(ctx.auth, { purpose: "org-logo", fileName: "x.png", bytes: pdf }, info)).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("enforces size limits and unknown purposes", async () => {
    const ctx = await contextFor(org.org.id, org.admin.user.id);
    const big = Buffer.concat([PNG_1PX, Buffer.alloc(3 * 1024 * 1024)]);
    await expect(uploadFile(ctx.auth, { purpose: "org-logo", fileName: "big.png", bytes: big }, info)).rejects.toMatchObject({ messageKey: "files.tooLarge" });
    await expect(uploadFile(ctx.auth, { purpose: "anything", fileName: "a.png", bytes: PNG_1PX }, info)).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("requires the purpose's upload permission", async () => {
    const m = await addMember(org.org.id, ["data_entry"]);
    const ctx = await contextFor(org.org.id, m.user.id);
    await expect(uploadFile(ctx.auth, { purpose: "org-logo", fileName: "a.png", bytes: PNG_1PX }, info)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("refuses to serve a file whose stored bytes were altered", async () => {
    const ctx = await contextFor(org.org.id, org.admin.user.id);
    const up = await uploadFile(ctx.auth, { purpose: "org-logo", fileName: "t.png", bytes: PNG_1PX }, info);
    const row = await ownerDb.attachment.findUniqueOrThrow({ where: { id: up.id } });
    const file = path.join(process.env.STORAGE_LOCAL_DIR!, row.storageKey);
    const blob = await readDisk(file);
    blob[blob.length - 1] = blob[blob.length - 1]! ^ 0xff;
    await writeFile(file, blob);
    await expect(readFile(ctx.auth, up.id)).rejects.toThrow();
  });

  it("keeps each organization's files under its own prefix", async () => {
    const dirs = await readdir(process.env.STORAGE_LOCAL_DIR!);
    expect(dirs.every((d) => d.startsWith("org-"))).toBe(true);
  });
});
