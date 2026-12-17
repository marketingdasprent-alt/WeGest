import { describe, expect, it } from 'vitest';
import { escolherDataFecho } from './useDataFechoContrato';

const SABADO = '2026-11-28T18:00:00+00:00';
const PREVISTA = '2026-12-05T10:00:00+00:00';

const contrato = {
  regime: 'rent_a_car',
  estado_operacional: 'fechado',
  tipo_fecho: 'devolvido',
  data_fim: PREVISTA,
};

describe('escolherDataFecho', () => {
  it('devolve a data escolhida no fecho (#688: fechado quarta, terminou sábado)', () => {
    expect(
      escolherDataFecho(contrato, { data_inicio: SABADO, descricao: 'Fecho do contrato #688' })
    ).toBe(SABADO);
  });

  it('aceita a data escolhida igual à prevista quando o evento é do fecho', () => {
    expect(
      escolherDataFecho(contrato, {
        data_inicio: PREVISTA,
        descricao: 'x — Fecho do contrato #688',
      })
    ).toBe(PREVISTA);
  });

  it('mantém a data quando a descrição do evento foi trocada pelas observações', () => {
    expect(escolherDataFecho(contrato, { data_inicio: SABADO, descricao: 'nota' })).toBe(SABADO);
  });

  it('não dá a data prevista como real', () => {
    expect(
      escolherDataFecho(contrato, {
        data_inicio: '2026-12-05T10:00:00Z',
        descricao: 'Gerado automaticamente pelo contrato #688',
      })
    ).toBeNull();
  });

  it('TVDE: sem recolha prevista, a data do evento é sempre a do fecho', () => {
    expect(
      escolherDataFecho(
        { ...contrato, regime: 'tvde', data_fim: SABADO },
        { data_inicio: SABADO, descricao: 'nota' }
      )
    ).toBe(SABADO);
  });

  it('sem fecho pelo diálogo, reaberto, cancelado ou sem evento: nada', () => {
    const ev = { data_inicio: SABADO, descricao: 'Fecho do contrato #688' };
    expect(escolherDataFecho({ ...contrato, tipo_fecho: null }, ev)).toBeNull();
    expect(escolherDataFecho({ ...contrato, estado_operacional: 'em_curso' }, ev)).toBeNull();
    expect(escolherDataFecho({ ...contrato, estado_operacional: 'cancelado' }, ev)).toBeNull();
    expect(escolherDataFecho(contrato, null)).toBeNull();
  });
});
