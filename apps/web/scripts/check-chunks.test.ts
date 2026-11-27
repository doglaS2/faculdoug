import { describe, expect, it } from 'vitest';
import { checkManifest, LANDING_SRC, reachableFromEntries, type Manifest } from './check-chunks.mjs';

// Manifest falso no formato do Vite (build.manifest: true).
const base = (): Manifest => ({
  'index.html': { file: 'assets/index-a.js', src: 'index.html', isEntry: true, imports: ['_vendor-b.js'], dynamicImports: [LANDING_SRC, 'src/routes/login/LoginPage.tsx'] },
  '_vendor-b.js': { file: 'assets/vendor-b.js', name: 'vendor' },
  [LANDING_SRC]: { file: 'assets/LandingPage-c.js', src: LANDING_SRC, isDynamicEntry: true, imports: ['_vendor-b.js', '_LoginPanel-d.js'] },
  '_LoginPanel-d.js': { file: 'assets/LoginPanel-d.js', name: 'LoginPanel' },
  'src/routes/login/LoginPage.tsx': { file: 'assets/LoginPage-e.js', src: 'src/routes/login/LoginPage.tsx', isDynamicEntry: true, imports: ['_LoginPanel-d.js'] },
});

describe('check-chunks', () => {
  it('manifest com a landing só por import dinâmico passa', () => {
    expect(checkManifest(base())).toEqual([]);
    expect([...reachableFromEntries(base())].sort()).toEqual(['_vendor-b.js', 'index.html']);
  });

  it('falha quando a entrada importa a landing estaticamente', () => {
    const m = base();
    m['index.html']!.imports!.push(LANDING_SRC);
    expect(checkManifest(m).join('\n')).toMatch(/chunk da landing é alcançável/);
  });

  it('falha quando um chunk alcançável é de gsap, lenis ou @paper-design', () => {
    const m = base();
    m['_gsap-f.js'] = { file: 'assets/gsap-f.js', name: 'gsap' };
    m['_vendor-b.js']!.imports = ['_gsap-f.js'];
    expect(checkManifest(m).join('\n')).toMatch(/importa gsap/);
  });

  it('falha quando a landing não está no manifest ou não é entrada dinâmica', () => {
    const m = base();
    delete m[LANDING_SRC];
    expect(checkManifest(m).join('\n')).toMatch(/não está no manifest/);
    const n = base();
    n[LANDING_SRC]!.isDynamicEntry = false;
    expect(checkManifest(n).join('\n')).toMatch(/import dinâmico/);
  });
});
