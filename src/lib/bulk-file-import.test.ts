import { describe, expect, it } from "vitest";
import { duplicateProduct, mapImportRecord, parseImportText } from "./bulk-file-import";
const categories = [{ id: "chairs", name: "Chairs", description: "" }];
const raw = { name: "Oak Chair", sku: "C-001", category: "Chairs", price: 100 };
describe("bulk file import", () => {
  it("reads JSON and quoted CSV without reusing imported product ids or publishing", () => {
    const [entry] = parseImportText("products.json", JSON.stringify({ products: [{ ...raw, id: "existing", status: "published" }] }));
    const product = mapImportRecord(entry, categories);
    expect(product.id).not.toBe("existing");
    expect(product.status).toBe("draft");
    expect(product.images).toEqual([]);
    expect(parseImportText("products.csv", 'name,sku,category\r\n"Chair, Oak",C-002,Chairs')[0].name).toBe("Chair, Oak");
  });
  it("reads explicit Markdown and text records, never guesses prose", () => {
    expect(parseImportText("products.md", "Name: Chair\nSKU: C-1\nCategory: Chairs\n---\nName: Desk\nSKU: D-1\nCategory: Chairs")).toHaveLength(2);
    expect(() => parseImportText("products.md", "A beautiful chair")).toThrow();
    expect(() => parseImportText("products.pdf", "anything")).toThrow();
  });
  it("detects normalized duplicate SKU or name across product statuses", () => {
    const product = mapImportRecord(raw, categories);
    expect(duplicateProduct({ ...product, name: "Other", sku: " c-001 " }, [{ ...product, status: "archived" }])).toContain("archived");
    expect(duplicateProduct({ ...product, name: " OAK  CHAIR ", sku: "C-002" }, [product])).toContain("C-001");
    expect(duplicateProduct({ ...product, name: "Different", sku: "C-003" }, [product])).toBeUndefined();
  });
  it("canonicalizes imported SKUs before persistence and preserves unknown measurements", () => {
    const product = mapImportRecord({ ...raw, sku: "  ｃ　 ００１ ", width: " ", price: " " }, categories);
    expect(product).toMatchObject({ sku: "C 001", width: 0, price: null });
    expect(duplicateProduct(product, [mapImportRecord({ ...raw, name: "Oak Bench", sku: "C 001" }, categories)])).toContain("Oak Bench");
  });

  it("rejects absent identifiers and unknown categories", () => {
    expect(() => mapImportRecord({ ...raw, sku: "" }, categories)).toThrow();
    expect(() => mapImportRecord({ ...raw, category: "Unknown" }, categories)).toThrow();
  });
});
