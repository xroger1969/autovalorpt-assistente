import test from 'node:test';
import assert from 'node:assert/strict';
import { assessEditSync } from '../stock-edit-sync-state.js';

const intent = { savedAt: '2026-12-04T20:01:00Z', baselineJobId: 'earlier-job', waitingJobId: null };
const old = { jobId: 'earlier-job', startedAt: '2026-12-04T20:00:00Z' };
const next = { jobId: 'new-job', startedAt: '2026-12-04T20:01:01Z' };

test('a previous successful sync cannot confirm newly saved edits after a lost response', () => {
  assert.equal(assessEditSync({ ...old, status: 'finished' }, intent).mode, 'pending');
});
test('a reused running job is followed without claiming it contains the edit', () => {
  assert.deepEqual(assessEditSync({ ...old, status: 'running' }, intent), { mode: 'waiting', jobId: old.jobId });
});
test('completion of a reused job requests a fresh execution instead of displaying success', () => {
  for (const status of ['finished', 'partial', 'failed']) assert.equal(assessEditSync({ ...old, status }, { ...intent, waitingJobId: old.jobId }).mode, 'restart');
});
test('a new job after the save can be recovered from status when the start response was lost', () => {
  assert.deepEqual(assessEditSync({ ...next, status: 'finished' }, intent), { mode: 'current', jobId: next.jobId });
});
test('another job that began before the save cannot confirm the edit even with a new ID', () => {
  assert.equal(assessEditSync({ ...next, startedAt: '2026-12-04T20:00:30Z', status: 'finished' }, intent).mode, 'pending');
});
test('initial history remains distinguishable from a requested edit synchronization', () => {
  assert.equal(assessEditSync({ ...old, status: 'finished' }, null).mode, 'history');
  assert.equal(assessEditSync({ status: 'idle' }, intent).mode, 'pending');
  assert.equal(assessEditSync({ ...next, startedAt: 'invalid', status: 'finished' }, intent).mode, 'pending');
});
