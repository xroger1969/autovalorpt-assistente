import assert from 'node:assert/strict';
import test from 'node:test';
import { coverCandidates, galleryIndex } from '../src/vehicle-photos.ts';

test('cover failure can fall through the real published photographs without duplicates', () => {
  assert.deepEqual(coverCandidates('cover', ['cover', 'second', '', 'third', 'second']), ['cover', 'second', 'third']);
  assert.deepEqual(coverCandidates('', ['second']), ['second']);
  assert.deepEqual(coverCandidates('selected'), ['selected']);
  assert.deepEqual(coverCandidates(''), []);
});

test('gallery arrows wrap in both directions, including empty and one-photo galleries', () => {
  assert.equal(galleryIndex(-1, 16), 15);
  assert.equal(galleryIndex(16, 16), 0);
  assert.equal(galleryIndex(7, 16), 7);
  assert.equal(galleryIndex(-1, 1), 0);
  assert.equal(galleryIndex(1, 1), 0);
  assert.equal(galleryIndex(0, 0), 0);
});
