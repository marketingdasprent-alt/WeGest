import { describe, expect, it } from 'vitest';

import { nomeFicheiroStorage } from './nomeFicheiroStorage';

// A regra do Storage (supabase/storage, src/storage/limits.ts).
const ACEITE = /^[A-Za-z0-9_/!.*'() &$=@;:+,?-]*$/;

describe('nomeFicheiroStorage', () => {
  it.each([
    ['Fatura-Recibo nº 12 – Dezembro.pdf', 'Fatura-Recibo_n_12_Dezembro.pdf'],
    ['Captura de ecrã 2026-12-29.PNG', 'Captura_de_ecra_2026-12-29.png'],
    ['Declaração [1].pdf', 'Declaracao_1.pdf'],
    ['recibo.pdf', 'recibo.pdf'],
    ['documento', 'documento'],
    ['领收.pdf', 'ficheiro.pdf'],
  ])('%s', (nome, esperado) => {
    expect(nomeFicheiroStorage(nome)).toBe(esperado);
    expect(nomeFicheiroStorage(nome)).toMatch(ACEITE);
  });
});
