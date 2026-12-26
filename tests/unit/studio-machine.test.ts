import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PANEL_PAGES,
  navigatePanel,
  pageAfterArchiveOpen,
  pageAfterPlanAdopted,
  pageAfterQuote,
  pageAfterSnapshot,
  pageAfterSubmit
} from '../../src/client/studio-machine.ts';

test('面板导航状态机：正常切换页面并清理预览、报价与待确认编排', () => {
  const result = navigatePanel({ page: 'production', dirty: false, hasQuote: true, hasProposal: true }, 'board');
  assert.equal(result.page, 'board');
  assert.equal(result.notice, 'quoteStale');
  assert.deepEqual(result.effects, ['clear-preview', 'clear-quote', 'clear-proposal', 'scroll-top']);

  const toSetup = navigatePanel({ page: 'board', dirty: false, hasQuote: false, hasProposal: true }, 'setup');
  assert.equal(toSetup.page, 'setup');
  assert.equal(toSetup.notice, undefined);
  assert.deepEqual(toSetup.effects, ['clear-preview', 'scroll-top']);

  const same = navigatePanel({ page: 'board', dirty: false, hasQuote: true, hasProposal: false }, 'board');
  assert.equal(same.page, 'board');
  assert.equal(same.notice, undefined);
  assert.deepEqual(same.effects, ['scroll-top']);
});

test('面板导航状态机：有未保存修改时只有镜头表可以进入', () => {
  const blocked = navigatePanel({ page: 'board', dirty: true, hasQuote: false, hasProposal: false }, 'setup');
  assert.equal(blocked.page, 'board');
  assert.equal(blocked.notice, 'dirty');
  assert.deepEqual(blocked.effects, ['open-edit']);

  const allowed = navigatePanel({ page: 'board', dirty: true, hasQuote: false, hasProposal: false }, 'board');
  assert.equal(allowed.page, 'board');
  assert.equal(allowed.notice, undefined);
});

test('面板页面流转：快照、采用编排、核价、提交与打开存档', () => {
  assert.equal(pageAfterSnapshot('setup', 5, true), 'board');
  assert.equal(pageAfterSnapshot('library', 5, false), 'library');
  assert.equal(pageAfterSnapshot('board', 0, true), 'setup');
  assert.equal(pageAfterSnapshot('archive', 0, false), 'archive');
  assert.equal(pageAfterSnapshot('archive', 0, true), 'setup');
  assert.equal(pageAfterSnapshot('production', 5, false), 'production');
  assert.equal(pageAfterPlanAdopted(), 'board');
  assert.equal(pageAfterQuote(), 'production');
  assert.equal(pageAfterSubmit('production', 1), 'delivery');
  assert.equal(pageAfterSubmit('production', 0), 'production');
  assert.equal(pageAfterArchiveOpen(true), 'board');
  assert.equal(pageAfterArchiveOpen(false), 'setup');
  assert.deepEqual([...PANEL_PAGES].sort(), ['archive', 'board', 'delivery', 'library', 'production', 'setup']);
});
