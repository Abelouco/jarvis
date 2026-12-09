import test from 'node:test';
import assert from 'node:assert/strict';
import { criarDetectorFala } from '../src/detectorFala.ts';

const voz = 0.25;

test('um ruído isolado não abre o turno e a pausa nao desliga a escuta', () => {
  const d = criarDetectorFala();
  assert.equal(d.observar(300, voz), 'continuar');
  d.observar(340, 0);
  d.observar(400, voz);
  d.observar(480, 0);
  assert.equal(d.falou(), false);
  assert.equal(d.observar(20 * 60_000, 0), 'continuar');
  [1_200_100, 1_200_150, 1_200_200].forEach((t) => d.observar(t, voz));
  assert.equal(d.falou(), true);
  assert.equal(d.observar(1_201_250, 0), 'fim');
});

test('respostas curtas não são cortadas em uma hesitação breve', () => {
  const d = criarDetectorFala();
  [90, 130, 170].forEach((t) => d.observar(t, voz));
  assert.equal(d.falou(), true);
  assert.equal(d.observar(1100, 0), 'continuar');
  d.observar(1120, voz);
  assert.equal(d.observar(2019, 0), 'continuar');
  assert.equal(d.observar(2020, 0), 'fim');
});

test('uma fala curta guarda sua última sílaba suave', () => {
  const d = criarDetectorFala();
  [100, 140, 195].forEach((t) => d.observar(t, voz));
  d.observar(300, 0.10);
  assert.equal(d.observar(1349, 0), 'continuar');
  assert.equal(d.observar(1350, 0), 'fim');
});

test('o teto de 60 s fecha até um microfone com fala contínua', () => {
  const d = criarDetectorFala();
  for (let n = 50; n < 60_050; n += 50) assert.equal(d.observar(n, voz), 'continuar');
  assert.equal(d.observar(60_050, voz), 'maximo');
  assert.equal(d.observar(60_100, voz), 'maximo');
});
