import { describe, it, expect } from 'vitest';
import { ASSUNTO_DIFERENCAS, diferencasPorFaturar } from './diferencasFecho';

type Input = Parameters<typeof diferencasPorFaturar>[0];

const KM = { extra_nome: 'Km excedente no fecho (500 km × 0,125 €)', total: 62.5 };
const COMB = { extra_nome: 'Combustível em falta no fecho (3/8 × 12,50 €)', total: 37.5 };
const TUDO = `${ASSUNTO_DIFERENCAS} (km extra, combustível)`;
const FECHO = '2026-10-31T10:00:00Z';

const RAC = { regime: 'rent_a_car', taxa_iva: 23 } as const;

const caso = (extra: Partial<Input> = {}) =>
  diferencasPorFaturar({
    contrato: { estado_financeiro: 'facturado', facturado_em: '2026-10-01T10:00:00Z', ...RAC },
    avaliacao: { km: FECHO, combustivel: FECHO },
    extras: [{ extra_nome: 'GPS', total: 20 }, KM, COMB],
    cobrancas: [
      {
        id: 'cb-0',
        valor_total: 369,
        estado: 'emitida',
        created_at: '2026-10-01T10:00:00Z',
        descricao: 'Factura — Contrato',
      },
    ],
    creditado: {},
    ...extra,
  });

const cobranca = (estado: string, descricao: string) => ({
  id: 'cb-1',
  valor_total: 123,
  estado,
  created_at: '2026-10-31T11:00:00Z',
  descricao,
});

describe('diferencasPorFaturar', () => {
  it('contrato faturado antes do fecho: propõe só as linhas do fecho', () => {
    expect(caso()).toEqual({
      linhas: [
        { tipo: 'Extra', descricao: KM.extra_nome, valor: 62.5, rotulo: 'km extra' },
        { tipo: 'Combustível', descricao: COMB.extra_nome, valor: 37.5, rotulo: 'combustível' },
      ],
      total: 100,
      taxaIva: 23,
      confirmarFaturaPosterior: false,
    });
  });

  it('contrato por faturar: entram na fatura normal, não se propõe outra', () => {
    expect(
      caso({ contrato: { estado_financeiro: 'pendente', facturado_em: null, ...RAC } })
    ).toBeNull();
  });

  it('contrato faturado depois do fecho: já foram na fatura', () => {
    expect(
      caso({
        contrato: { estado_financeiro: 'pago', facturado_em: '2026-11-02T10:00:00Z', ...RAC },
      })
    ).toBeNull();
  });

  it('diferenças já faturadas: não volta a propor', () => {
    expect(
      caso({
        cobrancas: [cobranca('emitida', `Factura · ${TUDO} · Venc: 30/11/2026`)],
      })
    ).toBeNull();
  });

  it('só os km foram faturados: o combustível continua por faturar', () => {
    const r = caso({
      cobrancas: [cobranca('emitida', 'Factura · Diferenças do fecho (km extra)')],
    });
    expect(r?.linhas.map((l) => l.rotulo)).toEqual(['combustível']);
    expect(r?.confirmarFaturaPosterior).toBe(false);
  });

  it('nível corrigido depois da fatura das diferenças: só volta a propor o combustível', () => {
    const r = caso({
      avaliacao: { km: FECHO, combustivel: '2026-11-05T10:00:00Z' },
      cobrancas: [cobranca('emitida', `Factura · ${TUDO}`)],
    });
    expect(r?.linhas.map((l) => l.rotulo)).toEqual(['combustível']);
  });

  it('fatura das diferenças creditada por inteiro volta a propor; em parte, não', () => {
    const cobrancas = [cobranca('emitida', `Factura · ${TUDO}`)];
    expect(caso({ cobrancas, creditado: { 'cb-1': 123 } })?.total).toBe(100);
    expect(caso({ cobrancas, creditado: { 'cb-1': 50 } })).toBeNull();
  });

  // Fora do rent-a-car a linha já traz o IVA: somá-lo outra vez cobrava a mais.
  it('TVDE sem motorista: tira o IVA à linha e usa a taxa do contrato', () => {
    const r = caso({
      contrato: { estado_financeiro: 'facturado', facturado_em: null, regime: 'tvde', taxa_iva: 6 },
      extras: [COMB],
    });
    expect(r).toMatchObject({ total: 35.38, taxaIva: 6 });
  });

  it('fatura das diferenças anulada: volta a propor', () => {
    expect(caso({ cobrancas: [cobranca('anulada', `Factura · ${TUDO}`)] })?.total).toBe(100);
  });

  it('outra fatura emitida depois do fecho: propõe, mas pede confirmação', () => {
    expect(
      caso({ cobrancas: [cobranca('paga', 'Factura — Contrato #0001')] })?.confirmarFaturaPosterior
    ).toBe(true);
  });

  it('sem data de faturação não dá para comparar: pede confirmação', () => {
    expect(
      caso({ contrato: { estado_financeiro: 'pago', facturado_em: null, ...RAC } })
        ?.confirmarFaturaPosterior
    ).toBe(true);
  });

  // O PostgREST devolve o fuso escrito de outra maneira: compara-se o instante, não o texto.
  it('compara instantes, não texto', () => {
    expect(
      caso({
        contrato: {
          estado_financeiro: 'facturado',
          facturado_em: '2026-10-31T10:30:00+01:00',
          ...RAC,
        },
      })?.total
    ).toBe(100);
  });

  it('linha do fecho sem avaliação registada não se propõe', () => {
    expect(caso({ avaliacao: { km: null, combustivel: null } })).toBeNull();
  });
});
