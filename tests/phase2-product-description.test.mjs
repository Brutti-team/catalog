import test from 'node:test';
import assert from 'node:assert/strict';
import { publicProductDescription } from '../src/lib/public-description.mjs';
import { productPage } from '../scripts/catalog-public-seo.mjs';
const cat={id:'30000000-0000-4000-8000-000000000001',name:'Racks & Shelves'};
const base={id:'30000000-0000-4000-8000-000000000004',status:'published',name:'Rack',category_id:cat.id,materials:'**Material:** Solid Pine Wood\n**Finishing:** Satin',description:'',availability:'made-to-order'};
test('fills a missing description solely from actual provided catalog values',()=>{
 const text=publicProductDescription(base,cat.name);
 assert.match(text,/Rack is part of the Brutti Racks & Shelves collection/);
 assert.match(text,/Made to order/);assert.match(text,/Solid Pine Wood; Finishing: Satin/);
 assert.doesNotMatch(text,/\*\*|==|durability|delivery|guarantee/);assert.equal(base.description,'');
});
test('retains the original short description and preserves full descriptions',()=>{
 assert.ok(publicProductDescription({...base,description:'Open Shelving Box'},cat.name).startsWith('Open Shelving Box.'));
 const long='A'.repeat(125);assert.equal(publicProductDescription({...base,description:long},cat.name),long);
 assert.equal(publicProductDescription({name:'Shelf'}),'Shelf by Brutti');
});
test('server body, rendered schema and generated description agree; drafts stay hidden',()=>{
 const page=productPage(base,cat),summary=publicProductDescription(base,cat.name);
 assert.equal(page.schema['@graph'][0].description,summary);
 assert.ok(page.description.length>10);assert.match(page.body,/Solid Pine Wood/);
 assert.equal(productPage({...base,status:'draft'},cat),null);
});
