import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
const send = vi.hoisted(() => vi.fn());
const report = vi.hoisted(() => vi.fn());
const deferred = vi.hoisted(() => [] as (() => Promise<void>)[]);

vi.mock("@/lib/supabase/admin", () => ({ adminClient: () => ({ rpc }) }));
vi.mock("@/lib/email/resend", () => ({ sendEmail: send }));
vi.mock("@/lib/error-reporting", () => ({ reportError: report }));
vi.mock("next/server", () => ({ after: (callback: () => Promise<void>) => deferred.push(callback) }));

import { MAX_ATTEMPTS, queueEmail, sendQueuedEmails, VISIBILITY_SECONDS } from "./queue";

const EMAIL = {
  from: "Varis alerts <alerts@m.usevaris.com>",
  to: "someone@example.test",
  subject: "Hello",
  html: "<p>Hello</p>",
  text: "Hello",
};

/** Answers each RPC by name; reads return the given rows once, then none. */
function queueHolding(rows: { msg_id: number; read_ct: number; message: object }[]) {
  rpc.mockImplementation(async (name: string) => {
    if (name === "read_queued_emails") {
      const batch = rows.splice(0);
      return { data: batch, error: null };
    }
    if (name === "enqueue_email") return { data: 42, error: null };
    return { data: true, error: null };
  });
}

const callsTo = (name: string) => rpc.mock.calls.filter(([n]) => n === name);

beforeEach(() => {
  rpc.mockReset();
  send.mockReset();
  send.mockResolvedValue({ ok: true, id: "re_1" });
  report.mockReset();
  deferred.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("queueEmail", () => {
  it("queues the whole email and sends the queue after the response", async () => {
    queueHolding([]);

    const result = await queueEmail(EMAIL);

    expect(result).toEqual({ ok: true, messageId: 42 });
    expect(callsTo("enqueue_email")[0][1]).toEqual({ arg_message: EMAIL });
    expect(send).not.toHaveBeenCalled();
    expect(deferred).toHaveLength(1);
  });

  it("returns a failure, never throws, when the queue refuses", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "22023", message: "invalid_email" } });

    const result = await queueEmail(EMAIL);

    expect(result.ok).toBe(false);
    expect(deferred).toHaveLength(0);
    expect(report).toHaveBeenCalledWith(expect.any(Error), { where: "email_queue.enqueue" });
  });
});

describe("sendQueuedEmails", () => {
  it("reads a batch hidden for the visibility window", async () => {
    queueHolding([]);

    await sendQueuedEmails();

    expect(callsTo("read_queued_emails")[0][1]).toEqual({
      arg_visibility_seconds: VISIBILITY_SECONDS,
      arg_limit: 50,
    });
  });

  it("sends each email with the message ID as its idempotency key, then deletes it", async () => {
    queueHolding([{ msg_id: 7, read_ct: 1, message: EMAIL }]);

    const result = await sendQueuedEmails();

    expect(result).toEqual({ sent: 1, retrying: 0, archived: 0 });
    expect(send).toHaveBeenCalledWith({ ...EMAIL, idempotencyKey: "queued-email-7" });
    expect(callsTo("delete_queued_email")[0][1]).toEqual({ arg_msg_id: 7 });
  });

  it("keeps a caller's own idempotency key", async () => {
    queueHolding([{ msg_id: 7, read_ct: 1, message: { ...EMAIL, idempotencyKey: "reconcile-topups-2026-11-30" } }]);

    await sendQueuedEmails();

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: "reconcile-topups-2026-11-30" }),
    );
  });

  it("leaves an email Resend refused in the queue, for a later try", async () => {
    queueHolding([{ msg_id: 8, read_ct: 2, message: EMAIL }]);
    send.mockResolvedValue({ ok: false, error: "Resend answered 500" });

    const result = await sendQueuedEmails();

    expect(result).toEqual({ sent: 0, retrying: 1, archived: 0 });
    expect(callsTo("delete_queued_email")).toHaveLength(0);
    expect(callsTo("archive_queued_email")).toHaveLength(0);
  });

  it("archives an email read more than MAX_ATTEMPTS times, unsent, and reports it", async () => {
    queueHolding([{ msg_id: 9, read_ct: MAX_ATTEMPTS + 1, message: EMAIL }]);

    const result = await sendQueuedEmails();

    expect(result).toEqual({ sent: 0, retrying: 0, archived: 1 });
    expect(send).not.toHaveBeenCalled();
    expect(callsTo("archive_queued_email")[0][1]).toEqual({ arg_msg_id: 9 });
    expect(report).toHaveBeenCalledWith(expect.any(Error), { where: "email_queue.archived" });
  });

  it("still sends on the last allowed attempt", async () => {
    queueHolding([{ msg_id: 10, read_ct: MAX_ATTEMPTS, message: EMAIL }]);

    const result = await sendQueuedEmails();

    expect(result.sent).toBe(1);
  });

  it("throws when the queue can't be read, for the job to report", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "denied" } });

    await expect(sendQueuedEmails()).rejects.toThrow("read_queued_emails failed: 42501");
  });
});
