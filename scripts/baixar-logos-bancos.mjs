// Baixa, uma vez, o logo de cada banco de apps/desktop/src/bancos.ts.
// Ordem: apple-touch-icon do site e, se não servir, o favicon do Google em 128 px.
// Rode na raiz: node scripts/baixar-logos-bancos.mjs
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const destino = join(raiz, 'apps', 'desktop', 'src', 'assets', 'bancos');
const fonte = await readFile(join(raiz, 'apps', 'desktop', 'src', 'bancos.ts'), 'utf8');
const bancos = [...fonte.matchAll(/id:\s*'([^']+)'[\s\S]*?dominio:\s*'([^']+)'/g)].map((m) => ({ id: m[1], dominio: m[2] }));

const ehPng = (buf) => buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
const ehJpg = (buf) => buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8;
const medidaPng = (buf) => ({ w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });

function medidaJpg(buf) {
  let i = 2;
  while (i < buf.length - 8) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xc0 || m === 0xc1 || m === 0xc2) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    const len = buf.readUInt16BE(i + 2);
    i += 2 + len;
  }
  return null;
}

async function obter(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'user-agent': 'Mozilla/5.0', accept: 'image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5' },
    });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (ehPng(buf)) {
      const m = medidaPng(buf);
      return m.w >= 128 && m.h >= 128 ? { buf, origem: 'png', ...m } : null;
    }
    if (ehJpg(buf)) {
      const m = medidaJpg(buf);
      return m && m.w >= 128 && m.h >= 128 ? { buf, origem: 'jpg', ...m } : null;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function iconeDoSite(dominio) {
  const direto = await obter(`https://${dominio}/apple-touch-icon.png`);
  if (direto) return direto;
  try {
    const r = await fetch(`https://${dominio}/`, { redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0' } });
    const html = await r.text();
    const hrefs = new Set();
    for (const m of html.matchAll(/rel=["'][^"']*apple-touch-icon[^"']*["'][^>]*href=["']([^"']+)/gi)) hrefs.add(m[1]);
    for (const m of html.matchAll(/href=["']([^"']+)["'][^>]*rel=["'][^"']*apple-touch-icon/gi)) hrefs.add(m[1]);
    for (const href of hrefs) {
      const url = new URL(href, `https://${dominio}/`).href;
      const img = await obter(url);
      if (img) return img;
    }
  } catch { /* segue para o Google */ }
  return null;
}

async function gravarPng(buf, origem, arquivo) {
  if (origem === 'png') {
    await writeFile(arquivo, buf);
    return;
  }
  const tmp = `${arquivo}.jpg`;
  await writeFile(tmp, buf);
  const aspas = (p) => p.replace(/'/g, "''");
  const ps = `
Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Image]::FromFile('${aspas(tmp)}')
$img.Save('${aspas(arquivo)}', [System.Drawing.Imaging.ImageFormat]::Png)
$img.Dispose()
`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8' });
  await unlink(tmp).catch(() => {});
  if (r.status !== 0) throw new Error(r.stderr || 'conversão');
}

await mkdir(destino, { recursive: true });
const sem = [];
async function um(b) {
  const oficial = await iconeDoSite(b.dominio);
  const img = oficial ?? await obter(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(b.dominio)}&sz=128`);
  if (!img) {
    sem.push(b.id);
    console.log(`sem logo: ${b.id}`);
    return;
  }
  const arquivo = join(destino, `${b.id}.png`);
  await gravarPng(img.buf, img.origem, arquivo);
  console.log(`ok ${b.id} ${img.w}x${img.h} ${oficial ? 'site' : 'google'} ${img.origem}`);
}
const fila = [...bancos];
const n = 6;
await Promise.all(Array.from({ length: n }, async () => {
  while (fila.length) await um(fila.shift());
}));
console.log(`prontos ${bancos.length - sem.length}/${bancos.length}`);
if (sem.length) console.log(`faltaram: ${sem.join(', ')}`);
