import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { guiaCompra } from '../src/guiaCompra.ts';

type Classe = 'acao' | 'fii' | 'tesouro';
type Ativo = { ticker: string; nome: string };
type Guia = ReturnType<typeof guiaCompra>;

const acaoAlfa: Ativo = { ticker: 'ALFA3', nome: 'Alfa Ficticia ON' };
const acaoBeta: Ativo = { ticker: 'BETA4', nome: 'Beta Ficticia PN' };
const fiiLog: Ativo = { ticker: 'LOGF11', nome: 'FII Logistica Ficticio' };
const fiiShop: Ativo = { ticker: 'SHOP11', nome: 'FII Shoppings Ficticio' };

const vencimentoIpca = '15/05/2035';
const nomeIpca = `Tesouro IPCA+ ${vencimentoIpca}`;
const vencimentoSelic = '01/03/2029';
const nomeSelic = `Tesouro Selic ${vencimentoSelic}`;
const tesouroIpca: Ativo = { ticker: 'CODXYZ2035', nome: nomeIpca };
const tesouroSelic: Ativo = { ticker: 'CODXYZ2029', nome: nomeSelic };

const DOMINIO: Record<Classe, string> = {
  acao: 'b3.com.br',
  fii: 'b3.com.br',
  tesouro: 'tesourodireto.com.br',
};

function textos(guia: Guia): string {
  return guia.passos.map((passo) => `${passo.titulo}\n${passo.texto}`).join('\n');
}

function urlDecodificada(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

function material(guia: Guia): string {
  return [textos(guia), guia.fonte.rotulo, urlDecodificada(guia.fonte.url)].join('\n');
}

function hostOficial(url: string, dominio: string): boolean {
  const hostname = new URL(url).hostname.toLowerCase();
  return hostname === dominio || hostname.endsWith(`.${dominio}`);
}

function assertContrato(guia: Guia, classe: Classe): void {
  assert.equal(guia.passos.length, 5);
  for (let i = 0; i < guia.passos.length; i += 1) {
    const passo = guia.passos[i];
    assert.equal(typeof passo.titulo, 'string');
    assert.equal(typeof passo.texto, 'string');
    assert.ok(passo.titulo.trim().length > 0);
    assert.ok(passo.texto.trim().length > 0);
    for (let j = i + 1; j < guia.passos.length; j += 1) {
      assert.notStrictEqual(passo, guia.passos[j]);
    }
  }
  assert.equal(typeof guia.fonte.rotulo, 'string');
  assert.ok(guia.fonte.rotulo.trim().length > 0);
  assert.equal(typeof guia.fonte.url, 'string');
  assert.equal(new URL(guia.fonte.url).protocol, 'https:');
  assert.ok(hostOficial(guia.fonte.url, DOMINIO[classe]));
  assert.equal(typeof guia.aviso, 'string');
  assert.ok(guia.aviso.trim().length > 0);
}

describe('guiaCompra', () => {
  it('entrega cinco passos preenchidos, aviso e fonte oficial HTTPS', () => {
    assertContrato(guiaCompra('acao', acaoAlfa), 'acao');
    assertContrato(guiaCompra('fii', fiiLog), 'fii');
    assertContrato(guiaCompra('tesouro', tesouroIpca), 'tesouro');
  });

  it('acoes e FIIs usam o ticker recebido e mudam de ativo para ativo', () => {
    const alfa = guiaCompra('acao', acaoAlfa);
    const beta = guiaCompra('acao', acaoBeta);
    const log = guiaCompra('fii', fiiLog);
    const shop = guiaCompra('fii', fiiShop);
    assertContrato(alfa, 'acao');
    assertContrato(beta, 'acao');
    assertContrato(log, 'fii');
    assertContrato(shop, 'fii');

    const materialAlfa = material(alfa);
    const materialBeta = material(beta);
    const materialLog = material(log);
    const materialShop = material(shop);

    assert.ok(materialAlfa.toUpperCase().includes(acaoAlfa.ticker));
    assert.ok(!materialAlfa.toUpperCase().includes(acaoBeta.ticker));
    assert.ok(materialBeta.toUpperCase().includes(acaoBeta.ticker));
    assert.ok(!materialBeta.toUpperCase().includes(acaoAlfa.ticker));
    assert.notEqual(materialAlfa, materialBeta);

    assert.ok(materialLog.toUpperCase().includes(fiiLog.ticker));
    assert.ok(!materialLog.toUpperCase().includes(fiiShop.ticker));
    assert.ok(materialShop.toUpperCase().includes(fiiShop.ticker));
    assert.ok(!materialShop.toUpperCase().includes(fiiLog.ticker));
    assert.notEqual(materialLog, materialShop);

    const misto: Ativo = { ticker: 'MISTO11', nome: 'Veiculo Ficticio' };
    const comoAcao = guiaCompra('acao', misto);
    const comoFii = guiaCompra('fii', misto);
    assertContrato(comoAcao, 'acao');
    assertContrato(comoFii, 'fii');
    assert.ok(material(comoAcao).toUpperCase().includes(misto.ticker));
    assert.ok(material(comoFii).toUpperCase().includes(misto.ticker));
    assert.notEqual(material(comoAcao), material(comoFii));
  });

  it('tesouro usa o nome inteiro e o vencimento, sem o ticker como chave de busca', () => {
    const ipca = guiaCompra('tesouro', tesouroIpca);
    const selic = guiaCompra('tesouro', tesouroSelic);
    const mesmoNomeOutroTicker = guiaCompra('tesouro', {
      ticker: 'OUTRO999',
      nome: nomeIpca,
    });
    const mesmoTickerOutroNome = guiaCompra('tesouro', {
      ticker: tesouroIpca.ticker,
      nome: nomeSelic,
    });

    assertContrato(ipca, 'tesouro');
    assertContrato(selic, 'tesouro');
    assertContrato(mesmoNomeOutroTicker, 'tesouro');
    assertContrato(mesmoTickerOutroNome, 'tesouro');

    const passosIpca = textos(ipca);
    const passosSelic = textos(selic);
    assert.ok(passosIpca.includes(nomeIpca));
    assert.ok(passosIpca.includes(vencimentoIpca));
    assert.ok(!passosIpca.includes(nomeSelic));
    assert.ok(!passosIpca.includes(vencimentoSelic));
    assert.ok(passosSelic.includes(nomeSelic));
    assert.ok(passosSelic.includes(vencimentoSelic));
    assert.ok(!passosSelic.includes(nomeIpca));
    assert.ok(!passosSelic.includes(vencimentoIpca));

    for (const [url, ticker] of [
      [ipca.fonte.url, tesouroIpca.ticker],
      [selic.fonte.url, tesouroSelic.ticker],
      [mesmoNomeOutroTicker.fonte.url, 'OUTRO999'],
      [mesmoTickerOutroNome.fonte.url, tesouroIpca.ticker],
    ] as const) {
      assert.ok(!urlDecodificada(url).toUpperCase().includes(ticker));
    }

    assert.equal(ipca.fonte.url, mesmoNomeOutroTicker.fonte.url);
    assert.deepEqual(ipca.passos, mesmoNomeOutroTicker.passos);
    assert.notStrictEqual(ipca.passos, mesmoNomeOutroTicker.passos);
    for (let i = 0; i < ipca.passos.length; i += 1) {
      assert.notStrictEqual(ipca.passos[i], mesmoNomeOutroTicker.passos[i]);
    }

    assert.ok(textos(mesmoTickerOutroNome).includes(nomeSelic));
    assert.ok(textos(mesmoTickerOutroNome).includes(vencimentoSelic));
    assert.notDeepEqual(ipca.passos, mesmoTickerOutroNome.passos);
    assert.notEqual(material(ipca), material(selic));
  });

  it('nao compartilha o mesmo array de passos entre ativos nem entre chamadas', () => {
    const primeira = guiaCompra('acao', acaoAlfa);
    const segunda = guiaCompra('acao', acaoAlfa);
    const outroAtivo = guiaCompra('acao', acaoBeta);
    const outroTipo = guiaCompra('fii', fiiLog);
    const tesouroUm = guiaCompra('tesouro', tesouroIpca);
    const tesouroDois = guiaCompra('tesouro', tesouroSelic);

    assert.equal(primeira.passos.length, 5);
    assert.equal(segunda.passos.length, 5);
    assert.equal(outroAtivo.passos.length, 5);
    assert.equal(outroTipo.passos.length, 5);
    assert.equal(tesouroUm.passos.length, 5);
    assert.equal(tesouroDois.passos.length, 5);

    assert.notStrictEqual(primeira.passos, segunda.passos);
    assert.notStrictEqual(primeira.passos, outroAtivo.passos);
    assert.notStrictEqual(primeira.passos, outroTipo.passos);
    assert.notStrictEqual(tesouroUm.passos, tesouroDois.passos);

    for (let i = 0; i < primeira.passos.length; i += 1) {
      assert.notStrictEqual(primeira.passos[i], segunda.passos[i]);
      assert.notStrictEqual(tesouroUm.passos[i], tesouroDois.passos[i]);
    }

    const titulo = segunda.passos[0].titulo;
    const texto = segunda.passos[0].texto;
    const tituloTesouro = tesouroDois.passos[0].titulo;

    primeira.passos[0].titulo = 'TITULO-MUTADO';
    primeira.passos[0].texto = 'TEXTO-MUTADO';
    primeira.passos.push({ titulo: 'passo extra', texto: 'nao pode vazar' });
    tesouroUm.passos[0].titulo = 'TITULO-TESOURO-MUTADO';
    tesouroUm.passos.pop();

    assert.equal(segunda.passos.length, 5);
    assert.equal(segunda.passos[0].titulo, titulo);
    assert.equal(segunda.passos[0].texto, texto);
    assert.equal(outroAtivo.passos.length, 5);
    assert.equal(outroTipo.passos.length, 5);
    assert.equal(tesouroDois.passos.length, 5);
    assert.equal(tesouroDois.passos[0].titulo, tituloTesouro);

    const depois = guiaCompra('acao', acaoAlfa);
    const tesouroDepois = guiaCompra('tesouro', tesouroIpca);
    assert.equal(depois.passos.length, 5);
    assert.equal(depois.passos[0].titulo, titulo);
    assert.equal(depois.passos[0].texto, texto);
    assert.notStrictEqual(depois.passos, primeira.passos);
    assert.equal(tesouroDepois.passos.length, 5);
    assert.notEqual(tesouroDepois.passos[0].titulo, 'TITULO-TESOURO-MUTADO');
    assert.notStrictEqual(tesouroDepois.passos, tesouroUm.passos);
  });
});
