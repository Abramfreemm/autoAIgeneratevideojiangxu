import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { resolve as resolvePath } from 'node:path';
import { createServer } from 'node:http';
import {
  bundledFfmpegPath,
  extractTailFrameFromBuffer,
  extractTailFrameFromCdn,
  resolveFfmpegPath
} from '../../src/lingju/continuity.ts';

test('尾帧提取使用插件内置 ffmpeg，无需系统安装', () => {
  const bundled = bundledFfmpegPath();
  assert.ok(bundled, 'bundled ffmpeg should ship inside the plugin');
  assert.ok(existsSync(bundled!), 'bundled ffmpeg file should exist');
  assert.equal(resolveFfmpegPath(), bundled, 'no configuration uses the bundled binary');
  assert.equal(resolveFfmpegPath('ffmpeg'), bundled, 'the generic name still resolves to the bundled binary');
  const custom = resolvePath('C:/tools/ffmpeg.exe');
  assert.equal(resolveFfmpegPath(custom), custom, 'an explicit path wins');
});

test('纯黑片尾时自动向前回退找到可用尾帧', async () => {
  const run = promisify(execFile);
  const ff = resolveFfmpegPath();
  const dir = await mkdtemp(join(tmpdir(), 'jx-tail-'));
  try {
    const mp4 = join(dir, 'black-tail.mp4');
    await run(
      ff,
      [
        '-nostdin',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=96x54:rate=10:duration=1.5',
        '-f',
        'lavfi',
        '-i',
        'color=c=black:size=96x54:rate=10:duration=2.5',
        '-filter_complex',
        '[0:v][1:v]concat=n=2:v=1:a=0,format=yuv420p',
        '-frames:v',
        '40',
        '-y',
        mp4
      ],
      { windowsHide: true }
    );
    const buffer = await readFile(mp4);
    const result = await extractTailFrameFromBuffer(buffer, dir, 'out', undefined, 'tail.png');
    assert.ok(result.offsetSeconds >= 1.5 && result.offsetSeconds <= 3.2, `unexpected offset ${result.offsetSeconds}`);
    assert.ok(result.digest.length === 64);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('灵矩 CDN 云端截尾帧：不下载整段视频，自动跳过黑尾', async () => {
  const run = promisify(execFile);
  const ff = resolveFfmpegPath();
  const dir = await mkdtemp(join(tmpdir(), 'jx-cdn-'));
  await run(
    ff,
    [
      '-nostdin',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=96x54:rate=10:duration=1',
      '-frames:v',
      '1',
      '-y',
      join(dir, 'good.jpg')
    ],
    { windowsHide: true }
  );
  await run(
    ff,
    [
      '-nostdin',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=black:size=96x54:rate=10:duration=1',
      '-frames:v',
      '1',
      '-y',
      join(dir, 'black.jpg')
    ],
    { windowsHide: true }
  );
  const good = await readFile(join(dir, 'good.jpg'));
  const black = await readFile(join(dir, 'black.jpg'));
  const unexpected: string[] = [];
  const server = createServer((req, res) => {
    const query = (req.url ?? '').split('?')[1] ?? '';
    if (query === 'avinfo') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ format: { duration: '12.0' } }));
      return;
    }
    const m = /^vframe\/jpg\/offset\/([0-9.]+)$/.exec(query);
    if (m) {
      res.writeHead(200, { 'content-type': 'image/jpeg' });
      res.end(Number(m[1]) > 10.5 ? black : good);
      return;
    }
    unexpected.push(req.url ?? '');
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  try {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const result = await extractTailFrameFromCdn(`http://127.0.0.1:${port}/video.mp4`, dir, 'out', {
      extraAllowedHosts: ['127.0.0.1'],
      ffmpegPath: ff
    });
    assert.ok(result.offsetSeconds >= 1.5, `expected black tail to be skipped, got ${result.offsetSeconds}`);
    assert.deepEqual(unexpected, [], 'must not request the full video');
    assert.ok(existsSync(join(dir, result.relativePath.split('/').join(sep))));
    assert.ok(result.relativePath.endsWith('.png'));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  }
});
