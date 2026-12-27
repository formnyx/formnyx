import test from "node:test";
import assert from "node:assert/strict";
import { sendEmail } from "../worker/email.ts";
import { emailGuides } from "../shared/email-guides.ts";
test("Only known Cloudflare errors reach verification guidance", async () => {
  for (const code of [
    ...Object.keys(emailGuides),
    "E_PRIVATE_UNKNOWN",
    "toString",
  ]) {
    const binding = {
      async send() {
        throw Object.assign(new Error("private"), { code });
      },
    };
    const reasons = [];
    const result = await sendEmail(
      { EMAIL: binding },
      {
        provider: "native",
        from: "sender@example.org",
        to: "recipient@example.org",
      },
      "Test",
      true,
      "test",
      (x) => reasons.push(x),
    );
    const known = Object.hasOwn(emailGuides, code);
    assert.deepEqual(reasons, known ? [code] : []);
    assert.equal(
      result,
      !known
        ? "unknown"
        : ["E_RATE_LIMIT_EXCEEDED", "E_EMAIL_SENDING_NOT_READY"].includes(code)
          ? "limited"
          : "failed",
    );
  }
});
