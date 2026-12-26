import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeCloudAsset } from '../../src/core/asset-matcher.ts';
import {
  normalizeVideoModelsCatalog,
  buildPointsEstimatePayload,
  buildValidatedModelParams
} from '../../src/core/model-resolver.ts';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = async (name: string) =>
  JSON.parse(await readFile(resolve(here, '../fixtures', name), 'utf8'));

test('contract: real Lingju Happy Wan model form_config produces valid points estimate payload', async () => {
  const snapshot = await fixture('models-live-snapshot.json');
  const models = normalizeVideoModelsCatalog(snapshot, 6);
  const happy = models.find((m) => m.modelCode === 'happywan-mv')!;
  const params = buildValidatedModelParams(
    happy,
    { aspectRatio: '9:16', resolution: '480p', sound: 'on', amount: 1 },
    30
  );
  const payload = buildPointsEstimatePayload(happy, params, ['https://qcdn-ai.lingjudongman.com/a.png']);
  assert.equal(payload.model_code, 'happywan-mv');
  assert.equal(payload.duration, 30);
  assert.equal(payload.resolution, '480p');
  assert.equal(payload.aspect_ratio, '9:16');
  assert.equal(payload.sound, 'on');
  assert.equal(payload.amount, 1);
  assert.deepEqual(payload.reference_videos, []);
  assert.deepEqual(payload.reference_audios, []);
});

test('contract: real Lingju cloud assets with multi-CDN URLs normalize properly', async () => {
  const assets = await fixture('assets-live-snapshot.json');
  const first = normalizeCloudAsset('character', assets[0], 9594);
  assert.ok(first);
  assert.equal(first!.baseName, '塞西莉亚');
  assert.ok(first!.digest.length === 64);
});
