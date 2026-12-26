import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LingjuUploader } from '../../src/lingju/uploader.ts';

const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0, 0, 0, 13, 73, 72, 68, 82])
]);

function makeUploadToken(scope: string): string {
  const policy = {
    scope,
    deadline: Math.floor(Date.now() / 1000) + 3600,
    isPrefixalScope: 1
  };
  const encoded = Buffer.from(JSON.stringify(policy), 'utf8').toString('base64url');
  return `fake-ak:fake-sign:${encoded}`;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

test('LingjuUploader uses configured upload_url and validates Qiniu key/hash response', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jiangxu-up-'));
  const file = join(dir, 'test.png');
  await writeFile(file, PNG_BYTES);
  try {
    const uploadHosts: string[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      if (url.hostname === 'upload.qiniup.com') {
        uploadHosts.push(url.hostname);
        const form = init?.body as FormData;
        return jsonResponse({ key: String(form.get('key') ?? ''), hash: 'hash-ok' });
      }
      throw new Error(`Unexpected request: ${url.href}`);
    };
    const uploader = new LingjuUploader(
      {
        async getUploadToken() {
          return {
            token: makeUploadToken('my-bucket:prefix/'),
            keyPrefix: 'prefix/',
            qiniuUrl: 'https://qcdn-ai.lingjudongman.com',
            uploadUrl: 'https://upload.qiniup.com'
          };
        }
      } as any,
      fakeFetch
    );
    const result = await uploader.uploadFile(file);
    assert.equal(uploadHosts[0], 'upload.qiniup.com');
    assert.match(result.url, /^https:\/\/qcdn-ai\.lingjudongman\.com\/prefix\/images\/[a-f0-9]+\.png$/);
    assert.equal(result.bytes, PNG_BYTES.length);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('LingjuUploader queries Qiniu region API when platform does not specify upload_url', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jiangxu-up-'));
  const file = join(dir, 'test.png');
  await writeFile(file, PNG_BYTES);
  try {
    const queriedUrls: string[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      if (url.hostname === 'uc.qiniuapi.com') {
        queriedUrls.push(url.href);
        return jsonResponse({ hosts: [{ up: { domains: ['upload-z2.qiniup.com'] } }] });
      }
      if (url.hostname === 'upload-z2.qiniup.com') {
        const form = init?.body as FormData;
        return jsonResponse({ key: String(form.get('key') ?? ''), hash: 'hash-ok' });
      }
      throw new Error(`Unexpected request: ${url.href}`);
    };
    const uploader = new LingjuUploader(
      {
        async getUploadToken() {
          return {
            token: makeUploadToken('my-bucket:prefix/'),
            keyPrefix: 'prefix/',
            qiniuUrl: 'https://qcdn-ai.lingjudongman.com'
          };
        }
      } as any,
      fakeFetch
    );
    const result = await uploader.uploadFile(file);
    assert.equal(queriedUrls.length, 1);
    assert.ok(queriedUrls[0]!.includes('bucket=my-bucket'));
    assert.ok(result.url.includes('qcdn-ai.lingjudongman.com'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('LingjuUploader rejects upload response without confirmed key/hash', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jiangxu-up-'));
  const file = join(dir, 'test.png');
  await writeFile(file, PNG_BYTES);
  try {
    const fakeFetch: typeof fetch = async () => jsonResponse({ key: 'wrong-key' });
    const uploader = new LingjuUploader(
      {
        async getUploadToken() {
          return {
            token: makeUploadToken('my-bucket:prefix/'),
            keyPrefix: 'prefix/',
            qiniuUrl: 'https://qcdn-ai.lingjudongman.com',
            uploadUrl: 'https://upload.qiniup.com'
          };
        }
      } as any,
      fakeFetch
    );
    await assert.rejects(() => uploader.uploadFile(file), /未确认上传对象名/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
