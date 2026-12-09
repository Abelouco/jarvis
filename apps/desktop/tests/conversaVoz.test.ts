import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
const inicio = main.indexOf('type ModoVoz =');
const fim = main.indexOf('function estadoDoNucleo()', inicio);
assert.ok(inicio >= 0 && fim > inicio);
const script = ts.transpileModule(main.slice(inicio, fim), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

function montar() {
  let responder = (_m: { conversation_id: string; content: string }, _voz: boolean, _fala: string) => {};
  let terminar = () => {};
  let fimGravacao = () => {};
  let responderEnvio = () => {};
  const atividade = { gravacoes: 0, cortou: 0, cancelou: 0 };
  let vazio = false;
  let destravar: (() => void) | undefined;
  let segurar = false;
  const globais = {
    tela: 'painel', aba: 'conversa', nucleo: null,
    document: { hidden: false, querySelector: () => null, addEventListener: () => {} },
    estadoVoz: async () => ({ firme: true }), prepararVoz: () => {},
    chatTravadoPorChaves: () => false, paraFala: (x: string) => x,
    falar: (_x: string, _p: () => void, f: () => void) => { terminar = f; },
    calar: () => { atividade.cortou++; },
    gravar: async ({ aoTerminar }: { aoTerminar: () => void }) => {
      atividade.gravacoes++;
      fimGravacao = aoTerminar;
      if (segurar) await new Promise<void>((ok) => { destravar = ok; });
      return {
        parar: async () => vazio ? null : {},
        cancelar: () => { atividade.cancelou++; },
      };
    },
    jarvis: { chat: {
      estado: () => ({ pensando: false }),
      aoResponder: (f: typeof responder) => { responder = f; },
      idAtual: async () => 'atual',
      transcrever: async () => 'Qual é o diagnóstico?',
      enviar: () => new Promise<boolean>((ok) => {
        responderEnvio = () => {
          responder({ conversation_id: 'atual', content: 'Tudo pronto.' }, true, 'Tudo pronto.');
          ok(true);
        };
      }),
    } },
  };
  const vm = runInNewContext(script + '\n({ alternarVoz, finalizarGravacao })', globais) as {
    alternarVoz(): Promise<void>;
    finalizarGravacao(): Promise<void>;
  };
  const espera = async () => new Promise<void>((ok) => setImmediate(ok));
  const falarAgora = async () => {
    await vm.alternarVoz();
    const envio = vm.finalizarGravacao();
    await espera();
    responderEnvio();
    await envio;
  };
  return { vm, atividade, espera, falarAgora, fim: () => terminar(),
    silencioso: () => { vazio = true; fimGravacao(); },
    segurar: () => { segurar = true; }, destravar: () => destravar?.() };
}

test('mantém o modo ativo entre turnos mesmo se não houver áudio capturado', async () => {
  const c = montar();
  await c.falarAgora();
  assert.equal(c.atividade.gravacoes, 1);
  c.fim();
  await c.espera();
  assert.equal(c.atividade.gravacoes, 2);
  c.silencioso();
  await c.espera();
  assert.equal(c.atividade.gravacoes, 3);
  await c.vm.alternarVoz();
  assert.equal(c.atividade.cancelou, 1);
});

test('o mesmo botão corta a resposta e desliga sem abrir outra escuta', async () => {
  const c = montar();
  await c.falarAgora();
  await c.vm.alternarVoz();
  assert.equal(c.atividade.cortou, 1);
  c.fim();
  await c.espera();
  assert.equal(c.atividade.gravacoes, 1);
});

test('desligar pelo botão enquanto o microfone abre cancela a captura atrasada', async () => {
  const c = montar();
  c.segurar();
  const pendente = c.vm.alternarVoz();
  await c.vm.alternarVoz();
  c.destravar();
  await pendente;
  assert.equal(c.atividade.gravacoes, 1);
  assert.equal(c.atividade.cancelou, 1);
});

test('modo voz não registra atalhos próprios de teclado', () => {
  assert.doesNotMatch(script, /keydown|ctrlKey|Escape/);
});
