import { describe, expect, it } from "vitest";
import {
  ACCESS_CODE_ALPHABET,
  ACCESS_CODE_LENGTH,
  accessCodeState,
  formatAccessCode,
  isValidAccessCodeFormat,
  normalizeAccessCode,
} from "@/backend/core/access-code";
import { accessCodeCreateSchema, accessCodeRedeemSchema, signUpSchema } from "@/backend/core/validation";

describe("access-code format helpers", () => {
  it("generates from an unambiguous alphabet", () => {
    expect(ACCESS_CODE_ALPHABET).not.toMatch(/[0O1Il]/);
    expect(ACCESS_CODE_ALPHABET.length).toBe(32);
    expect(ACCESS_CODE_LENGTH).toBe(8);
  });

  it("normalises case and strips spaces/dashes", () => {
    expect(normalizeAccessCode(" k7mq-p9xd ")).toBe("K7MQP9XD");
    expect(normalizeAccessCode("K7MQ P9XD")).toBe("K7MQP9XD");
    expect(normalizeAccessCode("K7MQ\u2013P9XD")).toBe("K7MQP9XD");
  });

  it("formats 8-character codes as XXXX-XXXX", () => {
    expect(formatAccessCode("k7mqp9xd")).toBe("K7MQ-P9XD");
    expect(formatAccessCode("short")).toBe("SHORT");
  });

  it("validates loose format bounds", () => {
    expect(isValidAccessCodeFormat("K7MQ-P9XD")).toBe(true);
    expect(isValidAccessCodeFormat("k7mq p9xd")).toBe(true);
    expect(isValidAccessCodeFormat("")).toBe(false);
    expect(isValidAccessCodeFormat("abc")).toBe(false);
    expect(isValidAccessCodeFormat("ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ-ABCD-EFGH-IJKL")).toBe(false);
    expect(isValidAccessCodeFormat("K7MQ-P9XD!")).toBe(true); // punctuation stripped by normalise
    expect(isValidAccessCodeFormat("!!!!")).toBe(false);
  });
});

describe("accessCodeState", () => {
  const now = new Date("2026-12-28T12:00:00Z").getTime();

  it("is active with no expiry or revocation", () => {
    expect(accessCodeState({ revoked_at: null, expires_at: null }, now)).toBe("active");
  });

  it("detects expiry at the boundary", () => {
    expect(accessCodeState({ revoked_at: null, expires_at: "2026-12-28T11:59:59Z" }, now)).toBe("expired");
    expect(accessCodeState({ revoked_at: null, expires_at: "2026-12-28T12:00:01Z" }, now)).toBe("active");
  });

  it("lets revocation win over expiry", () => {
    expect(
      accessCodeState({ revoked_at: "2026-12-28T10:00:00Z", expires_at: "2026-12-28T11:00:00Z" }, now),
    ).toBe("revoked");
  });
});

describe("access-code validation schemas", () => {
  it("accepts sign-up with an optional valid access code", () => {
    // Owner override (2026-12-28): email/password sign-up is the default and
    // an access code is optional; when supplied it must still be well formed.
    const ok = signUpSchema.safeParse({
      name: "Amina Bello",
      email: "amina@example.edu.ng",
      password: "password123",
      access_code: "k7mq-p9xd",
    });
    expect(ok.success).toBe(true);
    const withoutCode = signUpSchema.safeParse({
      name: "Amina Bello",
      email: "amina@example.edu.ng",
      password: "password123",
    });
    expect(withoutCode.success).toBe(true);
    const badCode = signUpSchema.safeParse({
      name: "Amina Bello",
      email: "amina@example.edu.ng",
      password: "password123",
      access_code: "abc",
    });
    expect(badCode.success).toBe(false);
  });

  it("accepts a code with or without a name", () => {
    expect(accessCodeRedeemSchema.safeParse({ code: "k7mq-p9xd" }).success).toBe(true);
    expect(accessCodeRedeemSchema.safeParse({ code: "k7mq-p9xd", name: "Amina Bello" }).success).toBe(true);
    expect(accessCodeRedeemSchema.safeParse({ code: "abc" }).success).toBe(false);
  });

  it("validates create payloads", () => {
    expect(accessCodeCreateSchema.safeParse({ label: "Amina" }).success).toBe(true);
    expect(accessCodeCreateSchema.safeParse({ label: "", expires_in_days: null }).success).toBe(true);
    expect(accessCodeCreateSchema.safeParse({ label: "Amina", expires_in_days: 30 }).success).toBe(true);
    expect(accessCodeCreateSchema.safeParse({ label: "Amina", expires_in_days: 0 }).success).toBe(false);
    expect(accessCodeCreateSchema.safeParse({ label: "Amina", extra: true }).success).toBe(false);
  });
});
