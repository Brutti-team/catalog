import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { catalogHomeTitle, catalogHomeDescription, catalogPageMetadata, catalogCategoryMetadata } from "../src/lib/catalog-seo";

it("uses the same Brutti Catalog branding in the initial HTML and runtime metadata", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  expect(html).toContain("<title>" + catalogHomeTitle + "</title>");
  expect(html).toContain('name="description" content="' + catalogHomeDescription + '"');
  expect(catalogPageMetadata()).toEqual({ title: catalogHomeTitle, description: catalogHomeDescription });
  expect(html).not.toContain("Benua Brutti");
});

it("uses the product name and Brutti Catalog as the title and sanitises descriptions", () => {
  expect(catalogPageMetadata({ name: "Oak Table", description: "<p>Handcrafted  table</p>" })).toEqual({ title: "Oak Table | Brutti Catalog", description: "Handcrafted table" });
  expect(catalogPageMetadata({ name: "Oak Table" }).description).toBe("Oak Table by Brutti");
  expect(catalogPageMetadata({ name: "Oak Table", description: "a".repeat(200) }).description).toHaveLength(160);
});

it("describes the exact catalog category without changing its name or content",()=>{
 expect(catalogCategoryMetadata({name:"Racks & Shelves",description:"Storage solutions"})).toEqual({title:"Racks & Shelves | Brutti Catalog",description:"Storage solutions"});
});
