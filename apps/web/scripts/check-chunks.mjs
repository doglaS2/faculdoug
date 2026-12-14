// `pnpm --filter web check:chunks`: lê dist/.vite/manifest.json e falha (código ≠ 0) se algum chunk alcançável a
// partir da entrada (index.html, que carrega as rotas /app/*) importar o chunk da landing, gsap, lenis, @paper-design
// ou o motor scrollcraft (design.md §13.4, "Fora do port"). Só os imports estáticos contam: a landing entra por
// React.lazy. O CSS da landing precisa sair num arquivo só: a folha é desligada fora da rota pelo marcador
// html.sc-landing, que acha uma folha só.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LANDING_SRC = 'src/routes/landing/LandingPage.tsx';
const FORBIDDEN = /gsap|lenis|@paper-design|scrollcraft/i;

/** Chaves do manifest alcançáveis por imports estáticos a partir das entradas. */
export function reachableFromEntries(manifest) {
  const seen = new Set();
  const stack = Object.keys(manifest).filter((k) => manifest[k].isEntry);
  while (stack.length > 0) {
    const key = stack.pop();
    if (seen.has(key) || !manifest[key]) continue;
    seen.add(key);
    for (const dep of manifest[key].imports ?? []) stack.push(dep);
  }
  return seen;
}

/** Lista de problemas; vazia quando os chunks de /app/* não alcançam a landing nem as bibliotecas proibidas. */
export function checkManifest(manifest) {
  const problems = [];
  const entries = Object.keys(manifest).filter((k) => manifest[k].isEntry);
  if (entries.length === 0) problems.push('manifest sem entrada (isEntry)');
  const landing = manifest[LANDING_SRC];
  if (!landing) problems.push(`chunk da landing (${LANDING_SRC}) não está no manifest`);
  else if (!landing.isDynamicEntry) problems.push('a landing não é carregada por import dinâmico (React.lazy)');
  if (landing && (landing.css ?? []).length !== 1) {
    problems.push(`o CSS da landing deveria sair em exatamente um arquivo, saiu em ${(landing.css ?? []).length}`);
  }
  for (const key of reachableFromEntries(manifest)) {
    const chunk = manifest[key];
    if (key === LANDING_SRC || (landing && chunk.file === landing.file)) {
      problems.push(`o chunk da landing é alcançável a partir das rotas /app/* (via ${key})`);
    }
    for (const label of [key, chunk.file, chunk.name, chunk.src].filter(Boolean)) {
      if (FORBIDDEN.test(label)) problems.push(`chunk alcançável a partir de /app/* importa ${label.match(FORBIDDEN)[0]} (${key})`);
    }
  }
  return [...new Set(problems)];
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const path = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', '.vite', 'manifest.json');
  if (!existsSync(path)) {
    console.error(`check:chunks: ${path} não existe. Rode \`pnpm build\` primeiro.`);
    process.exit(2);
  }
  const problems = checkManifest(JSON.parse(readFileSync(path, 'utf8')));
  if (problems.length > 0) {
    for (const p of problems) console.error(`check:chunks: ${p}`);
    process.exit(1);
  }
  console.log('check:chunks: ok (nenhum chunk de /app/* alcança a landing, gsap, lenis, @paper-design ou scrollcraft; CSS da landing num arquivo só)');
}
