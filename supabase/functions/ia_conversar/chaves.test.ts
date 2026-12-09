// Rodar: node --test supabase/functions/ia_conversar/chaves.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carregarChaves, chaveDe, comChaves, detectarServico, impressao, type Chaves, type SbChaves } from './chaves.ts';

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

function pacote(parcial: Partial<Chaves>): Chaves {
  return {
    groq: undefined, gemini: undefined, tavily: undefined,
    cloudflare_conta: undefined, cloudflare_token: undefined,
    ...parcial,
  };
}

test('detectarServico: gsk_ é Groq, tvly- é Tavily, o resto é Gemini', () => {
  assert.equal(detectarServico('gsk_abc1234567890abcd'), 'groq');
  assert.equal(detectarServico('  gsk_abc1234567890abcd  '), 'groq');
  assert.equal(detectarServico('tvly-abc1234567890abcd'), 'tavily');
  assert.equal(detectarServico('AIzaSyAbcdefghijklmnop'), 'gemini');
  assert.equal(detectarServico('outra-chave-qualquer-123'), 'gemini');
});

test('impressao: estável, 64 hex, ignora espaços nas pontas', async () => {
  const a = await impressao('  abc  ');
  const b = await impressao('abc');
  assert.equal(a, b);
  assert.equal(a, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, await impressao('abcd'));
});

test('comChaves: execuções simultâneas não se misturam; fora dele chaveDe é undefined', async () => {
  assert.equal(chaveDe('groq'), undefined);
  assert.equal(chaveDe('cloudflare_token'), undefined);
  await Promise.all([
    comChaves(pacote({ groq: 'chave-a', tavily: 'tavily-a' }), async () => {
      await espera(40);
      assert.equal(chaveDe('groq'), 'chave-a');
      assert.equal(chaveDe('tavily'), 'tavily-a');
      assert.equal(chaveDe('gemini'), undefined);
    }),
    comChaves(pacote({ groq: 'chave-b', gemini: 'gemini-b' }), async () => {
      await espera(10);
      assert.equal(chaveDe('groq'), 'chave-b');
      assert.equal(chaveDe('gemini'), 'gemini-b');
      assert.equal(chaveDe('tavily'), undefined);
    }),
  ]);
  assert.equal(chaveDe('groq'), undefined);
  assert.equal(chaveDe('tavily'), undefined);
});

test('sem ser o dono, carregarChaves nunca devolve chave do ambiente', async () => {
  const vistos: string[] = [];
  const anterior = (globalThis as { Deno?: unknown }).Deno;
  (globalThis as { Deno?: unknown }).Deno = {
    env: {
      get(nome: string) {
        vistos.push(nome);
        if (nome === 'DONO_USER_ID') return 'conta-do-dono';
        return `ENV_${nome}`;
      },
    },
  };
  const segredos: Record<string, string> = {
    groq: 'gsk_usuario_1234567890abcd',
    gemini: 'AIzaUsuario1234567890abcd',
    tavily: 'tvly-usuario1234567890abcd',
  };
  const q = {
    select() { return q; },
    eq() { return q; },
    is() {
      return Promise.resolve({
        data: [
          { servico: 'groq', status: 'ok' },
          { servico: 'gemini', status: 'ok' },
          { servico: 'tavily', status: 'ok' },
        ],
        error: null,
      });
    },
  };
  const sb = {
    from() { return q; },
    rpc(_fn: string, args?: Record<string, unknown>) {
      const s = String(args?.p_servico ?? '');
      return Promise.resolve({ data: segredos[s] ?? null, error: null });
    },
  } as SbChaves;
  try {
    const r = await carregarChaves(sb, 'outra-conta');
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.chaves.groq, segredos.groq);
    assert.equal(r.chaves.gemini, segredos.gemini);
    assert.equal(r.chaves.tavily, segredos.tavily);
    assert.equal(r.chaves.cloudflare_conta, undefined);
    assert.equal(r.chaves.cloudflare_token, undefined);
    for (const nome of ['GROQ_API_KEY', 'GEMINI_API_KEY', 'TAVILY_API_KEY', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_AI_TOKEN']) {
      assert.equal(vistos.includes(nome), false, nome);
    }
    for (const valor of Object.values(r.chaves)) {
      assert.equal(typeof valor === 'string' && valor.startsWith('ENV_'), false);
    }
  } finally {
    if (anterior === undefined) delete (globalThis as { Deno?: unknown }).Deno;
    else (globalThis as { Deno?: unknown }).Deno = anterior;
  }
});
