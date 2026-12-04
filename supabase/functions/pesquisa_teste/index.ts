// Ferramenta do Claude para conferir a pesquisa no ar antes de pedir teste ao dono.
// Só as perguntas fixas de perguntas.json (?i=0..9). Publicar só na hora do teste e apagar logo depois
// (gasta créditos do Tavily). Devolve { resposta, palavras, ms, tem_tudo, nota }.
import { buscar } from '../ia_conversar/busca.ts';
import { normalizar } from '../ia_conversar/sensivel.ts';
import { redigir } from '../ia_conversar/pesquisa/redigir.ts';
import { conversarGrande, MAX_CHARS_GROQ } from '../ia_conversar/pesquisa/llm.ts';
import { MAX_CHARS_PASSAGENS } from '../ia_conversar/pesquisa/orcamento.ts';
import { conversar } from '../ia_conversar/provedores.ts';
import perguntas from './perguntas.json' with { type: 'json' };

interface Pergunta {
  pergunta: string;
  deve_ter: string[];
  max_palavras: number;
}
const PERGUNTAS = perguntas as Pergunta[];

const PROMPT_NOTA = 'Dê notas de 0 a 10 para a resposta: "certa" (bate com as fontes e responde o que foi perguntado), "direta" (1ª frase responde, sem enrolação) e "enxuta" (sem nada desnecessário). JSON: {"certa":n,"direta":n,"enxuta":n,"motivo":"1 frase"}.';

/** Nota do Gemini (conversarGrande, JSON). Null quando não der para ler a nota. */
async function notar(pergunta: string, fontes: string, resposta: string): Promise<unknown> {
  const r = await conversarGrande(conversar, [
    { role: 'system', content: PROMPT_NOTA },
    { role: 'user', content: `PERGUNTA: ${pergunta}\n\nFONTES:\n${fontes}\n\nRESPOSTA:\n${resposta}` },
  ], { json: true, temperatura: 0, maxTokens: 300 });
  if (!r.ok) return null;
  try {
    return JSON.parse(r.texto.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  const i = Number(new URL(req.url).searchParams.get('i') ?? '0');
  const item = Number.isInteger(i) ? PERGUNTAS[i] : undefined;
  if (!item) return new Response('pergunta inválida', { status: 400 });
  const pergunta = item.pergunta;
  const t0 = Date.now();
  const historico = [{ role: 'user' as const, content: pergunta }];
  const r = await buscar(historico, [], undefined, {});
  const final = await redigir({
    trechos: r.trechos, entendimento: r.entendimento, pergunta, suficiencia: r.suficiencia, orc: r.orc,
    rodadas: r.rodadas, creditos: r.creditos,
    escritor: async (bloco) => {
      for (const prov of ['gemini', 'groq'] as const) {
        const c = await conversar(prov, [{ role: 'system', content: prov === 'groq' ? bloco.slice(0, MAX_CHARS_GROQ) : bloco }, ...historico], { temperatura: 0.2, maxTokens: 2200, timeoutMs: prov === 'gemini' ? 50_000 : undefined });
        if (c.ok) return { provedor: prov, texto: c.texto, modelo: c.modelo };
      }
      return null;
    },
  });

  const resposta = final?.texto ?? '';
  const tem_tudo = item.deve_ter.every((t) => normalizar(resposta).includes(normalizar(t)));
  const palavras = resposta.split(/\s+/).filter(Boolean).length;
  const fontes = r.trechos.map((t, k) => `[${k + 1}] ${t.titulo}\n${t.conteudo}`).join('\n\n').slice(0, MAX_CHARS_PASSAGENS);
  const nota = resposta ? await notar(pergunta, fontes, resposta) : null;

  return Response.json({
    resposta: resposta || null, palavras, ms: Date.now() - t0, tem_tudo, nota,
  });
});
