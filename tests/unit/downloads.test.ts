import assert from 'node:assert/strict';
import { mkdir, mkdtemp, open, readFile, readdir, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { downloadFinishedVideos } from '../../src/lingju/downloads.ts';
import type { VideoJobRecord } from '../../src/shared/types.ts';
import { StudioRepository } from '../../src/storage/repository.ts';

const mp4 = Buffer.from('\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isommp41', 'latin1');
const mov = Buffer.from('\x00\x00\x00\x14ftypqt  \x00\x00\x00\x00qt  ', 'latin1');
const webm = Buffer.from('1a45dfa3894282847765626d', 'hex');

function job(requestId: string, patch: Partial<VideoJobRecord> = {}): VideoJobRecord {
  return {
    requestId,
    ownerScope: 'owner',
    projectId: 7,
    snippetId: 1,
    snippetName: '第1集',
    shotId: '1-2',
    episode: 1,
    segmentNo: 2,
    scene: '1-1',
    lineage: 'lineage',
    fingerprint: 'fp',
    modelCode: 'test',
    duration: 10,
    prompt: 'test',
    referenceUrls: [],
    costPoints: 1,
    taskId: `task-${requestId}`,
    status: 'succeeded',
    createdAt: 1,
    updatedAt: 1,
    videoUrl: `https://qcdn.818watch.com/${requestId}?sign=private`,
    ...patch
  };
}

async function fixture(t: TestContext) {
  const base = await mkdtemp(join(tmpdir(), 'jiangxu-downloads-'));
  const workspaceRoot = join(base, 'workspace');
  const repoDir = join(base, 'repository');
  t.after(async () => {
    assert.equal(dirname(resolve(base)), resolve(tmpdir()));
    await rm(base, { recursive: true, force: true });
  });
  await mkdir(workspaceRoot);
  const repository = new StudioRepository(repoDir);
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    calls.push(String(input));
    assert.equal(init?.redirect, 'error');
    assert.equal(init?.credentials, 'omit');
    assert.equal(init?.headers, undefined);
    assert.ok(init?.signal);
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(mp4.subarray(0, 5));
          controller.enqueue(mp4.subarray(5));
          controller.close();
        }
      }),
      { headers: { 'content-length': String(mp4.length) } }
    );
  };
  const opts = { workspaceRoot, repository, outputDir: '匠序/成片', fetchImpl };
  const episodeDir = join(workspaceRoot, opts.outputDir, '第1集');
  return { base, opts, repoDir, calls, episodeDir };
}

test('only fetch successful jobs with URLs; persist by request without changing tail-frame state', async (t) => {
  const { opts, calls, repoDir } = await fixture(t);
  const good = job('one', { downloadedPath: '尾帧.png', tailFrameAssetName: 'tail' });
  await opts.repository.upsertJob(good);
  const jobs = [
    job('pending', { status: 'pending' }),
    job('failed', { status: 'failed' }),
    job('missing', { videoUrl: undefined }),
    good,
    good
  ];
  const report = await downloadFinishedVideos({ ...opts, jobs });
  assert.deepEqual([report.downloaded, report.skipped, report.failed], [1, 4, 0]);
  assert.deepEqual(
    report.items.map((i) => i.status),
    ['skipped', 'skipped', 'skipped', 'downloaded', 'skipped']
  );
  assert.deepEqual(calls, [good.videoUrl]);
  const path = report.items[3]!.relativePath!;
  assert.match(path, /^匠序\/成片\/第1集\/1-2-任务task-one-.+\.mp4$/);
  assert.equal(report.items[4]?.relativePath, path);
  const saved = await new StudioRepository(repoDir).getJob(good.requestId);
  assert.deepEqual(saved, { ...good, videoLocalPath: path, updatedAt: saved?.updatedAt });
  assert.deepEqual(await readFile(join(opts.workspaceRoot, path)), mp4);
  assert.equal(opts.repository.getTailFramesMap().size, 0);
});

test('reloaded receipts skip; deleted files re-download; edited files survive collisions', async (t) => {
  const { opts, calls, repoDir, episodeDir } = await fixture(t);
  const jobs = [job('same')];
  const run = () => downloadFinishedVideos({ ...opts, repository: new StudioRepository(repoDir), jobs });
  const first = await run();
  const relativePath = first.items[0]!.relativePath!;
  assert.equal((await run()).skipped, 1);
  const file = resolve(opts.workspaceRoot, relativePath);
  assert.equal(dirname(file), resolve(episodeDir));
  await unlink(file);
  assert.equal((await run()).downloaded, 1);
  const edited = Buffer.concat([mp4, Buffer.from('user edit')]);
  await writeFile(file, edited);
  const next = await run();
  assert.equal(next.downloaded, 1);
  assert.notEqual(next.items[0]!.relativePath, relativePath);
  assert.deepEqual(await readFile(file), edited);
  assert.equal((await run()).skipped, 1);
  assert.equal(calls.length, 3);
  assert.equal((await readdir(episodeDir)).length, 2);
});

test('legacy shared 成片 path is never a version receipt; isolate requests, episodes and destinations', async (t) => {
  const { opts } = await fixture(t);
  const videoLocalPath = '1-2-成片.mp4';
  const legacy = join(opts.workspaceRoot, videoLocalPath);
  await writeFile(legacy, mov);
  const jobs = [
    job('a', { videoLocalPath }),
    job('b', { videoLocalPath }),
    job('c', { taskId: 'task-b', videoLocalPath }),
    job('d', { episode: 2, taskId: '../:*', shotId: '..\\x/y' })
  ];
  const report = await downloadFinishedVideos({ ...opts, jobs });
  assert.equal(report.downloaded, 4);
  const paths = report.items.map((item) => item.relativePath!);
  assert.equal(new Set(paths).size, 4);
  assert.match(paths[3]!, /^匠序\/成片\/第2集\/[^./\\:*]+\.mp4$/);
  assert.deepEqual(await readFile(legacy), mov);
  const changed = await downloadFinishedVideos({ ...opts, outputDir: '.', jobs: [jobs[0]!] });
  assert.equal(changed.downloaded, 1);
  assert.match(changed.items[0]!.relativePath!, /^第1集\//);
});

test('reject untrusted and redirected responses without disclosing signed URLs; detect actual video extensions', async (t) => {
  const { opts } = await fixture(t);
  const jobs = [
    job('bad', { videoUrl: 'https://qcdn.818watch.com.evil.example/a' }),
    job('creds', { videoUrl: 'https://user:private@qcdn.818watch.com/a' }),
    job('redirect'),
    job('followed'),
    job('error'),
    job('mov', { videoUrl: 'https://extra.example/test.mp4' }),
    job('webm')
  ];
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    calls.push(String(input));
    switch (calls.length) {
      case 1:
        return Response.redirect('https://evil.example');
      case 2:
        return Object.defineProperty(new Response(mp4), 'redirected', { value: true });
      case 3:
        throw new Error(String(input));
      case 4:
        return new Response(mov);
      default:
        return new Response(webm);
    }
  };
  const report = await downloadFinishedVideos({ ...opts, jobs, fetchImpl, extraAllowedHosts: ['extra.example'] });
  assert.deepEqual(
    calls,
    jobs.slice(2).map((j) => j.videoUrl)
  );
  assert.deepEqual([report.downloaded, report.failed, report.skipped], [2, 5, 0]);
  assert.doesNotMatch(JSON.stringify(report), /private|https:/);
  assert.match(report.items[5]!.relativePath!, /\.mov$/);
  assert.match(report.items[6]!.relativePath!, /\.webm$/);
});

test('invalid headers, incomplete, oversized or interrupted responses leave no files or receipts', async (t) => {
  const { opts, episodeDir } = await fixture(t);
  const responses = [
    new Response('<html>not video</html>', { headers: { 'content-type': 'video/mp4' } }),
    new Response(Buffer.from('0000ftypM4A ')),
    new Response(Buffer.from('0000ftypavif')),
    new Response(mp4.subarray(0, 8)),
    new Response(null),
    new Response(mp4, { status: 206 }),
    new Response(mp4, { headers: { 'content-length': '536870913' } }),
    new Response(mp4, { headers: { 'content-length': '999' } }),
    new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(mp4);
        },
        pull(c) {
          c.error(new Error('interrupted'));
        }
      })
    ),
    // Exercise the streaming limit without allocating or writing 512 MiB.
    new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(Object.defineProperty(new Uint8Array(mp4), 'byteLength', { value: 536870913 }));
          c.close();
        }
      })
    )
  ];
  const jobs = responses.map((_, i) => job(String(i)));
  const report = await downloadFinishedVideos({ ...opts, jobs, fetchImpl: async () => responses.shift()! });
  assert.equal(report.failed, jobs.length);
  assert.match(report.items[6]!.error!, /512 MiB/);
  assert.match(report.items.at(-1)!.error!, /512 MiB/);
  assert.deepEqual(await readdir(episodeDir), []);
  assert.equal(opts.repository.listJobsByOwner('owner').length, 0);
});

test('refuse absolute paths, traversal, output junctions and episode junctions before fetch or nested mkdir', async (t) => {
  const { base, opts, calls } = await fixture(t);
  const outside = join(base, 'outside');
  await mkdir(outside);
  await symlink(outside, join(opts.workspaceRoot, 'alias'), 'junction');
  await mkdir(join(opts.workspaceRoot, 'exports'));
  await symlink(outside, join(opts.workspaceRoot, 'exports', '第1集'), 'junction');
  for (const outputDir of [outside, '../outside', '..\\outside', 'C:outside', 'alias/nested', 'exports']) {
    const result = await downloadFinishedVideos({ ...opts, outputDir, jobs: [job('foo')] });
    assert.equal(result.failed, 1, outputDir);
  }
  assert.deepEqual(calls, []);
  assert.deepEqual(await readdir(outside), []);
});

test('aborting stalled response cancels the stream, removes partials and prevents later fetches', async (t) => {
  const { opts, episodeDir } = await fixture(t);
  const controller = new AbortController();
  let calls = 0;
  let cancelled = false;
  const report = await downloadFinishedVideos({
    ...opts,
    jobs: [job('a'), job('b')],
    signal: controller.signal,
    fetchImpl: async () => {
      calls++;
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(mp4);
          },
          pull() {
            controller.abort();
          },
          cancel() {
            cancelled = true;
          }
        })
      );
    }
  });
  assert.equal(report.failed, 2);
  assert.equal(calls, 1);
  assert.equal(cancelled, true);
  assert.match(report.items[0]!.error!, /取消/);
  assert.deepEqual(await readdir(episodeDir), []);
});

test('a per-item timeout does not abort the following download', async (t) => {
  const { opts, episodeDir } = await fixture(t);
  const timeout = new AbortController();
  const durations: number[] = [];
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    durations.push(ms);
    return durations.length === 1 ? timeout.signal : new AbortController().signal;
  });
  const report = await downloadFinishedVideos({
    ...opts,
    jobs: [job('a'), job('b')],
    fetchImpl: async () => {
      if (durations.length === 1) timeout.abort();
      return new Response(mp4);
    }
  });
  assert.deepEqual(durations, [120_000, 120_000]);
  assert.match(report.items[0]!.error!, /超时/);
  assert.equal(report.downloaded, 1);
  assert.equal((await readdir(episodeDir)).length, 1);
});

test('failed repository flush restores the previous in-memory receipt and leaves no published video', async (t) => {
  const { opts, episodeDir, repoDir } = await fixture(t);
  const original = job('old', { downloadedPath: 'tail.png', videoLocalPath: 'old.mp4' });
  await opts.repository.ensureLoaded();
  await writeFile(repoDir, 'not a directory');
  const result = await downloadFinishedVideos({ ...opts, jobs: [original] });
  assert.equal(result.failed, 1);
  assert.deepEqual(await opts.repository.getJob('old'), original);
  assert.deepEqual(await readdir(episodeDir), []);
  assert.equal(await readFile(repoDir, 'utf8'), 'not a directory');
});

test('disk write and repository errors are isolated and only new files are cleaned up', async (t) => {
  const { opts, episodeDir } = await fixture(t);
  const probe = await open(join(opts.workspaceRoot, 'probe'), 'wx');
  const proto = Object.getPrototypeOf(probe);
  await probe.close();
  t.mock.method(
    proto,
    'writeFile',
    async () => {
      throw new Error('ENOSPC');
    },
    { times: 1 }
  );
  t.mock.method(
    opts.repository,
    'upsertJob',
    async () => {
      throw new Error('cannot persist');
    },
    { times: 1 }
  );
  const report = await downloadFinishedVideos({ ...opts, jobs: [job('disk'), job('repo'), job('good')] });
  assert.deepEqual(
    report.items.map((i) => i.status),
    ['failed', 'failed', 'downloaded']
  );
  assert.deepEqual(await readdir(episodeDir), [report.items[2]!.relativePath!.split('/').at(-1)]);
  assert.deepEqual(
    opts.repository.listJobsByOwner('owner').map((j) => j.requestId),
    ['good']
  );
});
