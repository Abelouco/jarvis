// Ícone do app oficial na Google Play (512 px, quadrado) para os bancos sem logo bom.
// Salva em D:\Temp\logos\play\<id>.png para conferir de olho antes de usar no app.
import { mkdirSync, writeFileSync } from 'node:fs';

const destino = 'D:/Temp/logos/play';
mkdirSync(destino, { recursive: true });

const busca = {
  'banco-do-brasil': 'Banco do Brasil',
  pagbank: 'PagBank',
  next: 'next banco',
  xp: 'XP Investimentos',
  btg: 'BTG Pactual banking',
  original: 'Banco Original',
  banrisul: 'Banrisul',
  will: 'Will Bank',
  agibank: 'Agibank',
  digio: 'digio',
  sicredi: 'Sicredi',
};

const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Accept-Language': 'pt-BR' };

for (const [id, q] of Object.entries(busca)) {
  try {
    const html = await (await fetch(`https://play.google.com/store/search?q=${encodeURIComponent(q)}&c=apps&hl=pt_BR&gl=BR`, { headers: UA })).text();
    const pkg = html.match(/\/store\/apps\/details\?id=([\w.]+)/)?.[1];
    if (!pkg) { console.log(`${id}: sem app`); continue; }
    const pag = await (await fetch(`https://play.google.com/store/apps/details?id=${pkg}&hl=pt_BR&gl=BR`, { headers: UA })).text();
    const titulo = pag.match(/<meta property="og:title" content="([^"]+)"/)?.[1] ?? '';
    const img = pag.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
    if (!img) { console.log(`${id}: sem ícone (${pkg})`); continue; }
    const url = img.replace(/=[ws]\d+[^"]*$/, '') + '=s256';
    const buf = Buffer.from(await (await fetch(url, { headers: UA })).arrayBuffer());
    writeFileSync(`${destino}/${id}.png`, buf);
    console.log(`${id}: ${pkg} · ${titulo}`);
  } catch (e) {
    console.log(`${id}: erro ${e instanceof Error ? e.message : e}`);
  }
}
