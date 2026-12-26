import assert from 'node:assert/strict';
import test from 'node:test';
import { LingjuClient } from '../../src/lingju/client.ts';

test('createSnippet resolves the new snippet id by remark when /api/snippet/add returns no id', async () => {
  const calls: string[] = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push(`${method} ${url.pathname}`);
    if (url.pathname === '/api/snippet/add' && method === 'POST') {
      return new Response(JSON.stringify({ code: 0, data: {} }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }
    if (url.pathname === '/api/snippet/list' && method === 'GET') {
      return new Response(
        JSON.stringify({
          code: 0,
          data: {
            list: [
              { id: 64193, name: '小匠', remark: '测试', project_id: 9425, status: 1 },
              {
                id: 64346,
                name: '匠序自动制作-68e30bffc796',
                remark: 'jiangxu:test-marker',
                project_id: 9425,
                status: 1
              }
            ],
            total: 2
          }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected request: ${method} ${url.pathname}`);
  };

  const client = new LingjuClient({
    baseUrl: 'https://judian.lingjudongman.com',
    token: 't',
    fetchImpl: fakeFetch
  });
  const created = await client.createSnippet(9425, '匠序自动制作-68e30bffc796', 'jiangxu:test-marker');
  assert.equal(created.id, 64346);
  assert.equal(created.name, '匠序自动制作-68e30bffc796');
  assert.deepEqual(calls, ['POST /api/snippet/add', 'GET /api/snippet/list']);
});
