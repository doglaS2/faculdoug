import { describe, expect, it } from 'vitest';
import { buildMailSrcdoc, hasImages, MAIL_IFRAME_SANDBOX, mailCsp, mailLookCss, stripActiveTags } from './mail-html';

describe('stripActiveTags', () => {
  it('remove meta refresh, base, link, form, script e iframe, sem diferença de maiúsculas', () => {
    const html =
      '<META HTTP-EQUIV="refresh" content="0;url=https://exemplo.org/"><meta charset="x">' +
      '<Base href="https://exemplo.org/"><LINK rel="stylesheet" href="https://exemplo.org/a.css">' +
      '<FORM action="https://exemplo.org/roubo"><input name="senha"></Form>' +
      '<SCRIPT type="text/javascript">alert(1)</ScRiPt>' +
      '<IFRAME src="https://exemplo.org/"><p>dentro</p></iFrame>' +
      '<p>fica</p>';
    expect(stripActiveTags(html)).toBe('<input name="senha"><p>fica</p>');
  });

  it('script sem fechamento e script com espaço no fechamento também saem', () => {
    expect(stripActiveTags('<p>a</p><script src="x.js">')).toBe('<p>a</p>');
    expect(stripActiveTags('<script>x()</script >b')).toBe('b');
  });

  it('tag remontada pela remoção de outra também sai (achado da auditoria G2)', () => {
    expect(stripActiveTags('<me<form>ta http-equiv="refresh" content="0;url=https://exemplo.org/">ok')).toBe('ok');
    expect(stripActiveTags('<scr<script>x</script>ipt>alert(1)</script>fim')).toBe('alert(1)fim');
    expect(stripActiveTags('<ba<link>se href="https://exemplo.org/"><p>a</p>')).toBe('<p>a</p>');
  });

  it('não mexe em texto comum nem em tags parecidas', () => {
    expect(stripActiveTags('<p>metadados e baseline</p><linkedin>')).toBe('<p>metadados e baseline</p><linkedin>');
  });
});

describe('srcdoc e CSP', () => {
  it('sandbox exato do design', () => {
    expect(MAIL_IFRAME_SANDBOX).toBe('allow-popups allow-popups-to-escape-sandbox');
  });

  it('CSP sem https: em img-src e com form-action none; com imagens, img-src data: cid: https:', () => {
    expect(mailCsp(false)).toBe("default-src 'none'; style-src 'unsafe-inline'; img-src data: cid:; font-src data:; form-action 'none'");
    expect(mailCsp(true)).toContain('img-src data: cid: https:;');
  });

  it('monta o documento do design com o HTML limpo dentro do body', () => {
    const doc = buildMailSrcdoc('<meta http-equiv="refresh" content="0"><p>oi</p>', false);
    expect(doc).toBe(
      '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data: cid:; font-src data:; form-action \'none\'">' +
        `<base target="_blank"><style>${mailLookCss('light')}</style></head><body><p>oi</p></body></html>`,
    );
    expect(doc).not.toContain('refresh');
  });

  it('aparências: claro com fundo levemente tingido; escuro adaptado neutraliza as cores do e-mail; original branco', () => {
    const light = buildMailSrcdoc('<p style="color:#000">oi</p>', false, 'light');
    expect(light).toContain('color-scheme:light');
    expect(light).toContain('body{background:#F5F6FB;color:#111439}');
    const dark = buildMailSrcdoc('<p style="color:#000;background:#fff">oi</p>', false, 'dark');
    expect(dark).toContain('color-scheme:dark');
    // `!important` no body: um `body{background:#fff}` do próprio e-mail não volta a pintar o fundo de branco
    expect(dark).toContain('html,body{background:#16162A!important;color:#E7E8F2!important}');
    expect(dark).toContain('body *{color:inherit!important;background-color:transparent!important;');
    expect(dark).toContain('a,a *{color:#C4B5FD!important}');
    const original = buildMailSrcdoc('<p>oi</p>', false, 'original');
    expect(original).toContain('body{background:#fff;color:#111439}');
    expect(original).not.toContain('!important');
    // barra de rolagem do iframe nos valores de --scrollbar-thumb de globals.css (o iframe não herda as variáveis)
    expect(light).toContain('html{scrollbar-width:thin;scrollbar-color:rgb(65 81 125 / 0.45) transparent}');
    expect(original).toContain('html{scrollbar-width:thin;scrollbar-color:rgb(65 81 125 / 0.45) transparent}');
    expect(dark).toContain('html{scrollbar-width:thin;scrollbar-color:rgb(158 178 232 / 0.4) transparent}');
    // Chromium: a mesma barra estilizada do app, sem setas, só com ponteiro fino
    expect(light).toContain('::-webkit-scrollbar-thumb{border:3.5px solid transparent;border-radius:999px;background:rgb(65 81 125 / 0.45) padding-box}');
    expect(dark).toContain('background:rgb(158 178 232 / 0.4) padding-box');
    expect(dark).toContain('::-webkit-scrollbar-button,::-webkit-scrollbar-corner{display:none');
    // a aparência nunca afrouxa a segurança: mesma CSP e as tags ativas continuam fora
    for (const doc of [light, dark, original]) {
      expect(doc).toContain("form-action 'none'");
      expect(doc).toContain('img-src data: cid:;');
    }
    expect(buildMailSrcdoc('<script>x</script><p>oi</p>', false, 'dark')).not.toContain('<script');
  });

  it('hasImages só com <img', () => {
    expect(hasImages('<p><IMG src="x"></p>')).toBe(true);
    expect(hasImages('<p>imagem</p>')).toBe(false);
  });
});
