// Avalia a pesquisa no ar: roda as 10 perguntas de supabase/functions/pesquisa_teste/perguntas.json
// (uma de cada vez), imprime a tabela e salva em docs/avaliacoes/AAAA-MM-DD.md.
// Uso (PowerShell, na raiz do projeto):
//   $env:PESQUISA_TESTE_URL = "https://<projeto>.supabase.co/functions/v1/pesquisa_teste"
//   $env:SUPABASE_ANON = "<chave anon>"
//   node scripts/avaliar-respostas.mjs
// A chave só vive na variável de ambiente: não é gravada no arquivo nem no git.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const URL_TESTE = process.env.PESQUISA_TESTE_URL;
const ANON = process.env.SUPABASE_ANON;
if (!URL_TESTE || !ANON) {
  console.error('Defina PESQUISA_TESTE_URL e SUPABASE_ANON (veja o cabeçalho deste arquivo).');
  process.exit(1);
}

const raiz = fileURLToPath(new URL('..', import.meta.url));
const perguntas = JSON.parse(
  await readFile(path.join(raiz, 'supabase', 'functions', 'pesquisa_teste', 'perguntas.json'), 'utf8'),
);

const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

const linhas = [];
const detalhes = [];
for (let i = 0; i < perguntas.length; i++) {
  const p = perguntas[i];
  let j = null;
  let erro = '';
  try {
    const r = await fetch(`${URL_TESTE}?i=${i}`, {
      headers: { Authorization: `Bearer ${ANON}`, apikey: ANON },
      signal: AbortSignal.timeout(170_000),
    });
    if (r.ok) j = await r.json();
    else erro = `HTTP ${r.status}`;
  } catch (e) {
    erro = e instanceof Error ? e.message : String(e);
  }
  const nota = j?.nota && typeof j.nota === 'object' ? j.nota : {};
  linhas.push({
    n: i + 1,
    palavras: j ? `${j.palavras}/${p.max_palavras}` : '-',
    tem_tudo: j ? (j.tem_tudo ? 'sim' : 'não') : '-',
    certa: nota.certa ?? '-',
    direta: nota.direta ?? '-',
    enxuta: nota.enxuta ?? '-',
    ms: j ? String(j.ms) : '-',
    erro,
  });
  detalhes.push({ n: i + 1, pergunta: p.pergunta, resposta: j?.resposta ?? '(sem resposta)', motivo: nota.motivo ?? erro });
  console.log(`${i + 1}/${perguntas.length} feita`);
}

const media = (campo) => {
  const v = linhas.map((l) => l[campo]).filter((x) => typeof x === 'number');
  return v.length ? (v.reduce((s, x) => s + x, 0) / v.length).toFixed(1) : '-';
};
const mediaMs = (() => {
  const v = linhas.map((l) => Number(l.ms)).filter((x) => Number.isFinite(x) && x > 0);
  return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : '-';
})();
const tabela = [
  '| nº | palavras/limite | tem_tudo | certa | direta | enxuta | ms |',
  '|---|---|---|---|---|---|---|',
  ...linhas.map((l) => `| ${l.n} | ${l.palavras} | ${l.tem_tudo} | ${l.certa} | ${l.direta} | ${l.enxuta} | ${l.ms} |`),
  `| **média** | | | **${media('certa')}** | **${media('direta')}** | **${media('enxuta')}** | ${mediaMs} |`,
];
const erros = linhas.filter((l) => l.erro).map((l) => `- pergunta ${l.n}: ${l.erro}`);

const pasta = path.join(raiz, 'docs', 'avaliacoes');
await mkdir(pasta, { recursive: true });
let arquivo = path.join(pasta, `${hoje}.md`);
for (let k = 2; existsSync(arquivo); k++) arquivo = path.join(pasta, `${hoje}-${k}.md`);

const corpo = [
  `# Avaliação da pesquisa, ${hoje}`,
  '',
  ...tabela,
  '',
  ...(erros.length ? ['Erros:', ...erros, ''] : []),
  '## Respostas',
  '',
  ...detalhes.flatMap((d) => [
    `### ${d.n}. ${d.pergunta}`,
    '',
    d.resposta,
    '',
    `Motivo da nota: ${d.motivo}`,
    '',
  ]),
].join('\n');
await writeFile(arquivo, corpo, 'utf8');

console.log('');
console.log(tabela.join('\n'));
if (erros.length) console.log(`\nErros:\n${erros.join('\n')}`);
console.log(`\nSalvo em ${path.relative(raiz, arquivo)}`);
