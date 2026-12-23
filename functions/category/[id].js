import { serveCatalogPage } from '../../scripts/catalog-public-seo.mjs';
export const onRequest = context => serveCatalogPage(context,'category');
