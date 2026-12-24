import { PROJECT_URL } from './backend-config.mjs';
import { publicProductDescription } from '../src/lib/public-description.mjs';
import { PUBLIC_BROWSER_KEY } from './cloudflare-config.mjs';

export const origin = 'https://catalog.brutti.my';
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const brand = 'Brutti™ Sdn Bhd';
const organization = 'https://brutti.my/#organization';
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export const plain = value => String(value ?? '').replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g, entity => ({'&nbsp;':' ','&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"}[entity])).replace(/\s+/g, ' ').trim();
const scriptJson = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
const validPrice = product => product.price !== null && product.price !== undefined && product.price !== '' && Number.isFinite(Number(product.price)) && Number(product.price) >= 0;
export const productUrl = id => origin + '/product/' + encodeURIComponent(id);
export const categoryUrl = id => origin + '/category/' + encodeURIComponent(id);
const publicProduct = item => item && uuid.test(item.id) && item.status === 'published' && typeof item.name === 'string' && item.name.trim();
const publicCategory = item => item && uuid.test(item.id) && typeof item.name === 'string' && item.name.trim();
const imageUrl = value => {
  try {
    const url = new URL(value, origin);
    return typeof value === 'string' && value.trim() && url.protocol === 'https:' && !url.username && !url.password && !url.pathname.endsWith('/placeholder.svg') ? url.href : null;
  } catch { return null; }
};
const productImages = row => (Array.isArray(row.images) ? row.images : []).map(item => ({url:imageUrl(item?.url),alt:plain(item?.alt)})).filter(item=>item.url);
const availability = {available:'InStock','made-to-order':'PreOrder',unavailable:'OutOfStock'};
const availabilityText = {available:'Ready Stock','made-to-order':'Pre-order',unavailable:'Unavailable'};
function priceText(row) {
  if (!validPrice(row)) return 'On enquiry';
  return 'Starting from RM ' + new Intl.NumberFormat('en-MY',{maximumFractionDigits:2}).format(Number(row.price));
}
function productSchema(row, category) {
  const url = productUrl(row.id);
  const schema = {'@type':'Product','@id':url+'#product',name:row.name,url,brand:{'@type':'Brand',name:'Brutti'}};
  const description = publicProductDescription(row, category?.name);
  const materials = plain(row.materials);
  const images = productImages(row).map(image=>image.url);
  if (description) schema.description=description;
  if (materials) schema.material=materials;
  if (row.sku) schema.sku=plain(row.sku);
  for (const field of ['width','depth','height']) if (Number.isFinite(Number(row[field])) && Number(row[field])>0) schema[field]={'@type':'QuantitativeValue',value:Number(row[field]),unitCode:'CMT'};
  if (images.length) schema.image=images;
  if (category) schema.category=category.name;
  const specs=publicSpecifications(row.specifications);
  if (specs.length) schema.additionalProperty=specs.map(spec=>({'@type':'PropertyValue',...spec}));
  if (validPrice(row)) {
    const offer = {'@type':'Offer',url,priceCurrency:'MYR',seller:{'@id':organization}};
    if (availability[row.availability]) offer.availability='https://schema.org/'+availability[row.availability];
    // A starting quotation is not a promise of a fixed purchase price.
    offer.priceSpecification={'@type':'PriceSpecification',minPrice:Number(row.price),priceCurrency:'MYR'};
    schema.offers=offer;
  }
  return schema;
}
function breadcrumbs(items, url) {
  return {'@type':'BreadcrumbList','@id':url+'#breadcrumbs',itemListElement:items.map(([name,item],i)=>({'@type':'ListItem',position:i+1,name,item}))};
}
function breadcrumbHtml(items) {
  return '<nav aria-label="Breadcrumb">'+items.map(([name,url])=>'<a href="'+escapeHtml(url)+'">'+escapeHtml(name)+'</a>').join(' / ')+'</nav>';
}
const footer = '<p><a href="https://brutti.my/">Main website</a> · <a href="https://brutti.my/faq/">Frequently asked questions</a> · <a href="https://brutti.my/guides/">Furniture guides</a> · <a href="https://brutti.my/contact/">Contact Brutti</a></p>';
const wrap = html => '<main class="catalog-first-response" data-brutti-aeo-phase="2" style="box-sizing:border-box;max-width:1000px;margin:auto;padding:24px;font:16px/1.65 system-ui,sans-serif;color:#233e31;overflow-wrap:anywhere">'+html+footer+'</main>';
const descriptionFor = (description,fallback) => (plain(description)||fallback).slice(0,160);
const homeTitle = 'Brutti Catalog | Custom Furniture in Sabah';
const homeDescription = 'Explore custom furniture, kiosks, cabinetry and commercial interior solutions crafted by Brutti in Sabah. Browse our collection and enquire directly.';
/** The public product directory is built from the same published records as the app.
 * Keep the first response modest: all nonempty categories link to their full product list. */
export function homePage(categories, rows) {
  const categoryIds=new Set(rows.filter(publicProduct).map(row=>row.category_id));
  const visible=categories.filter(cat=>publicCategory(cat)&&categoryIds.has(cat.id));
  const links=visible.map(cat=>'<li><a href="'+escapeHtml(categoryUrl(cat.id))+'">'+escapeHtml(cat.name)+'</a></li>').join('');
  const products=rows.filter(publicProduct).slice(0,24);
  const productLinks=products.map(row=>'<li><a href="'+escapeHtml(productUrl(row.id))+'">'+escapeHtml(row.name)+'</a> — '+escapeHtml(priceText(row))+'</li>').join('');
  const url=origin+'/';
  const schema={'@context':'https://schema.org','@graph':[{'@type':'CollectionPage','@id':url+'#catalog',url,name:homeTitle,description:homeDescription,about:{'@id':organization},publisher:{'@id':organization},mainEntity:{'@type':'ItemList',numberOfItems:visible.length,itemListElement:visible.map((cat,i)=>({'@type':'ListItem',position:i+1,name:cat.name,url:categoryUrl(cat.id)}))}}]};
  return {url,title:homeTitle,description:homeDescription,schema,body:wrap('<h1>Brutti Catalog</h1><p>'+escapeHtml(homeDescription)+'</p>'+(links?'<h2>Furniture collections</h2><ul>'+links+'</ul>':'')+(productLinks?'<h2>Published product examples</h2><ul>'+productLinks+'</ul>':'<p>No published products currently listed.</p>'))};
}
/** Only specifications already displayed in the public product detail.
 * Keep section context, stored units and quantities; never publish staff notes. */
export function publicSpecifications(value) {
  if (!Array.isArray(value)) return [];
  let section='';
  const result=[];
  for (const row of value) {
    if (!row || typeof row.name!=='string') continue;
    const name=plain(row.name);
    if (row.kind==='section') { section=name; continue; }
    const quantity=Number.isInteger(row.quantity)&&row.quantity>0 ? row.quantity+' pcs' : '';
    const detail=[typeof row.value==='string'?plain(row.value):'',quantity].filter(Boolean).join(' · ');
    if (name&&detail) result.push({name:section?section+' — '+name:name,value:detail});
  }
  return result;
}
export function productPage(row, category) {
  if (!publicProduct(row)) return null;
  category = publicCategory(category) && category.id === row.category_id ? category : null;
  const url = productUrl(row.id);
  const crumbs = [['Brutti Catalog',origin+'/'],...(category?[[category.name,categoryUrl(category.id)]]:[]),[row.name,url]];
  const description = publicProductDescription(row, category?.name);
  const materials = plain(row.materials);
  const images = productImages(row);
  const schema = productSchema(row,category);
  const specs=publicSpecifications(row.specifications);
  const dimensions=['width','depth','height'].filter(field=>Number.isFinite(Number(row[field]))&&Number(row[field])>0).map(field=>field[0].toUpperCase()+field.slice(1)+': '+Number(row[field])+' cm');
  const body = breadcrumbHtml(crumbs)+'<h1>'+escapeHtml(row.name)+'</h1>'+
    (images[0]?'<img src="'+escapeHtml(images[0].url)+'" alt="'+escapeHtml(images[0].alt||row.name)+'" style="max-width:100%;max-height:420px;object-fit:contain" decoding="async">':'')+
    (row.sku?'<p>Product reference: '+escapeHtml(row.sku)+'</p>':'')+
    (description?'<p>'+escapeHtml(description)+'</p>':'')+
    (dimensions.length?'<h2>Dimensions</h2><p>'+escapeHtml(dimensions.join(' · '))+'</p>':'')+
    (materials?'<h2>Materials</h2><p>'+escapeHtml(materials)+'</p>':'')+
    (specs.length?'<h2>Specifications</h2><dl>'+specs.map(spec=>'<dt>'+escapeHtml(spec.name)+'</dt><dd>'+escapeHtml(spec.value)+'</dd>').join('')+'</dl>':'')+
    '<p>'+escapeHtml(priceText(row))+(availabilityText[row.availability]?' · '+availabilityText[row.availability]:'')+'</p>'+
    '<p><a href="https://wa.me/601136043432">Enquire on WhatsApp</a></p>';
  return {url,title:row.name+' | Brutti Catalog',description:descriptionFor(description,row.name+' by Brutti'),image:images[0]?.url,schema:{'@context':'https://schema.org','@graph':[schema,breadcrumbs(crumbs,url)]},body:wrap(body)};
}
export function categoryPage(category, rows) {
  if (!publicCategory(category)) return null;
  const products = rows.filter(item=>publicProduct(item)&&item.category_id===category.id);
  const url = categoryUrl(category.id);
  const crumbs = [['Brutti Catalog',origin+'/'],[category.name,url]];
  const description = plain(category.description);
  const items=products.map((row,i)=>({'@type':'ListItem',position:i+1,url:productUrl(row.id),name:row.name}));
  const list = products.length ? '<ul>'+products.map(row=>'<li><a href="'+escapeHtml(productUrl(row.id))+'">'+escapeHtml(row.name)+'</a> — '+escapeHtml(priceText(row))+'</li>').join('')+'</ul>' : '<p>No published products in this category yet.</p>';
  return {url,title:category.name+' | Brutti Catalog',description:descriptionFor(description,'Browse '+category.name+' by Brutti in Sabah.'),noindex:!products.length,schema:{'@context':'https://schema.org','@graph':[{'@type':'CollectionPage','@id':url+'#category',url,name:category.name,...(description?{description}:{}),mainEntity:{'@type':'ItemList',numberOfItems:items.length,itemListElement:items}},breadcrumbs(crumbs,url)]},body:wrap(breadcrumbHtml(crumbs)+'<h1>'+escapeHtml(category.name)+'</h1>'+(description?'<p>'+escapeHtml(description)+'</p>':'')+list+'<p><a href="'+origin+'/">Browse all products</a></p>')};
}
export function renderPage(template, page) {
  if (!/<div id="root"><\/div>/.test(template)) throw new Error('Catalog root missing');
  const tags = '<link rel="canonical" href="'+escapeHtml(page.url)+'" data-catalog-edge-seo>'+
    '<meta name="robots" content="'+(page.noindex?'noindex, follow':'index, follow')+'" data-catalog-edge-seo>'+
    '<meta property="og:type" content="website" data-catalog-edge-seo><meta property="og:title" content="'+escapeHtml(page.title)+'" data-catalog-edge-seo>'+
    '<meta property="og:description" content="'+escapeHtml(page.description)+'" data-catalog-edge-seo><meta property="og:url" content="'+escapeHtml(page.url)+'" data-catalog-edge-seo>'+
    (page.image?'<meta property="og:image" content="'+escapeHtml(page.image)+'" data-catalog-edge-seo>':'')+
    (page.schema?'<script type="application/ld+json" data-catalog-edge-seo>'+scriptJson(page.schema)+'</script>':'');
  return template.replace(/<title>[^<]*<\/title>/i,()=>'<title>'+escapeHtml(page.title)+'</title>')
    .replace(/<meta name="description" content="[^"]*"\s*\/?>/i,()=>'<meta name="description" content="'+escapeHtml(page.description)+'">')
    .replace('</head>',()=>tags+'</head>').replace('<div id="root"></div>',()=>'<div id="root">'+page.body+'</div>');
}
async function fetchRows(table, params, fetcher, limit=500) {
  if (!['products','categories'].includes(table)) throw new Error('Invalid data table');
  const url=new URL(PROJECT_URL+'/rest/v1/'+table);
  const query=new URLSearchParams(params);
  query.set('limit',String(limit));
  url.search=query.toString();
  const response=await fetcher(url,{headers:{apikey:PUBLIC_BROWSER_KEY,Accept:'application/json'},signal:AbortSignal.timeout(7000)});
  if (!response.ok) throw new Error('Published catalog unavailable');
  const data=await response.json();
  if (!Array.isArray(data)||data.length>limit) throw new Error('Invalid catalog response');
  return data;
}
const productSelect='id,name,sku,category_id,description,materials,price,status,availability,images,width,depth,height,specifications';
const categorySelect='id,name,description';
async function allPublishedProducts(fetcher,id) {
  const rows=[];
  for(let offset=0;offset<49000;offset+=500){
    const batch=await fetchRows('products',{select:'id,name,category_id,price,status',status:'eq.published',...(id?{category_id:'eq.'+id}:{}),order:'id.asc',offset},fetcher);
    rows.push(...batch);
    if(batch.length<500)return rows;
  }
  throw new Error('Product pagination limit');
}
async function allCategories(fetcher) {
  const rows=[];
  for(let offset=0;offset<49000;offset+=500){
    const batch=await fetchRows('categories',{select:categorySelect,order:'id.asc',offset},fetcher);
    rows.push(...batch);
    if(batch.length<500)return rows;
  }
  throw new Error('Category pagination limit');
}
/** Serve the same app to all public visitors; no special user-agent versions. */
export async function serveCatalogPage(context, kind, fetcher=fetch) {
  const {request,env,params={}}=context;
  const url=new URL(request.url);
  if (url.origin!==origin || (kind==='home'&&url.search)) return context.next();
  if (request.method!=='GET'&&request.method!=='HEAD') return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  // Keep credentials, OAuth callback fragments and other private request state out of the public HTML.
  const templateResponse=await env.ASSETS.fetch(new Request(origin+'/',{method:'GET'}));
  if (!templateResponse.ok) return templateResponse;
  const template=await templateResponse.text();
  let page=null, status=200;
  const id=typeof params.id==='string' ? params.id : '';
  try{
    if(kind==='home'&&url.pathname==='/'){
      const [categories,rows]=await Promise.all([allCategories(fetcher),allPublishedProducts(fetcher)]);
      page=homePage(categories,rows);
    }else if(kind==='product'&&uuid.test(id)){
      const [row]=await fetchRows('products',{select:productSelect,status:'eq.published',id:'eq.'+id},fetcher,1);
      if(publicProduct(row)&&row.id===id){
        const [cat]=uuid.test(row.category_id)?await fetchRows('categories',{select:categorySelect,id:'eq.'+row.category_id},fetcher,1):[];
        page=productPage(row,cat);
      }
    }else if(kind==='category'&&uuid.test(id)){
      const [category]=await fetchRows('categories',{select:categorySelect,id:'eq.'+id},fetcher,1);
      if(publicCategory(category)&&category.id===id)page=categoryPage(category,await allPublishedProducts(fetcher,id));
    }
    if(!page){status=404;page={url:origin+url.pathname,title:'Page not found | Brutti Catalog',description:'Explore the published Brutti Catalog.',noindex:true,body:wrap('<h1>Page not found</h1><p><a href="'+origin+'/">Explore the collection</a></p>')};}
    const html=renderPage(template,page);
    return new Response(request.method==='HEAD'?null:html,{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',...(page.noindex?{'X-Robots-Tag':'noindex, follow'}:{})}});
  }catch{
    // Preserve the app/retry UI and avoid confusing a temporary backend failure with a missing product.
    return new Response(request.method==='HEAD'?null:template,{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Retry-After':'300'}});
  }
}
