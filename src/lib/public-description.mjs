/** Derive readable public copy from the existing public record only.
 * Never write back to the database or infer dimensions, features or use cases.
 */
export function descriptionText(value) {
  return String(value ?? '').replace(/<[^>]*>/g, ' ')
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g, entity => ({'&nbsp;':' ','&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"}[entity]))
    .replace(/\*{2,}|={2,}/g, '').replace(/\s+/g, ' ').trim();
}
const availabilityText = { available: 'Ready stock', 'made-to-order': 'Made to order', unavailable: 'Unavailable' };
const sentence = value => /[.!?]$/.test(value) ? value : value + '.';
export function publicProductDescription(item, categoryName) {
  const original = descriptionText(item.description);
  if (original.length >= 100) return original;
  const category = descriptionText(categoryName);
  const name = String(item.name ?? '').trim();
  // Avoid adding generic filler to products with no other confirmed details.
  const availability = availabilityText[item.availability];
  const materials = String(item.materials ?? '').split(/\r?\n/).map(descriptionText).filter(line=>line&&!/\bmattress\b|\bwe suggest\b|\boption available\b/i.test(line));
  const materialText = materials.join('; ');
  if (!category && !availability && !materialText) return original || name + ' by Brutti';
  const parts = [];
  if (original) parts.push(sentence(original));
  if (category) parts.push(sentence((original ? 'Part of' : name + ' is part of') + ' the Brutti ' + category + ' collection'));
  else if (!original) parts.push(sentence(name + ' by Brutti'));
  if (availability) parts.push(sentence(availability));
  // Use the complete listed specification or link to details, never truncate an assertion mid-value.
  if (materialText) {
    if (materialText.length <= 260) parts.push(sentence('Listed materials and details: ' + materialText));
    else parts.push('See the listed material and finish specifications below.');
  }
  return parts.join(' ');
}
