import { describe, expect, it } from "vitest";
import { balancedLines } from "../../src/lib/accounting/post";

describe("double entry (application-enforced on MariaDB)", () => {
  it("accepts debits equal to credits over two or more lines, dropping empty lines", () => {
    expect(balancedLines([{ code: "1010", debit: 500 }, { code: "4100", credit: 500 }, { code: "1000" }], "test")).toHaveLength(2);
  });
  it("refuses an unbalanced entry", () => {
    expect(() => balancedLines([{ code: "1010", debit: 500 }, { code: "4100", credit: 400 }], "test")).toThrow(/not balanced/);
  });
  it("refuses a single line or a zero entry", () => {
    expect(() => balancedLines([{ code: "1000", debit: 10 }], "test")).toThrow(/not balanced/);
    expect(() => balancedLines([{ code: "1000", debit: 0 }, { code: "1010", credit: 0 }], "test")).toThrow(/not balanced/);
  });
});
