import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isPreviewSource,
  readImageSource,
  ThumbCache,
  thumbKey,
  thumbnailRevision
} from '../../src/client/thumb-cache.ts';

const local = 'data:image/png;base64,AAAA';
const cloud = 'https://qcdn.818watch.com/images/1.png';
const workspace = 'D:\\studio 1';
const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

test('优先直读本地，只发送只读预览所需字段和取消信号；不自动切换来源', async () => {
  const asset = { localPath: '场景/院子.png', url: cloud, digest: 'r1' };
  const controller = new AbortController();
  const src = await readImageSource(
    asset,
    workspace,
    async (payload, signal) => {
      assert.deepEqual(payload, {
        action: 'preview_local_image',
        args: { workspaceDir: workspace, localPath: asset.localPath }
      });
      assert.equal(signal, controller.signal);
      return { dataUri: local };
    },
    controller.signal
  );
  assert.equal(src, local);
  await assert.rejects(readImageSource(asset, workspace, async () => ({ dataUri: cloud })));
  await assert.rejects(
    readImageSource(asset, workspace, async () => {
      throw new Error('changed');
    }),
    /changed/
  );
  controller.abort();
  await assert.rejects(
    readImageSource(asset, workspace, async () => assert.fail(), controller.signal),
    { name: 'AbortError' }
  );
});

test('云端无 RPC；缩略图和原图都拒绝不可信源，云地址不可伪装成本地图', async () => {
  let calls = 0;
  const call = async () => {
    calls++;
  };
  assert.equal(await readImageSource({ url: cloud }, workspace, call), cloud);
  assert.ok(isPreviewSource(local) && isPreviewSource(cloud));
  for (const url of [
    'http://qcdn.818watch.com/1.png',
    'https://evil.example/a',
    'https://user@qcdn.818watch.com/1.png',
    'file:///x.png',
    'data:image/svg+xml;base64,AAAA',
    'javascript:alert(1)',
    ''
  ]) {
    assert.equal(isPreviewSource(url), false);
    await assert.rejects(readImageSource({ url }, workspace, call));
  }
  await assert.rejects(readImageSource({ url: local }, workspace, call));
  assert.equal(calls, 0);
});

test('同源同 digest 共用缓存，不同内容、来源、版本互相隔离', async () => {
  const asset = { localPath: 'A.png', digest: '1' };
  const key = thumbKey(asset);
  assert.equal(thumbKey({ ...asset, url: cloud }), key);
  assert.notEqual(thumbKey({ ...asset, digest: '2' }), key);
  assert.notEqual(thumbKey({ url: 'A.png', digest: '1' }), key);
  const values: (string | null)[] = [];
  let count = 0;
  const load = async () => String(++count);
  const collect = (value: string | null) => values.push(value);
  const cache = new ThumbCache();
  const leave = cache.subscribe(key, load, collect);
  cache.subscribe(key, load, collect);
  leave();
  await nextTurn();
  cache.subscribe(key, load, collect);
  new ThumbCache().subscribe(key, load, collect);
  await nextTurn();
  assert.deepEqual(values, ['1', '1', '2']);
});

test('批量加载限流；离开可见区取消排队，清理中断活动请求且不接收迟到响应', async () => {
  const cache = new ThumbCache(2);
  const starts: number[] = [];
  const signals: AbortSignal[] = [];
  const finish: Array<(v: string) => void> = [];
  const received: (string | null)[] = [];
  const dispose = Array.from({ length: 200 }, (_, i) =>
    cache.subscribe(
      String(i),
      (signal) => {
        starts.push(i);
        signals.push(signal);
        return new Promise<string>((resolve) => {
          finish.push(resolve);
        });
      },
      (value) => received.push(value)
    )
  );
  assert.deepEqual(starts, [0, 1]);
  dispose[2]!();
  finish[0]!('a');
  await nextTurn();
  assert.deepEqual(starts, [0, 1, 3]);
  cache.clear();
  assert.ok(signals[1]?.aborted && signals[2]?.aborted);
  finish[1]!('b');
  finish[2]!('c');
  await nextTurn();
  assert.deepEqual(received, ['a']);
  assert.equal(starts.length, 3);
});

test('旧请求不覆盖同路径新请求，失败与显式失效后可重试', async () => {
  const cache = new ThumbCache();
  const values: (string | null)[] = [];
  const collect = (v: string | null) => values.push(v);
  let finish!: (value: string) => void;
  const leave = cache.subscribe(
    'A',
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    collect
  );
  leave();
  cache.subscribe('A', async () => 'new', collect);
  finish('old');
  await nextTurn();
  cache.subscribe('A', async () => 'not expected', collect);
  cache.invalidate('A');
  cache.subscribe(
    'A',
    async () => {
      throw new Error('offline');
    },
    collect
  );
  await nextTurn();
  cache.subscribe('A', async () => 'retried', collect);
  await nextTurn();
  assert.deepEqual(values, ['new', 'new', null, 'retried']);
});

test('最近使用顺序、条数和体积双上限；超大图只交付不驻留', async () => {
  const cache = new ThumbCache(2, 2, 4);
  const values: (string | null)[] = [];
  const get = async (key: string, value: string) => {
    cache.subscribe(
      key,
      async () => value,
      (v) => values.push(v)
    );
    await nextTurn();
  };
  await get('a', 'A');
  await get('b', 'B');
  await get('a', '?');
  await get('c', 'C');
  await get('a', '?');
  await get('b', 'BBBB');
  await get('a', 'a');
  await get('large', 'large');
  await get('large', 'new');
  assert.deepEqual(values, ['A', 'B', 'A', 'C', 'A', 'BBBB', 'a', 'large', 'new']);
});

test('缩略图缓存范围只随图库内容变化，不随换图产生的计划修订变化', () => {
  const asset = { source: 'local' as const, refKey: '场景/雪林.png', digest: 'd1', localPath: '场景/雪林.png' };
  const base = thumbnailRevision({ assetsCatalog: [asset] });
  assert.equal(thumbnailRevision({ assetsCatalog: [{ ...asset }] }), base);
  assert.notEqual(thumbnailRevision({ assetsCatalog: [{ ...asset, digest: 'd2' }] }), base);
  assert.notEqual(thumbnailRevision({ assetsCatalog: [{ ...asset, localPath: '场景/新.png' }] }), base);
  assert.notEqual(thumbnailRevision({ assetsCatalog: [asset, { ...asset, refKey: '场景/第二.png' }] }), base);
  assert.equal(thumbnailRevision(null), thumbnailRevision({ assetsCatalog: [] }));
  assert.notEqual(thumbnailRevision(null), base);
});
