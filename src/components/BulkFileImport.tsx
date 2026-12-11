import { useState } from "react";
import { AlertTriangle, FileArchive, FileUp, LoaderCircle, ShieldCheck } from "lucide-react";
import Modal from "./Modal";
import CataloguePhotoImport from "./CataloguePhotoImport";
import { insertImportedDraft, loadImportProducts, validateProduct } from "../lib/catalog";
import type { Category } from "../lib/types";
import type { PhotoImportResult } from "../lib/catalogue-photo-import";
import { duplicateProduct, mapImportRecord, parseImportText, type ImportRow } from "../lib/bulk-file-import";
import "./catalogue-photo-import.css";

export default function BulkFileImport({ categories, onClose, onDone, onProductsDone }: {
  categories: readonly Category[];
  onClose: () => void;
  onDone: (result: PhotoImportResult) => Promise<void>;
  onProductsDone: () => Promise<void>;
}) {
  const [legacy, setLegacy] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [complete, setComplete] = useState(false);
  const ready = rows.filter(r => r.product && !r.problem && !r.duplicate);

  async function review() {
    if (busy || !files.length) return;
    setBusy(true); setRows([]); setNotice(""); setComplete(false);
    try {
      const seen = await loadImportProducts();
      const next: ImportRow[] = [];
      let count = 0;
      for (const file of files) {
        try {
          if (file.size > 5 * 1024 * 1024) throw new Error("File exceeds 5 MB.");
          const records = parseImportText(file.name, await file.text());
          if (!records.length) throw new Error("No product records found.");
          count += records.length;
          if (count > 200) throw new Error("Maximum 200 records per review. Split the files.");
          records.forEach((raw, i) => {
            const source = file.name + " #" + (i+1);
            try {
              const product = mapImportRecord(raw, categories);
              validateProduct(product);
              const duplicate = duplicateProduct(product, seen);
              next.push({ source, product, duplicate });
              if (!duplicate) seen.push(product);
            } catch (e) {
              next.push({ source, problem: e instanceof Error ? e.message : "Invalid record." });
            }
          });
        } catch (e) {
          next.push({ source: file.name, problem: e instanceof Error ? e.message : "Unable to read file." });
        }
      }
      setRows(next);
    } catch (e) { setNotice(e instanceof Error ? e.message : "Unable to load catalog."); }
    finally { setBusy(false); }
  }

  async function commit() {
    if (busy || !ready.length || complete) return;
    setBusy(true); setNotice("");
    let added = 0, skipped = 0, failed = 0;
    const results: ImportRow[] = [];
    try {
      for (const row of rows) {
        if (!row.product || row.problem || row.duplicate) { results.push(row); continue; }
        const product = row.product;
        try {
          // Re-read live staff catalog immediately before each write. Existing IDs are never reused.
          const duplicate = duplicateProduct(product, await loadImportProducts());
          if (duplicate) { skipped++; results.push({ ...row, duplicate }); continue; }
          if (await insertImportedDraft(product) === "duplicate-sku") {
            skipped++;
            results.push({ ...row, duplicate: product.sku + " was claimed by another save" });
            continue;
          }
          added++;
          results.push({ ...row, problem: "Saved as Draft" });
        } catch (e) {
          failed++;
          results.push({ ...row, problem: e instanceof Error ? e.message : "Save failed." });
        }
      }
      setRows(results); setComplete(true);
      setNotice(added + " imported as Draft · " + (skipped + rows.filter(r => r.duplicate).length) + " duplicates skipped · " + failed + " save failures.");
      try { await onProductsDone(); } catch { setNotice(n => n + " Refresh the Products page to verify saved records."); }
    } finally { setBusy(false); }
  }

  if (legacy) return <CataloguePhotoImport onClose={onClose} onDone={onDone} />;
  return <Modal title="Bulk import files" onClose={() => { if (!busy) onClose(); }}>
    <div className="catalog-bulk-upload">
      <div className="bulk-upload-intro">
        <span className="bulk-upload-symbol"><FileUp size={22} /></span>
        <div><h3>Review before importing</h3><p>Import structured JSON, CSV, Markdown or text into new Draft products. Existing products are never intentionally replaced.</p></div>
      </div>
      <label className="bulk-upload-file">
        <FileUp size={22} aria-hidden="true" />
        <span>{files.length ? files.length + " files selected" : "Choose product data files"}</span>
        <input type="file" multiple accept=".json,.csv,.md,.txt" disabled={busy} onChange={e => {
          setFiles(Array.from(e.target.files ?? [])); setRows([]); setComplete(false); setNotice("");
        }} />
      </label>
      <p>Required: Name, SKU (Product ID), Category (existing category name or ID). Optional: Description, Materials, Width, Depth, Height (cm), Price (RM). JSON arrays or products arrays; CSV headers; Markdown/text Key: Value lines with --- between products. Other fields and media are not imported.</p>
      <div className="bulk-upload-safe"><ShieldCheck size={16}/><span>Exact SKU and matching name checks include all available product statuses and the current batch. Matches are skipped for manual review; no overwrite or automatic publish.</span></div>
      <button type="button" className="button secondary" disabled={busy} onClick={() => setLegacy(true)}><FileArchive size={16}/> Original Brutti photo ZIP importer</button>
      <p>PDF, Excel, Word, individual image files and arbitrary ZIP packages require separate import handlers and are not supported here yet.</p>
      {notice && <p role="status">{notice}</p>}
      {rows.length > 0 && <div aria-live="polite">
        <p><strong>{ready.length} ready · {rows.filter(r=>r.duplicate).length} duplicates · {rows.filter(r=>r.problem && r.problem !== "Saved as Draft").length} invalid or failed</strong></p>
        <div style={{ maxHeight: 320, overflow: "auto" }}>
          {rows.map((row,i)=><div key={i} style={{ padding: "8px 0", borderBottom: "1px solid currentColor" }}>
            <strong>{row.product ? row.product.name + " · " + row.product.sku : row.source}</strong>
            <p>{row.source}</p>
            {row.duplicate ? <p role="status"><AlertTriangle size={14}/> Duplicate detected: {row.duplicate}. Skipped.</p> : row.problem ? <p>{row.problem}</p> : <p>New Draft · {row.product?.price == null ? "No price" : "RM " + row.product.price}</p>}
          </div>)}
        </div>
      </div>}
      <div className="bulk-upload-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Close</button>
        <button type="button" className="button secondary" disabled={busy || !files.length} onClick={() => void review()}>{busy && <LoaderCircle size={16}/>} Review files</button>
        <button type="button" className="button primary" disabled={busy || complete || !ready.length} onClick={() => void commit()}>Import {ready.length} drafts</button>
      </div>
    </div>
  </Modal>;
}
