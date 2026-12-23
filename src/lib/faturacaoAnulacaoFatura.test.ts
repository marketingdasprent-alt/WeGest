import { describe, it, expect } from 'vitest';
import {
  eRespostaJaAnulada,
  escolherFaturaDaCobranca,
  faturaSoPorNotaCredito,
  hojeEmLisboa,
  mensagemFaturaComNotaCredito,
  mensagemNotaCreditoEmVezDeAnular,
  mensagemRecusaAnulacao,
  mensagemSoNotaCredito,
  notaCreditoNaResposta,
  notasCreditoDaFatura,
} from '../../supabase/functions/_shared/faturacao/anulacaoFatura';

const ft = (id: string, numero: string | null, status = 'emitida', tipo = 'FT') => ({
  id,
  numero,
  status,
  tipo,
});

describe('escolherFaturaDaCobranca', () => {
  it('prefere a fatura do número gravado na cobrança', () => {
    const r = escolherFaturaDaCobranca(
      [ft('a', '4 67/9'), ft('b', '4 67/10'), ft('n', '7 68/4', 'emitida', 'NC')],
      '4 67/10'
    );
    expect(r).toEqual({ tipo: 'fatura', fatura: ft('b', '4 67/10') });
  });

  it('sem número gravado: a única emitida', () => {
    expect(escolherFaturaDaCobranca([ft('a', '4 67/9', 'erro'), ft('b', '4 67/10')], null)).toEqual(
      {
        tipo: 'fatura',
        fatura: ft('b', '4 67/10'),
      }
    );
  });

  it('já anulada, nenhuma, ou várias emitidas sem número que desempate', () => {
    expect(escolherFaturaDaCobranca([ft('a', '4 67/9', 'anulada')], '4 67/9').tipo).toBe(
      'ja_anulada'
    );
    expect(escolherFaturaDaCobranca([], '4 67/9').tipo).toBe('nenhuma');
    expect(escolherFaturaDaCobranca([ft('a', '4 67/9'), ft('b', '4 67/10')], null)).toEqual({
      tipo: 'varias',
      numeros: ['4 67/9', '4 67/10'],
    });
  });
});

describe('notasCreditoDaFatura', () => {
  const fatura = { id: 'f1', cobranca_id: 'c1' };
  it('conta as NC ligadas à fatura ou à mesma cobrança sem referência', () => {
    const ncs = [
      { numero: '7 68/4', status: 'emitida', documento_referencia_id: 'f1', cobranca_id: 'c9' },
      { numero: '7 68/5', status: 'anulada', documento_referencia_id: null, cobranca_id: 'c1' },
      { numero: '7 68/6', status: 'erro', documento_referencia_id: 'f1', cobranca_id: 'c1' },
      { numero: '7 68/7', status: 'emitida', documento_referencia_id: 'f2', cobranca_id: 'c1' },
    ];
    expect(notasCreditoDaFatura(fatura, ncs).map((n) => n.numero)).toEqual(['7 68/4', '7 68/5']);
  });

  it('a mensagem lista as NC', () => {
    expect(
      mensagemFaturaComNotaCredito('4 67/10', [
        { numero: '7 68/4', status: 'emitida', documento_referencia_id: 'f1', cobranca_id: null },
      ])
    ).toBe(
      'A fatura 4 67/10 já tem nota de crédito (7 68/4) e não pode ser anulada: a correção tem de seguir por nota de crédito.'
    );
  });
});

describe('respostas da KeyInvoice ao anular', () => {
  it('fatura liquidada por recibo', () => {
    expect(mensagemRecusaAnulacao('4 4/225', 'Documento está considerado no recibo 9 9/17')).toBe(
      'A KeyInvoice não deixa anular a fatura 4 4/225: está liquidada pelo recibo 9 9/17. Anule primeiro o recibo e tente de novo.'
    );
  });

  it('outras recusas passam o texto dela', () => {
    expect(mensagemRecusaAnulacao('4 4/1', 'Tipo de documento inválido')).toBe(
      'A KeyInvoice recusou anular a fatura 4 4/1: Tipo de documento inválido'
    );
  });

  it('reconhece a fatura já anulada', () => {
    expect(eRespostaJaAnulada('Documento está anulado')).toBe(true);
    expect(eRespostaJaAnulada('Documento está considerado no recibo 9 9/17')).toBe(false);
    expect(eRespostaJaAnulada(undefined)).toBe(false);
  });
});

describe('só se anula a fatura do próprio dia', () => {
  it('hoje é o dia de Lisboa', () => {
    expect(hojeEmLisboa(new Date('2026-12-23T23:30:00Z'))).toBe('2026-12-23');
    expect(hojeEmLisboa(new Date('2026-07-01T23:30:00Z'))).toBe('2026-07-02');
  });

  it('fatura de outro dia ou sem data segue por nota de crédito', () => {
    expect(faturaSoPorNotaCredito('2026-12-23', '2026-12-23')).toBe(false);
    expect(faturaSoPorNotaCredito('2026-06-23', '2026-12-23')).toBe(true);
    expect(faturaSoPorNotaCredito('2026-12-24', '2026-12-23')).toBe(true);
    expect(faturaSoPorNotaCredito(null, '2026-12-23')).toBe(true);
    expect(mensagemSoNotaCredito('4 67/10', '2026-12-04')).toBe(
      'A KeyInvoice só anula faturas do próprio dia: a fatura 4 67/10 (de 04/12/2026) corrige-se por nota de crédito.'
    );
  });

  it('resposta com outro documento = nota de crédito emitida em vez de anular (DEMO 4 4/8)', () => {
    const fatura = { doctype: '4', serie: '4', docnum: '8' };
    expect(
      notaCreditoNaResposta(
        { DocType: '7', DocSeries: '7', DocNum: '25', FullDocNumber: '7 7/25' },
        fatura
      )
    ).toBe('7 7/25');
    expect(notaCreditoNaResposta({ DocType: '7', DocSeries: '7', DocNum: '25' }, fatura)).toBe(
      '7 7/25'
    );
    // Anulação feita (DEMO 4 4/223): a resposta não traz documento.
    expect(
      notaCreditoNaResposta({ Voided: 1, Message: 'Documento anulado com sucesso' }, fatura)
    ).toBeNull();
    expect(notaCreditoNaResposta({ DocType: '4', DocSeries: '4', DocNum: '8' }, fatura)).toBeNull();
    expect(notaCreditoNaResposta(undefined, fatura)).toBeNull();
    expect(mensagemNotaCreditoEmVezDeAnular('4 4/8', '7 7/25')).toContain(
      'Não emita outra nota de crédito'
    );
  });
});
