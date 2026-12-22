import { describe, it, expect } from 'vitest';
import { filtrarFaturacao, type FaturacaoRow } from './faturacao';

function linha(p: Partial<FaturacaoRow>): FaturacaoRow {
  return {
    id: p.id ?? 'x',
    cobrancaId: null,
    contratoId: null,
    reciboId: null,
    notaCreditoId: null,
    dataMovimento: '2026-11-20',
    createdAt: '2026-11-20T10:00:00Z',
    numeroDoc: '—',
    contratoLabel: '—',
    estacaoEntregaId: null,
    clienteNome: '—',
    credito: null,
    debito: null,
    descritivo: '—',
    metodoRaw: null,
    metodoLabel: '—',
    estacaoNome: '—',
    utilizador: '—',
    origem: 'cobranca',
    docTipo: 'fatura',
    tipo: 'debito',
    valor: 0,
    referencia: null,
    sincronizado: false,
    primaveraRef: null,
    ...p,
  } as FaturacaoRow;
}

const rows = [
  linha({
    id: 'nc48',
    numeroDoc: '7 68/48',
    contratoLabel: '#0711',
    clienteNome: 'KAUA JUNIOR VICENTE VENCESLAU',
    descritivo: 'Nota de Crédito Nº 62',
    docTipo: 'nota_credito',
    utilizador: 'Marcia Gil',
    valor: 1115,
  }),
  linha({
    id: 'ft',
    numeroDoc: '4 67/196',
    contratoLabel: '#1004',
    clienteNome: 'Hugo Nunes',
    descritivo: 'Aluguer semanal',
    docTipo: 'fatura',
    utilizador: 'Inês Ricardo',
    valor: 225,
  }),
  linha({
    id: 'rc',
    numeroDoc: 'R-10',
    contratoLabel: '#0798',
    clienteNome: 'Ricardo Soares',
    docTipo: 'recibo',
    metodoRaw: 'mbway',
    utilizador: 'Marcia Gil',
    valor: 198.19,
  }),
];

const ids = (r: FaturacaoRow[]) => r.map((x) => x.id);

describe('filtrarFaturacao', () => {
  it('sem filtros devolve tudo', () => {
    expect(ids(filtrarFaturacao(rows, {}))).toEqual(['nc48', 'ft', 'rc']);
  });

  it('encontra o documento com ou sem espaço', () => {
    expect(ids(filtrarFaturacao(rows, { pesquisa: '768/48' }))).toEqual(['nc48']);
    expect(ids(filtrarFaturacao(rows, { pesquisa: '7 68/48' }))).toEqual(['nc48']);
  });

  it('procura contrato com e sem zeros, cliente sem acentos e valor com vírgula', () => {
    expect(ids(filtrarFaturacao(rows, { pesquisa: '#711' }))).toEqual(['nc48']);
    expect(ids(filtrarFaturacao(rows, { pesquisa: '0798' }))).toEqual(['rc']);
    expect(ids(filtrarFaturacao(rows, { pesquisa: 'venceslau kaua' }))).toEqual(['nc48']);
    expect(ids(filtrarFaturacao(rows, { pesquisa: 'ines' }))).toEqual([]);
    expect(ids(filtrarFaturacao(rows, { pesquisa: '198,19' }))).toEqual(['rc']);
  });

  it('combina tipo, utilizador e método', () => {
    expect(ids(filtrarFaturacao(rows, { docTipo: 'nota_credito' }))).toEqual(['nc48']);
    expect(ids(filtrarFaturacao(rows, { utilizador: 'Marcia Gil' }))).toEqual(['nc48', 'rc']);
    expect(ids(filtrarFaturacao(rows, { utilizador: 'Marcia Gil', metodo: 'mbway' }))).toEqual([
      'rc',
    ]);
    expect(ids(filtrarFaturacao(rows, { docTipo: 'fatura', pesquisa: 'kaua' }))).toEqual([]);
  });
});
