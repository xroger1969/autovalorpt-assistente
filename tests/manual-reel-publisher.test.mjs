import test from 'node:test';
import assert from 'node:assert/strict';
import { createManualStoryPublisher } from '../lib/manual-story-publisher.js';
import { memoryBlob } from './helpers/memory-blob.mjs';
const id = 'ID8Q1eRP', fingerprint = 'b'.repeat(64);
const env = { VERCEL_ENV:'production', ADMIN_SESSION_SECRET:'test-session-secret-at-least-32-characters', INSTAGRAM_USER_ID:'123456789', INSTAGRAM_STORIES_ENABLED:'true' };
test('Reel uses the reviewed video, has an independent receipt and is never republished after confirmation', async () => {
  const memory = memoryBlob();
  let publishes = 0;
  const videos = { preview: async () => ({ok:true,status:'preview_ready',id,fingerprint,videoUrl:'https://test.example/video.mp4'}),
    validate: async (vehicle, hash) => { assert.equal(vehicle,id); assert.equal(hash,fingerprint); return {videoUrl:'https://test.example/video.mp4'}; } };
  const provider = { authorize:async()=>({ready:true,publishingQuota:{usage:1,total:100}}), quota:async()=>({usage:1,total:100}),
    create:async url=>{assert.equal(url,'https://test.example/video.mp4');return{id:'1234567'};}, inspect:async()=>({status_code:'FINISHED'}),
    publish:async()=>{publishes++;return{id:'2345678'};}, media:async()=>({id:'2345678',media_product_type:'REELS',permalink:'https://www.instagram.com/reel/Example123/'}) };
  const options = { env, storage:memory.storage, videos, provider, pollAttempts:0 };
  const story = createManualStoryPublisher(options), reel = createManualStoryPublisher({...options,destination:'reel'});
  const storyReview = await story.preview(id);
  await assert.rejects(reel.publish({...storyReview,confirmed:true}),{code:'story_manual_review_invalid'});
  const review = await reel.prepare(id,fingerprint);
  assert.equal(review.publicationEnabled,true);
  const sent = await reel.publish({...review,confirmed:true});
  assert.equal(sent.status,'published');
  const status = await reel.status(review);
  assert.equal(status.permalink,'https://www.instagram.com/reel/Example123/');
  const repeat = await reel.prepare(id,fingerprint);
  assert.equal(repeat.publicationStatus,'published');
  assert.equal(repeat.publicationEnabled,false);
  await reel.publish({...repeat,confirmed:true});
  assert.equal(publishes,1);
  assert.deepEqual([...memory.records.keys()],['instagram/v1/production/manual-reels/'+id+'.json']);
});
