import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { appPageCsp, DEFAULT_CSP, injectOriginTags, inlineScriptHashes, publicHeaders } from './public-headers';

const FIXED = {
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'origin-agent-cluster': '?1',
  'permissions-policy': 'camera=(), microphone=(self), geolocation=()',
  'x-dns-prefetch-control': 'off',
  'x-download-options': 'noopen',
  'x-permitted-cross-domain-policies': 'none',
  'x-xss-protection': '0',
};

const sha = (content: string) => "'sha256-" + createHash('sha256').update(content, 'utf8').digest('base64') + "'";

function expectFixed(res: Response) {
  for (const [name, value] of Object.entries(FIXED)) expect(res.headers.get(name), name).toBe(value);
}

describe('inlineScriptHashes', () => {
  it('hash de cada script inline, na ordem, sem os de src', () => {
    const html = '<script>a()</script><script data-x>\n  b();\n</script><script type="module" src="/x.js"></script>';
    expect(inlineScriptHashes(html)).toEqual([sha('a()'), sha('\n  b();\n')]);
  });

  it('usa os bytes UTF-8 do conteúdo', () => {
    expect(inlineScriptHashes('<script>"ã"</script>')).toEqual([sha('"ã"')]);
  });

  it('CRLF dá o mesmo hash que LF', () => {
    expect(inlineScriptHashes('<script>\r\n  c();\r\n</script>')).toEqual(inlineScriptHashes('<script>\n  c();\n</script>'));
  });

  it('sem script inline devolve []', () => {
    expect(inlineScriptHashes('<head><script src="/a.js"></script></head>')).toEqual([]);
  });
});

describe('appPageCsp', () => {
  it('lista os dois hashes em script-src', () => {
    expect(appPageCsp('<head><script>a()</script><script data-x>\n  b();\n</script></head>')).toBe(
      "default-src 'self'; script-src 'self' 'sha256-qVpDBgj7bpq5hMAcGp3AOc79J3Y1Z4HvySTwKrWDoy4=' 'sha256-vJZYjneEF8LRio5tFk2+HT+ejJJK2TwIJsCCMksNLhE='; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: cid: https:; media-src blob:; font-src 'self' data:; connect-src 'self'; frame-src blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; manifest-src 'self'; worker-src 'none'",
    );
  });

  it("sem script inline, script-src é só 'self'", () => {
    expect(appPageCsp('<head></head>')).toBe(
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: cid: https:; media-src blob:; font-src 'self' data:; connect-src 'self'; frame-src blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; manifest-src 'self'; worker-src 'none'",
    );
  });
});

describe('injectOriginTags', () => {
  const html = '<html><head><title>x</title></head><body></body></html>';
  const tags = [
    '    <meta property="og:url" content="https://faculdoug.exemplo.ts.net/" />',
    '    <meta property="og:image" content="https://faculdoug.exemplo.ts.net/og-image.png" />',
    '    <meta property="og:image:type" content="image/png" />',
    '    <meta property="og:image:width" content="1200" />',
    '    <meta property="og:image:height" content="630" />',
    '    <meta property="og:image:alt" content="FaculDoug: GURI e Moodle num só lugar" />',
    '    <meta name="twitter:image" content="https://faculdoug.exemplo.ts.net/og-image.png" />',
  ];

  it('com origem pública, põe as sete tags antes de </head>, na ordem, uma vez cada', () => {
    const out = injectOriginTags(html, 'https://faculdoug.exemplo.ts.net');
    let last = -1;
    for (const tag of tags) {
      const at = out.indexOf(tag);
      expect(at, tag).toBeGreaterThan(last);
      expect(out.indexOf(tag, at + 1), tag).toBe(-1);
      last = at;
    }
    expect(last).toBeLessThan(out.indexOf('</head>'));
  });

  it('sem origem pública, devolve o mesmo texto', () => {
    expect(injectOriginTags(html, null)).toBe(html);
  });
});

describe('publicHeaders', () => {
  function appWith(publicOrigin: string | null) {
    const app = new Hono();
    app.use('*', ...publicHeaders({ publicOrigin }));
    app.get('/ok', (c) => c.text('ok'));
    app.get('/pagina', (c) => c.html('<p>', 200, { 'content-security-policy': "default-src 'self'" }));
    app.get('/erro', () => {
      throw new Error('x');
    });
    app.onError((_e, c) => c.json({ error: 'internal' }, 500));
    return app;
  }
  const get = (app: Hono, path: string, host = '127.0.0.1:4317') => app.request(`http://${host}${path}`, { headers: { Host: host } });

  it('/ok e o 500 de /erro levam os cabeçalhos fixos e a CSP padrão', async () => {
    const app = appWith(null);
    const ok = await get(app, '/ok');
    expect(ok.status).toBe(200);
    expectFixed(ok);
    expect(ok.headers.get('content-security-policy')).toBe(DEFAULT_CSP);
    const erro = await get(app, '/erro');
    expect(erro.status).toBe(500);
    expectFixed(erro);
    expect(erro.headers.get('content-security-policy')).toBe(DEFAULT_CSP);
    expect(DEFAULT_CSP).toBe("default-src 'none'; frame-ancestors 'none'");
  });

  it('/pagina mantém a CSP que o handler pôs', async () => {
    const res = await get(appWith(null), '/pagina');
    expect(res.headers.get('content-security-policy')).toBe("default-src 'self'");
  });

  it('HSTS só no host de faculdoug.exemplo.ts.net', async () => {
    const app = appWith('https://faculdoug.exemplo.ts.net');
    expect((await get(app, '/ok', 'faculdoug.exemplo.ts.net')).headers.get('strict-transport-security')).toBe('max-age=31536000');
    expect((await get(app, '/ok', '127.0.0.1:4317')).headers.has('strict-transport-security')).toBe(false);
  });

  it('HSTS no host público fora de ts.net', async () => {
    const app = appWith('https://faculdoug.exemplo.org');
    expect((await get(app, '/ok', 'faculdoug.exemplo.org')).headers.get('strict-transport-security')).toBe('max-age=31536000');
    expect((await get(app, '/ok', 'faculdoug.exemplo.ts.net')).headers.has('strict-transport-security')).toBe(false);
  });

  it('sem origem pública, nunca há HSTS', async () => {
    const app = appWith(null);
    expect((await get(app, '/ok', 'faculdoug.exemplo.ts.net')).headers.has('strict-transport-security')).toBe(false);
    expect((await get(app, '/ok', '127.0.0.1:4317')).headers.has('strict-transport-security')).toBe(false);
  });
});
