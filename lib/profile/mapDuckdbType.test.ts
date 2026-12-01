import { describe, expect, it } from "vitest";
import { mapDuckdbType } from "./profile";

describe("mapDuckdbType", () => {
  it.each([
    ["INTEGER", "number", true],
    ["BIGINT", "number", true],
    ["UTINYINT", "number", true],
    ["HUGEINT", "number", true],
    ["DOUBLE", "number", false],
    ["DECIMAL(18,3)", "number", false],
    ["VARCHAR", "string", false],
    ["BOOLEAN", "boolean", false],
    ["DATE", "date", false],
    ["TIMESTAMP", "date", false],
    ["TIMESTAMP WITH TIME ZONE", "date", false],
  ])("%s -> %s", (type, rawType, isInteger) => {
    expect(mapDuckdbType(type)).toEqual({ rawType, isInteger });
  });

  it.each([
    "STRUCT(name VARCHAR, age INTEGER)",
    "STRUCT(t TIMESTAMP)",
    "INTEGER[]",
    "VARCHAR[]",
    "MAP(VARCHAR, INTEGER)",
    "INTERVAL",
    "UNION(a INTEGER, b VARCHAR)",
  ])("%s is not number/date/string", (type) => {
    expect(mapDuckdbType(type).rawType).toBe("mixed");
  });
});
