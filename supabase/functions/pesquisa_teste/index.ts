// Ferramenta do Claude para conferir a pesquisa no ar antes de pedir teste ao dono.
// Só perguntas fixas. Publicar só na hora do teste e apagar logo depois (gasta créditos do Tavily).
import { buscar } from '../ia_conversar/busca.ts';
import { redigir } from '../ia_conversar/pesquisa/redigir.ts';
import { conversar } from '../ia_conversar/provedores.ts';

const PERGUNTAS = [
  'Como fazer carne seca no Medieval Dynasty?',
  'Qual a localização exata do NPC Dyter no Medieval Dynasty?',
  'Qual a melhor forma de subir Extração no Medieval Dynasty?',
];

Deno.serve(async (req) => {
  const i = Number(new URL(req.url).searchParams.get('i') ?? '0');
  const pergunta = PERGUNTAS[i];
  if (!pergunta) return new Response('pergunta inválida', { status: 400 });
  const t0 = Date.now();
  const historico = [{ role: 'user' as const, content: pergunta }];
  const r = await buscar(historico, [], undefined, {});
  const errosEsc: unknown[] = [];
  let tamBloco = 0;
  const final = await redigir({
    trechos: r.trechos, entendimento: r.entendimento, pergunta, suficiencia: r.suficiencia, orc: r.orc,
    rodadas: r.rodadas, creditos: r.creditos,
    escritor: async (bloco) => {
      tamBloco = bloco.length;
      for (const prov of ['gemini', 'groq'] as const) {
        const c = await conversar(prov, [{ role: 'system', content: prov === 'groq' ? bloco.slice(0, 16000) : bloco }, ...historico], { temperatura: 0.2, maxTokens: 2200, timeoutMs: prov === 'gemini' ? 50_000 : undefined });
        if (c.ok) return { provedor: prov, texto: c.texto, modelo: c.modelo };
        errosEsc.push(c);
      }
      return null;
    },
  });
  return Response.json({
    ms: Date.now() - t0, entendimento: r.entendimento, consultas: r.consultas, rodadas: r.rodadas, creditos: r.creditos,
    suficiencia: r.suficiencia, fontes: [...new Set(r.trechos.map((t) => t.url))],
    resposta: final?.texto ?? null, verificada: final?.verificada, conferida: r.suficiencia?.conferida, provedor: final?.provedor, errosEsc, tamBloco, nTrechos: r.trechos.length, removidas: final?.removidas,
  });
});
