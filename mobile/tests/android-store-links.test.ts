import test from 'node:test';
import assert from 'node:assert/strict';
import { BUYER_TOOLS, buyerToolsForPlatform, showAppleStoreLinks } from '../src/portal-menu.ts';

test('Android hides Apple links but keeps all three web tools', () => {
  assert.equal(showAppleStoreLinks('android'), false);
  const tools = buyerToolsForPlatform('android');
  assert.deepEqual(tools.map(tool => tool.id), ['valuation', 'running-costs', 'charging']);
  assert.ok(tools.every(tool => new URL(tool.url).hostname !== 'apps.apple.com'));
});

test('iOS preserves the EletriGO shortcut and the original tools including SalesFriend', () => {
  assert.equal(showAppleStoreLinks('ios'), true);
  assert.deepEqual(buyerToolsForPlatform('ios'), BUYER_TOOLS);
  assert.ok(buyerToolsForPlatform('ios').some(tool => tool.id === 'salesfriend'));
});
