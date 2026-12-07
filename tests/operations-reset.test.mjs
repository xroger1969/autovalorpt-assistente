import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { memoryBlob } from './helpers/memory-blob.mjs';
import { resetOperations } from '../lib/operations-reset.js';
import { META_CATALOG_FEED_URL } from '../lib/meta-catalog.js';

const sha = value => createHash('sha256').update(value).digest('hex');
const at = '2026-12-07T08:03:00.000Z';
const now = () => Date.parse('2026-12-07T16:35:00.000Z');
const env = { VERCEL_ENV: 'production', INSTAGRAM_USER_ID: '123456789',
  INSTAGRAM_RETIREMENTS_USER_ID: '111111', INSTAGRAM_RETIREMENTS_PAGE_ID: '222222',
  INSTAGRAM_FEED_URL: 'https://example.com/feed.csv' };
const photo = 'instagram/v1/production/state.json';
const story = 'instagram/v1/production/stories.json';
const catalog = 'meta-catalog/v1/production/state.json';
const job = 'instagram/v1/production/manual-video-jobs/ID8Q1tsD.json';
const sync = 'catalog-sync/v1/production/latest.json';
const cycle = 'morning-flow/v1/production/2026-12-07.json';
function fixture() {
  const m = memoryBlob();
  const seed = (path, state) => m.records.set(path, {text:JSON.stringify(state),etag:'old-'+path});
  const base = {version:1,accountId:env.INSTAGRAM_USER_ID,sourceHash:sha(env.INSTAGRAM_FEED_URL),active:null};
  seed(photo,{...base,username:'autovalorpt',loginMode:'instagram',items:{ID8Q1tsD:{status:'published',mediaId:'1234567890'},ID9fail:{status:'failed',updatedAt:at}},lastResult:{status:'published',at,id:'ID8Q1tsD'}});
  seed(story,{...base,facebookId:'111111',pageId:'222222',items:{ID8Q1tsD:{status:'failed',reason:'video_render_timeout',at}},lastResult:{status:'failed',reason:'video_render_timeout',at,id:'ID8Q1tsD'}});
  seed(catalog,{version:1,binding:sha(JSON.stringify({catalogId:'1817371622874450',feedId:'1117326544352704',businessId:'759014320107772',url:META_CATALOG_FEED_URL})),active:{phase:'submitted',uploadId:'1234567890',startedAt:at},lastResult:{status:'import_pending',checkedAt:at},lastValidSource:{count:27}});
  seed(job,{version:1,id:'ID8Q1tsD',account:env.INSTAGRAM_USER_ID,status:'failed',reason:'video_render_timeout',startedAt:at,leaseExpiresAt:Date.parse(at)+300000});
  seed(sync,{version:1,status:'partial',startedAt:at,updatedAt:at});
  seed(cycle,{version:1,day:'2026-12-07',status:'interrupted',step:'verify',startedAt:at,updatedAt:at});
  seed('stock-source/v1/production/latest.json',{items:[1,2,3]});
  return {...m,seed,read:path=>JSON.parse(m.records.get(path).text)};
}
test('Instagram-only reset preserves published proof and every other channel, archives prior versions and runs once',async()=>{
  const f=fixture();
  const result=await resetOperations({env,storage:f.storage,now});
  assert.equal(result.status,'reset');
  assert.equal(f.read(photo).items.ID8Q1tsD.mediaId,'1234567890');
  assert.equal(f.read(photo).lastResult.status,'published');
  assert.equal(f.read(story).lastResult.status,'reset');
  assert.equal(f.read(story).items.ID8Q1tsD.status,'baseline');
  assert.equal(f.read(catalog).active.uploadId,'1234567890');
  assert.equal(f.read(catalog).lastValidSource.count,27);
  assert.equal(f.read(job).reason,'manual_video_job_reset');
  assert.equal(f.read(sync).status,'partial');
  assert.equal(f.read(cycle).status,'interrupted');
  assert.equal(f.read(cycle).reason,undefined);
  assert.equal(f.read(catalog).lastResult.status,'import_pending');
  assert.ok(f.calls.filter(c=>c.method==='put').every(c=>![catalog,sync,cycle].includes(c.path)));
  assert.deepEqual(f.read('stock-source/v1/production/latest.json').items,[1,2,3]);
  assert.ok([...f.records.keys()].some(path=>path.includes('/backup/')));
  assert.equal(f.calls.filter(c=>c.method==='del').length,0);
  const writes=f.calls.filter(c=>c.method==='put').length;
  assert.equal((await resetOperations({env,storage:f.storage,now})).alreadyApplied,true);
  assert.equal(f.calls.filter(c=>c.method==='put').length,writes);
});
test('preview and newer/uncertain operations are preserved',async()=>{
  const f=fixture();
  assert.equal((await resetOperations({env:{...env,VERCEL_ENV:'preview'},storage:f.storage,now})).status,'production_only');
  assert.equal(f.calls.length,0);
  const s=f.read(story);s.active={phase:'unknown',id:'ID8Q1tsD',startedAt:at};f.seed(story,s);
  const j=f.read(job);j.startedAt='2026-12-07T16:30:00Z';f.seed(job,j);
  await resetOperations({env,storage:f.storage,now});
  assert.equal(f.read(story).active.phase,'unknown');
  assert.equal(f.read(job).reason,'video_render_timeout');
});
