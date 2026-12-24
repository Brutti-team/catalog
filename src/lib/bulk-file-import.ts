import type { Category, Product } from "./types";

export const normalizeImportKey = (value: string) => canonicalImportText(value).toLowerCase();
const canonicalImportText = (value: string) => value.normalize("NFKC").trim().replace(/\s+/g, " ");
const fieldKey = (value: string) => normalizeImportKey(value).replace(/[ _-]/g, "");
type Raw = Record<string, unknown>;
export type ImportRow = { source: string; product?: Product; problem?: string; duplicate?: string };
const object = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);

function parseCsv(input: string): Raw[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, closed = false;
  const endCell = () => { row.push(cell); cell = ""; closed = false; };
  const endRow = () => { endCell(); if (row.some(v => v.trim())) rows.push(row); row = []; };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') { quoted = false; closed = true; }
      else cell += ch;
    } else if (ch === '"' && !cell && !closed) quoted = true;
    else if (ch === ",") endCell();
    else if (ch === "\r" || ch === "\n") { if (ch === "\r" && input[i+1] === "\n") i++; endRow(); }
    else if (closed || ch === '"') throw new Error("Invalid CSV quoting.");
    else cell += ch;
  }
  if (quoted) throw new Error("Unclosed CSV quote.");
  if (cell || row.length || closed) endRow();
  const header = rows.shift();
  if (!header || new Set(header.map(fieldKey)).size !== header.length || header.some(v => !v.trim())) throw new Error("CSV needs unique column headings.");
  return rows.map((v, i) => {
    if (v.length !== header.length) throw new Error("CSV row " + (i + 2) + " has the wrong number of columns.");
    return Object.fromEntries(header.map((h,j) => [h,v[j]]));
  });
}

export function parseImportText(filename: string, content: string): Raw[] {
  const ext = filename.split(".").pop()?.toLowerCase();
  const text = content.replace(/^\uFEFF/, "");
  if (ext === "json") {
    const value: unknown = JSON.parse(text);
    const records = Array.isArray(value) ? value : object(value) && Array.isArray(value.products) ? value.products : [value];
    if (!records.every(object)) throw new Error("JSON must contain product objects.");
    return records;
  }
  if (ext === "csv") return parseCsv(text);
  if (ext === "md" || ext === "txt") {
    // Explicit key:value records separated by a horizontal rule. Never guess fields from prose.
    return text.split(/^\s*---\s*$/m).filter(v => v.trim()).map(block => {
      const fields: Raw = {};
      for (const line of block.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const match = line.match(/^\s*(?:[-*]\s+)?(?:\*\*)?([\w -]+?)(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.*)$/);
        if (!match) throw new Error("Markdown/text requires explicit Key: Value lines and --- between products.");
        const key = fieldKey(match[1]);
        if (Object.hasOwn(fields,key)) throw new Error("Repeated field: " + match[1]);
        fields[key] = match[2];
      }
      return fields;
    });
  }
  throw new Error("This format is not yet supported for structured product import.");
}

export function duplicateProduct(product: Product, existing: readonly Pick<Product, "name" | "sku" | "status">[]): string | undefined {
  const sku = normalizeImportKey(product.sku), name = normalizeImportKey(product.name);
  const hit = existing.find(p => normalizeImportKey(p.sku) === sku || normalizeImportKey(p.name) === name);
  return hit ? hit.name + " (" + hit.sku + ") — " + hit.status : undefined;
}

export function mapImportRecord(raw: Raw, categories: readonly Category[]): Product {
  const row = new Map<string, unknown>();
  for (const [key,value] of Object.entries(raw)) {
    const normalized = fieldKey(key);
    if (row.has(normalized)) throw new Error("Repeated field: " + key);
    row.set(normalized,value);
  }
  const read = (...keys: string[]) => keys.map(k=>row.get(k)).find(v=>v !== undefined && v !== null && v !== "");
  const str = (...keys: string[]) => {
    const v = read(...keys);
    if (v === undefined) return "";
    if (typeof v !== "string" && typeof v !== "number") throw new Error("Invalid " + keys[0]);
    return String(v).trim();
  };
  const number = (...keys: string[]) => {
    const v = read(...keys);
    if (v === undefined || (typeof v === "string" && !v.trim())) return null;
    if (typeof v !== "number" && typeof v !== "string") throw new Error("Invalid " + keys[0]);
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error("Invalid " + keys[0]);
    return n;
  };
  const name = str("name","productname"), sku = canonicalImportText(str("sku","productid")).toUpperCase();
  if (!name || !sku) throw new Error("Product name and SKU/Product ID are required.");
  const category = str("categoryid","category");
  const matches = categories.filter(c=>normalizeImportKey(c.id)===normalizeImportKey(category) || normalizeImportKey(c.name)===normalizeImportKey(category));
  if (matches.length !== 1) throw new Error("Choose an existing category in the source file: " + (category || "(missing)"));
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), name, sku, categoryId: matches[0].id, description: str("description"), materials: str("materials","material"), width: number("width") ?? 0, depth: number("depth") ?? 0, height: number("height") ?? 0, price: number("price"), status: "draft", availability: "available", featured: false, images: [], createdAt: now, updatedAt: now };
}
