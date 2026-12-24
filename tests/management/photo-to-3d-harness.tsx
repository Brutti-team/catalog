import { createRoot } from "react-dom/client";
import ProductImageTo3D from "../../src/components/ProductImageTo3D";
import type { ProductImage } from "../../src/lib/types";

// Exercise the retained generator against the intercepted API. The staff editor
// exposes file upload only, so route the generated file through its real picker.
export function mountPhotoGenerator(panel: HTMLElement, product: {
  id: string;
  name: string;
  images: ProductImage[];
}) {
  const picker = panel.querySelector<HTMLInputElement>('input[aria-label="Upload 3D model files"]');
  if (!picker) throw new Error("The editor must expose its 3D file picker.");
  const host = document.createElement("div");
  panel.prepend(host);
  const root = createRoot(host);
  root.render(<ProductImageTo3D
    productId={product.id}
    productName={product.name}
    photos={product.images}
    savedPhotoIds={product.images.map(photo => photo.id)}
    saved
    disabled={false}
    onGenerated={async file => {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      picker.files = transfer.files;
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    }}
  />);
}
