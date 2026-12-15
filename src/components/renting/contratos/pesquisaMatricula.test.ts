import { describe, expect, it } from 'vitest';
import { padraoMatricula, termoDeMatricula, umaVersaoPorContrato } from './pesquisaMatricula';

describe('termoDeMatricula', () => {
  it('normaliza matrículas completas e parciais', () => {
    expect(termoDeMatricula(' BJ-50-GL ')).toBe('bj50gl');
    expect(termoDeMatricula('bj 50')).toBe('bj50');
  });

  it('ignora nomes, NIFs e termos curtos', () => {
    expect(termoDeMatricula('Dídimo')).toBeNull();
    expect(termoDeMatricula('joana')).toBeNull();
    expect(termoDeMatricula('123456789')).toBeNull();
    expect(termoDeMatricula('585')).toBeNull();
    expect(termoDeMatricula('')).toBeNull();
  });
});

describe('padraoMatricula', () => {
  it('aceita separadores entre quaisquer caracteres', () => {
    expect(padraoMatricula('bj50gl')).toBe('%b%j%5%0%g%l%');
  });
});

describe('umaVersaoPorContrato', () => {
  const v = (codigo: number, versao: number, substituido_em: string | null) => ({
    codigo,
    versao,
    substituido_em,
  });

  it('fica com a versão actual quando a viatura ainda lá está', () => {
    const actual = v(10, 3, null);
    expect(umaVersaoPorContrato([v(10, 1, '2026-10-01'), actual, v(10, 2, '2026-11-01')])).toEqual([
      actual,
    ]);
  });

  it('fica com a última versão quando a viatura saiu por troca', () => {
    const ultima = v(11, 2, '2026-11-01');
    expect(umaVersaoPorContrato([v(11, 1, '2026-10-01'), ultima])).toEqual([ultima]);
  });

  it('não junta contratos diferentes', () => {
    expect(umaVersaoPorContrato([v(1, 1, null), v(2, 1, '2026-10-01')])).toHaveLength(2);
  });
});
