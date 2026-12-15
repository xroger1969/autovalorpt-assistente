import sharp from 'sharp';
import { fetchOriginalStockPhoto } from './instagram-image.js';
import { noStoreHeaders } from './photo-security.js';
import { createStockEditCatalogue } from './stock-edit-handler.js';
import { parseStockEditPhotoUrl, STOCK_EDIT_HASH, STOCK_EDIT_ID } from './stock-edit-photo-url.js';
import { createStockOwnerEdits } from './stock-owner-edits.js';
import { whatsappPhotoKey } from './whatsapp-catalog-photo-url.js';
import { setTimeout as delay } from 'node:timers/promises';

const temporaryNetworkErrors = new Set(['ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN', 'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET']);

async function readOriginalPhoto(url, fetchImpl) {
  try {
    return await fetchOriginalStockPhoto(url, fetchImpl);
  } catch (error) {
    const status = error?.upstreamStatus;
    const transient = status === 429 || (status >= 500 && status < 600) || error?.name === 'TimeoutError' ||
      temporaryNetworkErrors.has(error?.cause?.code || error?.code);
    if (!transient) throw error;
    let wait = 250;
    if (error.retryAfter) {
      wait = /^\d+$/.test(error.retryAfter) ? Number(error.retryAfter) * 1000 : Date.parse(error.retryAfter) - Date.now();
      // Leave longer waits to the next catalogue fetch.
      if (!Number.isFinite(wait) || wait > 1500) throw error;
    }
    await delay(Math.max(0, wait));
    return fetchOriginalStockPhoto(url, fetchImpl);
  }
}

export function createWhatsAppPhotoHandler(options = {}) {
  const loadCatalogue = options.loadCatalogue || createStockEditCatalogue({...options,commercial:true});
  const edits = options.ownerEdits || createStockOwnerEdits(options);
  // Share the stock read when Meta requests several gallery photos at once.
  let reading;
  function readCatalogue() {
    reading ??= loadCatalogue().then(async current => ({
      current, published: (await edits.project(current.vehicles, current)).items,
    })).finally(() => { reading = null; });
    return reading;
  }

  return async (req, res) => {
    noStoreHeaders(res);
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.setHeader('Allow', 'GET, HEAD');
      return res.status(405).end();
    }
    const { id, photo, v } = req.query || {};
    if (v !== '1' || typeof id !== 'string' || !STOCK_EDIT_ID.test(id) ||
        typeof photo !== 'string' || !STOCK_EDIT_HASH.test(photo) ||
        Object.keys(req.query).some(key => !['integration', 'v', 'id', 'photo'].includes(key)))
      return res.status(400).end();
    try {
      const { current, published } = await readCatalogue();
      const vehicle = published.find(item => item.id === id);
      const control=current.states?.get(id);
      if(control?.archived)return res.status(404).end();
      const original = vehicle?.images.find((url,i) => whatsappPhotoKey(url,i===0?control?.state:undefined) === photo);
      if (!original) return res.status(404).end();
      const upload = parseStockEditPhotoUrl(original, id);
      const bytes = upload
        ? await edits.image(current.vehicles, id, upload.photo, current)
        : await readOriginalPhoto(original, options.fetchImpl);
      let jpeg = await sharp(bytes, { limitInputPixels: 40_000_000, failOn: 'error' })
        .autoOrient().resize(1080, 1080, { fit: 'cover', position: 'centre' })
        .toColourspace('srgb').jpeg({ quality: 90 }).toBuffer();
      if(original===vehicle.images[0] && ['sold','reserved'].includes(control?.state))
        jpeg=await badge(jpeg,control.state);
      // Owner uploads retain the original delivery route's revocation policy.
      if (!upload) res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Content-Length', String(jpeg.length));
      return req.method === 'HEAD' ? res.status(200).end() : res.status(200).send(jpeg);
    } catch (error) {
      return res.status(error?.code === 'stock_edit_not_found' ? 404 : 503).end();
    }
  };
}

export default createWhatsAppPhotoHandler();

// Vector lettering is independent of the fonts installed on the server.
const glyphs={
 R:'M1 14V1H6C12 1 12 8 6 8H1M6 8L11 14',E:'M10 1H1V14H10M1 7H8',
 S:'M10 3C8 0 1 0 1 4C1 9 10 6 10 11C10 15 3 15 1 12',
 V:'M1 1L6 14L11 1',A:'M1 14L6 1L11 14M3 10H9',
 D:'M1 1V14H5C13 14 13 1 5 1Z',O:'M6 1C-1 1 -1 14 6 14C13 14 13 1 6 1Z',
 N:'M1 14V1L11 14V1',I:'M6 1V14'
};
async function badge(bytes,state){
 const photo=sharp(bytes,{limitInputPixels:30000000}).rotate().resize({width:1600,withoutEnlargement:true});
 const {data,info:{width,height}}=await photo.png().toBuffer({resolveWithObject:true});
 const sold=state==='sold',word=sold?'VENDIDO':'RESERVADO';
 // Stay within the centre crop even for portrait photos in wide cards.
 const scale=Math.min(width/450,height/290);
 const x=(width-(word.length*15+22)*scale)/2;
 const y=Math.max(0,(height-width/2)/2)+12*scale;
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'">'+
 (sold?'<rect width="100%" height="100%" fill="#0B1622" opacity=".27"/>':'')+
 '<g transform="translate('+x+' '+y+') scale('+scale+')"><rect width="'+(word.length*15+22)+'" height="34" rx="9" fill="'+(sold?'#0B1622':'#C44E00')+'"/>'+
 [...word].map((c,i)=>'<path transform="translate('+(13+i*15)+' 9)" d="'+glyphs[c]+'" fill="none" stroke="white" stroke-width="2.35" stroke-linejoin="round" stroke-linecap="round"/>').join('')+'</g></svg>';
 return sharp(data).composite([{input:Buffer.from(svg)}]).jpeg({quality:90}).toBuffer();
}
