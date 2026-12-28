import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolve as resolvePath } from 'node:path';
import { bundledFfmpegPath, extractTailFrameFromBuffer, resolveFfmpegPath } from '../../src/lingju/continuity.ts';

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
