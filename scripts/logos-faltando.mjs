// Tenta várias fontes para os logos que o baixar-logos-bancos.mjs não achou.
// Salva candidatos em D:\Temp\logos (para conferir de olho) — não mexe no app.
import { mkdirSync, writeFileSync } from 'node:fs';

const destino = 'D:/Temp/logos';
mkdirSync(destino, { recursive: true });

const bancos = {
  'banco-do-brasil': ['bb.com.br', 'www.bb.com.br'],
  bradesco: ['banco.bradesco', 'www.bradesco.com.br'],
  pagbank: ['pagbank.com.br', 'pagseguro.uol.com.br'],
  next: ['next.me', 'www.next.me'],
  'mercado-pago': ['www.mercadopago.com.br', 'mercadopago.com'],
  xp: ['www.xpi.com.br', 'xpi.com.br'],
  btg: ['www.btgpactual.com', 'www.btgpactualdigital.com'],
  original: ['www.original.com.br'],
  banrisul: ['www.banrisul.com.br'],
  will: ['www.willbank.com.br'],
  agibank: ['www.agibank.com.br'],
  digio: ['www.digio.com.br'],
  sicredi: ['www.sicredi.com.br'],
  ame: ['www.amedigital.com'],
};

const fontes = (d) => [
  `https://${d}/apple-touch-icon.png`,
  `https://${d}/apple-touch-icon-precomposed.png`,
  `https://www.google.com/s2/favicons?domain=${d}&sz=256`,
  `https://icon.horse/icon/${d}`,
];

function largura(buf) {
  // PNG: largura nos bytes 16..19
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50) return buf.readUInt32BE(16);
  return 0;
}

for (const [id, dominios] of Object.entries(bancos)) {
  let melhor = null;
  for (const d of dominios) {
    for (const url of fontes(d)) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (!r.ok) continue;
        const buf = Buffer.from(await r.arrayBuffer());
        const w = largura(buf);
        if (w && (!melhor || w > melhor.w)) melhor = { w, buf, url };
      } catch { /* próxima fonte */ }
    }
  }
  if (melhor) {
    writeFileSync(`${destino}/${id}.png`, melhor.buf);
    console.log(`${id}: ${melhor.w}px  ${melhor.url}`);
  } else console.log(`${id}: NADA`);
}
