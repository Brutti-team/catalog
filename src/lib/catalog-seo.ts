export const catalogHomeTitle = "Brutti Catalog | Custom Furniture in Sabah";
export const catalogHomeDescription = "Explore custom furniture, kiosks, cabinetry and commercial interior solutions crafted by Brutti in Sabah. Browse our collection and enquire directly.";

/** Keep public product metadata descriptive and branded without exposing draft products. */
export function catalogPageMetadata(item?: { name: string; description?: string | null }) {
  if (!item) return { title: catalogHomeTitle, description: catalogHomeDescription };
  return {
    title: item.name + " | Brutti Catalog",
    description: (item.description || item.name + " by Brutti").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160),
  };
}

export function catalogCategoryMetadata(item: { name: string; description?: string | null }) {
  return { title: item.name + " | Brutti Catalog", description: (item.description || "Browse " + item.name + " by Brutti in Sabah.").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,160) };
}
