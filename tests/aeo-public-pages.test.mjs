import test from 'node:test';
import assert from 'node:assert/strict';
import { productPage,categoryPage,homePage,renderPage,serveCatalogPage } from '../scripts/catalog-public-seo.mjs';
import { onRequest as robots } from '../functions/robots.txt.js';
const id='30000000-0000-4000-8000-000000000004';
const catId='30000000-0000-4000-8000-000000000001';
const origin='https://catalog.brutti.my';
const category={id:catId,name:'Racks & Shelves',description:'Storage furniture'};
const base={id,name:'Example shelf',sku:'S-01',status:'published',description:'Example only',materials:'Wood',category_id:catId,price:280,price_basis:'starting-from',availability:'made-to-order',width:100,images:[{url:'https://catalog.brutti.my/images/shelf.webp',alt:'Shelf'}]};
const template='<html><head><title>Catalog</title><meta name="description" content="Catalog"/></head><body><div id="root"></div></body></html>';
test('public product schema uses only actual values and preserves starting prices',()=>{
 const page=productPage(base,category),schema=page.schema['@graph'][0];
 assert.equal(schema['@type'],'Product'); assert.equal(schema.offers.price,undefined);
 assert.equal(schema.offers.priceSpecification.minPrice,280);assert.equal(schema.offers.priceCurrency,'MYR');
 assert.equal(schema.offers.availability,'https://schema.org/PreOrder');assert.equal(schema.width.value,100);
 assert.match(page.body,/Starting from RM 280/);assert.match(page.body,/Width: 100 cm/);assert.match(page.body,/\/category\//);
 assert.equal(productPage({...base,price_basis:'fixed'},category).schema['@graph'][0].offers.price,undefined);
 assert.equal(productPage({...base,price_basis:'fixed'},category).schema['@graph'][0].offers.priceSpecification.minPrice,280);
 assert.match(productPage({...base,price_basis:'fixed'},category).body,/Starting from RM 280/);
 assert.equal(productPage({...base,price:null},category).schema['@graph'][0].offers,undefined);
 assert.equal(productPage({...base,status:'draft'},category),null);
});
test('category links only published items in that exact category; no fabricated data',()=>{
 const page=categoryPage(category,[base,{...base,id:'30000000-0000-4000-8000-000000000002',name:'Private item',status:'draft'}, {...base,category_id:'other',name:'Other item'}]);
 assert.match(page.body,/Example shelf/);assert.doesNotMatch(page.body,/Private item|Other item/);
 assert.equal(page.schema['@graph'][0].mainEntity.numberOfItems,1);
 assert.equal(categoryPage(category,[]).noindex,true);
});
test('HTML escapes untrusted product names, metadata, image URLs and inline JSON',()=>{
 const page=productPage({...base,name:'</script><img src=x onerror=alert(1)>',images:[{url:'javascript:alert(1)'}]},category);
 const html=renderPage(template,page);
 assert.doesNotMatch(html,/<img src=x onerror=alert\(1\)>|javascript:alert/);
 assert.match(html,/&lt;\/script&gt;/);assert.equal((html.match(/<script /g)||[]).length,1);
 assert.match(html,/\\u003c\/script\\u003e/);assert.match(html,/rel="canonical"/);
});
test('server uses public GET data, filters published records and returns complete HTML',async()=>{
 const calls=[];
 const context={request:new Request(origin+'/product/'+id),params:{id},env:{ASSETS:{fetch:async()=>new Response(template,{status:200})}},next:()=>new Response('static')};
 const fetcher=async(url,opts)=>{calls.push([url,opts]);return Response.json(url.pathname.endsWith('/products')?[base]:[category]);};
 const response=await serveCatalogPage(context,'product',fetcher);
 assert.equal(response.status,200);const body=await response.text();assert.match(body,/Example shelf/);assert.match(body,/application\/ld\+json/);assert.match(body,/rel="canonical"/);
 assert.equal(calls[0][0].searchParams.get('status'),'eq.published');assert.equal(calls[0][0].searchParams.get('id'),'eq.'+id);
 assert.equal(calls[0][1].method,undefined);assert.equal(calls[0][1].headers.Authorization,undefined);
 assert.equal(response.headers.get('Cache-Control'),'no-store');
 const gone=await serveCatalogPage(context,'product',async()=>Response.json([{...base,status:'archived'}]));
 assert.equal(gone.status,404);assert.match(gone.headers.get('X-Robots-Tag'),/noindex/);assert.doesNotMatch(await gone.text(),/Example shelf/);
 const down=await serveCatalogPage(context,'product',async()=>new Response('error',{status:503}));
 assert.equal(down.status,503);assert.match(await down.text(),/id="root"/);
 const admin=await serveCatalogPage({...context,request:new Request('https://admincatalog.brutti.my/product/'+id)},'product',()=>{throw Error('Admin must not fetch data')});
 assert.equal(await admin.text(),'static');
});
test('category request is publicly indexed only when it has published products',async()=>{
 const context={request:new Request(origin+'/category/'+catId),params:{id:catId},env:{ASSETS:{fetch:async()=>new Response(template)}},next:()=>new Response('static')};
 const fetcher=async url=>Response.json(url.pathname.endsWith('/categories')?[category]:[base]);
 const r=await serveCatalogPage(context,'category',fetcher);
 assert.equal(r.status,200);assert.match(await r.text(),/Racks &amp; Shelves/);
});
test('public and admin robots keep distinct index policies',async()=>{
 const pub=robots({request:new Request(origin+'/robots.txt')});assert.match(await pub.text(),/OAI-SearchBot/);
 const admin=robots({request:new Request('https://admincatalog.brutti.my/robots.txt')});assert.equal(admin.headers.get('X-Robots-Tag'),'noindex');assert.doesNotMatch(await admin.text(),/Sitemap/);
});

test('root first-response directory links published categories and products only',async()=>{
 const draft={...base,id:'30000000-0000-4000-8000-000000000002',status:'draft',name:'Private draft'};
 const empty={id:'30000000-0000-4000-8000-000000000003',name:'Empty category'};
 const page=homePage([category,empty],[base,draft]);
 assert.match(page.body,/Brutti Catalog/);assert.match(page.body,/Example shelf/);
 assert.doesNotMatch(page.body,/Private draft|Empty category/);
 assert.match(page.body,new RegExp('/category/'+catId));
 assert.equal(page.schema['@graph'][0].mainEntity.numberOfItems,1);
 assert.equal(page.schema['@graph'][0].publisher['@id'],'https://brutti.my/#organization');
 const calls=[];
 const context={request:new Request(origin+'/'),env:{ASSETS:{fetch:async()=>new Response(template)}},next:()=>new Response('static')};
 const r=await serveCatalogPage(context,'home',async url=>{calls.push(url);return Response.json(url.pathname.endsWith('/categories')?[category,empty]:[base,draft]);});
 assert.equal(r.status,200);assert.match(await r.text(),/Example shelf/);
 assert.equal(calls.find(url=>url.pathname.endsWith('/products')).searchParams.get('status'),'eq.published');
 const admin=await serveCatalogPage({...context,request:new Request('https://admincatalog.brutti.my/')},'home',()=>{throw Error('no public lookup');});
 assert.equal(await admin.text(),'static');
 const auth=await serveCatalogPage({...context,request:new Request(origin+'/?auth=invite')},'home',()=>{throw Error('no callback lookup');});
 assert.equal(await auth.text(),'static');
 const down=await serveCatalogPage(context,'home',async()=>new Response('offline',{status:503}));
 assert.equal(down.status,503);
});
test('public custom specifications preserve source values and section context without staff notes',()=>{
 const page=productPage({...base,specifications:[{name:'Drawers',kind:'section'},{name:'Width',kind:'measurement',value:'25 cm',quantity:2,description:'Staff-only note'},{name:'Empty',value:''},{name:'Finishing',value:'Satin'}]},category);
 assert.match(page.body,/Drawers — Width/);assert.match(page.body,/25 cm · 2 pcs/);assert.doesNotMatch(page.body,/Staff-only note|Empty/);
 assert.deepEqual(page.schema['@graph'][0].additionalProperty,[{'@type':'PropertyValue',name:'Drawers — Width',value:'25 cm · 2 pcs'},{'@type':'PropertyValue',name:'Drawers — Finishing',value:'Satin'}]);
});
