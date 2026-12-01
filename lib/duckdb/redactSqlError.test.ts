import { describe, expect, it } from "vitest";
import { redactSqlError } from "./redactSqlError";

describe("redactSqlError", () => {
  it("redacts single-quoted cell values and keeps the error skeleton", () => {
    const out = redactSqlError("Conversion Error: Could not convert string 'Juan Perez' to INT32");
    expect(out).toBe("Conversion Error: Could not convert string '<redacted>' to INT32");
  });

  it("handles escaped quotes inside literals", () => {
    const out = redactSqlError("Could not convert string 'O''Brien, Pat' to INT32 (also 'x')");
    expect(out).not.toContain("Brien");
    expect(out).toBe("Could not convert string '<redacted>' to INT32 (also '<redacted>')");
  });

  it("redacts an unterminated trailing quote", () => {
    expect(redactSqlError("bad value 'SECRET tru")).not.toContain("SECRET");
  });

  it("keeps known identifiers and redacts other double-quoted text", () => {
    const out = redactSqlError(
      'Binder Error: Referenced column "regoin" not found; candidates: "region", "dataset", "Maria Lopez"',
      ["dataset", "region"],
    );
    expect(out).toContain('"region"');
    expect(out).toContain('"dataset"');
    expect(out).not.toContain("Maria");
    expect(out).toContain('"<redacted>"');
  });

  it("matches known identifiers case-insensitively and handles escaped double quotes", () => {
    expect(redactSqlError('column "REGION" x', ["region"])).toBe('column "REGION" x');
    expect(redactSqlError('value "a""b" x', [])).toBe('value "<redacted>" x');
  });

  it("leaves messages without quotes untouched", () => {
    expect(redactSqlError("Parser Error: syntax error")).toBe("Parser Error: syntax error");
  });

  it("does not leak the next literal after a contraction (apostrophe in prose)", () => {
    const out = redactSqlError("Could not convert string 'a' but it can't be x; value 'SECRET' bad");
    expect(out).not.toContain("SECRET");
    expect(out).toBe("Could not convert string '<redacted>' but it can't be x; value '<redacted>' bad");
  });

  it("handles a contraction before a literal", () => {
    const out = redactSqlError("It doesn't match: 'SECRET' bad");
    expect(out).toBe("It doesn't match: '<redacted>' bad");
  });

  it("handles a contraction after a literal", () => {
    const out = redactSqlError("value 'SECRET' can't be cast");
    expect(out).toBe("value '<redacted>' can't be cast");
  });

  it("redacts standalone long numbers but keeps short ones and quoted identifiers", () => {
    const out = redactSqlError('Out of range: 123456789 for column "col12345" at line 12', ["col12345"]);
    expect(out).toBe('Out of range: <num> for column "col12345" at line 12');
  });
});
