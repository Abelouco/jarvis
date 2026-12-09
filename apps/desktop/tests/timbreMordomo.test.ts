import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { criarCadeiaMordomo, TIMBRE_MORDOMO } from '../src/timbreMordomo.ts';
import { INTERPRETACAO_FALADA } from '../../../supabase/functions/ia_conversar/interpretacaoFalada.ts';

type No = ReturnType<typeof criarNo>;
function criarNo(tipo: string) {
  const links: No[] = [];
  return {
    tipo, links, type: '', gain: { value: 0 }, frequency: { value: 0 }, Q: { value: 0 }, delayTime: { value: 0 },
    connect(out: No) { links.push(out); return out; },
  };
}

test('mordomo preserva o ritmo e usa efeito curto só em paralelo', () => {
  const fake = {
    createBiquadFilter: () => criarNo('filtro'),
    createDelay: () => criarNo('delay'),
    createGain: () => criarNo('gain'),
  };
  const r = criarCadeiaMordomo(fake as unknown as BaseAudioContext);
  const a = r.entrada as unknown as No, b = r.saida as unknown as No;
  const caminhos: No[][] = [];
  function visitar(n: No, antes: No[]) {
    assert(!antes.includes(n), 'sem realimentação ou eco sustentado');
    if (n === b) { caminhos.push(antes); return; }
    for (const prox of n.links) visitar(prox, [...antes, n]);
  }
  visitar(a, []);
  assert.equal(TIMBRE_MORDOMO.playbackRate, .95);
  assert.equal(caminhos.length, 2);
  const seco = caminhos.find(c => !c.some(n => n.tipo === 'delay'));
  const digital = caminhos.find(c => c.some(n => n.tipo === 'delay'));
  assert(seco && digital);
  assert.equal(seco.at(-1)?.gain.value, .91);
  assert.equal(digital.find(n => n.tipo === 'delay')?.delayTime.value, .007);
  assert.equal(digital.at(-1)?.gain.value, .09);
});

test('a interpretação mantém fatos, humor só leve e pontuação normal', () => {
  const prompt = INTERPRETACAO_FALADA.join(' ');
  assert.match(prompt, /humor seco/i);
  assert.match(prompt, /não use humor/i);
  assert.match(prompt, /nunca invente/i);
  assert.match(prompt, /evite pausas artificiais/i);
  const fala = readFileSync(new URL('../../../supabase/functions/ia_conversar/fala.ts', import.meta.url), 'utf8');
  assert.match(fala, /\.\.\.INTERPRETACAO_FALADA/);
});
