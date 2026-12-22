import { describe, it, expect } from 'vitest';
import {
  candidatosNotaDebito,
  corpoNotaDebitoDeAnulacao,
  eMarcaAnulacao,
  ESPERA_ANULACAO_EM_CURSO_MS,
  ESPERA_ANULACAO_POR_CONFIRMAR_MS,
  marcaAnulacao,
  MAX_CANDIDATOS_ND,
  notaDebitoAnulaNc,
  notaDebitoDaAnulacao,
  numeroDocumentoKI,
  podeIniciarAnulacao,
  totalNotaDebitoBate,
  type DocumentoKI,
} from '../../supabase/functions/_shared/faturacao/notaDebito';

// Respostas reais do getDocument (22/12/2026), sem dados além dos do documento.
const ncComIvaIncluido: DocumentoKI = {
  DocType: '7',
  DocSeries: '68',
  DocNum: '48',
  IdClient: '8',
  GrossTotal: '1114.99',
  Lines: [
    {
      IdProduct: 'WEGEST',
      ProductName: 'Crédito sobre 4 67/2 — serviço de staff',
      UnitPrice: '906.49593495935',
      Qty: 1,
      Discount: '0',
      TaxValue: '23',
    },
  ],
};

const ncDemo: DocumentoKI = {
  DocType: '7',
  DocSeries: '7',
  DocNum: '18',
  IdClient: '3',
  GrossTotal: '3.69',
  Lines: [
    {
      IdProduct: 'WEGEST',
      ProductName: 'Crédito sobre 4 4/120',
      UnitPrice: '3',
      Qty: 1,
      Discount: '0',
      TaxValue: '23',
    },
  ],
};

const base = { doctypeND: '8', motivo: 'Emitida por engano', idTaxPorTaxa: { 23: '1', 6: '3' } };

describe('corpoNotaDebitoDeAnulacao', () => {
  it('conta com preços com IVA: manda o preço com IVA, para a ND dar o total da NC', () => {
    const c = corpoNotaDebitoDeAnulacao(ncComIvaIncluido, { ...base, precosComIva: true });
    expect(c).toEqual({
      DocType: '8',
      IdClient: '8',
      DocLines: [
        {
          IdProduct: 'WEGEST',
          ProductName:
            'Anulação da nota de crédito 7 68/48 (Crédito sobre 4 67/2 — serviço de staff)',
          Qty: '1',
          Price: '1114.99',
          IdTax: '1',
        },
      ],
      Comments: 'Anulação da nota de crédito 7 68/48 | Emitida por engano',
      DocReference: '7 68/48',
    });
  });

  it('conta sem preços com IVA: manda o preço sem IVA como a KeyInvoice o guardou', () => {
    const c = corpoNotaDebitoDeAnulacao(ncDemo, { ...base, precosComIva: false, serieND: '8' });
    expect(c.DocSeries).toBe('8');
    expect(c.DocReference).toBe('7 7/18');
    expect((c.DocLines as Array<Record<string, string>>)[0].Price).toBe('3');
  });

  it('copia várias linhas, quantidades, descontos e taxas', () => {
    const c = corpoNotaDebitoDeAnulacao(
      {
        ...ncDemo,
        Lines: [
          { IdProduct: 'A', UnitPrice: '10', Qty: '2', Discount: '10', TaxValue: '23' },
          { IdProduct: 'B', UnitPrice: '5.5', Qty: 1, Discount: '0', TaxValue: '6' },
        ],
      },
      { ...base, precosComIva: false }
    );
    expect(c.DocLines).toEqual([
      expect.objectContaining({
        IdProduct: 'A',
        Qty: '2',
        Price: '10',
        IdTax: '1',
        Discount: '10',
      }),
      expect.objectContaining({ IdProduct: 'B', Qty: '1', Price: '5.5', IdTax: '3' }),
    ]);
    expect((c.DocLines as Array<Record<string, string>>)[1]).not.toHaveProperty('Discount');
  });

  it('recusa NC incompleta, sem emitir nada', () => {
    const op = { ...base, precosComIva: false };
    expect(() => corpoNotaDebitoDeAnulacao({ ...ncDemo, IdClient: '' }, op)).toThrow(/cliente/);
    expect(() => corpoNotaDebitoDeAnulacao({ ...ncDemo, Lines: [] }, op)).toThrow(/linhas/);
    expect(() =>
      corpoNotaDebitoDeAnulacao({ ...ncDemo, Lines: [{ UnitPrice: '3', TaxValue: '23' }] }, op)
    ).toThrow(/incompleta/);
    expect(() =>
      corpoNotaDebitoDeAnulacao(
        { ...ncDemo, Lines: [{ IdProduct: 'X', UnitPrice: '3', Qty: 1, TaxValue: '13' }] },
        op
      )
    ).toThrow(/13%/);
    // Campo vazio nunca vale 0: sem quantidade ou sem IVA não se emite.
    expect(() =>
      corpoNotaDebitoDeAnulacao(
        { ...ncDemo, Lines: [{ IdProduct: 'X', UnitPrice: '3', Qty: '', TaxValue: '23' }] },
        op
      )
    ).toThrow(/incompleta/);
    expect(() =>
      corpoNotaDebitoDeAnulacao(
        { ...ncDemo, Lines: [{ IdProduct: 'X', UnitPrice: '3', Qty: 1, TaxValue: '' }] },
        op
      )
    ).toThrow(/taxa de IVA/);
    expect(() =>
      corpoNotaDebitoDeAnulacao(
        { ...ncDemo, Lines: [{ IdProduct: 'X', UnitPrice: '', Qty: 1, TaxValue: '23' }] },
        op
      )
    ).toThrow(/incompleta/);
    expect(() => corpoNotaDebitoDeAnulacao(ncDemo, { ...op, doctypeND: '' })).toThrow(
      /Nota de Débito/
    );
  });
});

describe('numeroDocumentoKI e totalNotaDebitoBate', () => {
  it('monta o número como a KeyInvoice o mostra', () => {
    expect(numeroDocumentoKI('8', '53', '1')).toBe('8 53/1');
    expect(numeroDocumentoKI(8, null, 4)).toBe('8 4');
  });

  it('aceita até 1 cêntimo de diferença', () => {
    expect(totalNotaDebitoBate(1114.99, 1114.99)).toBe(true);
    expect(totalNotaDebitoBate(1114.99, 1115)).toBe(true);
    expect(totalNotaDebitoBate(1114.99, 1115.5)).toBe(false);
    expect(totalNotaDebitoBate(null, 10)).toBe(true);
  });
});

describe('candidatosNotaDebito (procura da anulação já feita)', () => {
  // Formato real do documentsList (DEMO, 22/12/2026).
  const lista = [
    { DocType: '8', DocSeries: '8', DocNum: '1', GrossTotal: '3.69' },
    { DocType: '8', DocSeries: '8', DocNum: '2', GrossTotal: '67.53' },
    { DocType: '8', DocSeries: '8', DocNum: '3', GrossTotal: '67.54' },
    { DocType: '8', DocSeries: '8', DocNum: '4', GrossTotal: '67.56' },
  ];

  it('fica só com as do mesmo total (ao cêntimo), as mais recentes primeiro', () => {
    expect(candidatosNotaDebito(lista, '67.53').map((d) => d.DocNum)).toEqual(['3', '2']);
  });

  it('sem total na NC, vão todas; lista vazia ou ausente dá vazio', () => {
    expect(candidatosNotaDebito(lista, undefined)).toHaveLength(4);
    expect(candidatosNotaDebito([], '3.69')).toEqual([]);
    expect(candidatosNotaDebito(undefined, '3.69')).toEqual([]);
  });

  it('ignora linhas sem número e limita as leituras', () => {
    const muitas = Array.from({ length: 50 }, (_, i) => ({
      DocType: '8',
      DocSeries: '53',
      DocNum: String(i + 1),
      GrossTotal: '10',
    }));
    const r = candidatosNotaDebito([...muitas, { DocNum: '', GrossTotal: '10' }], 10);
    expect(r).toHaveLength(MAX_CANDIDATOS_ND);
    expect(r[0].DocNum).toBe('50');
  });
});

describe('notaDebitoAnulaNc (ligação pela referência)', () => {
  it('liga quando a referência é a NC, mesmo com espaços a mais', () => {
    expect(notaDebitoAnulaNc({ Reference: '7 7/21' }, '7 7/21')).toBe(true);
    expect(notaDebitoAnulaNc({ Reference: ' 7  68/48 ' }, '7 68/48')).toBe(true);
  });

  it('não liga a outra NC, a um prefixo nem sem referência', () => {
    expect(notaDebitoAnulaNc({ Reference: '7 68/4' }, '7 68/48')).toBe(false);
    expect(notaDebitoAnulaNc({ Reference: '7 68/48' }, '7 68/4')).toBe(false);
    expect(notaDebitoAnulaNc({ Reference: '' }, '7 68/48')).toBe(false);
    expect(notaDebitoAnulaNc({}, '7 68/48')).toBe(false);
    expect(notaDebitoAnulaNc(null, '7 68/48')).toBe(false);
  });
});

describe('trinco da anulação (invoices.erro_msg)', () => {
  const t0 = new Date('2026-12-22T17:00:00.000Z');
  const depois = (ms: number) => new Date(t0.getTime() + ms);

  it('sem marca, ou com texto que não é do trinco, pode anular', () => {
    expect(podeIniciarAnulacao(null, t0)).toEqual({ pode: true });
    expect(podeIniciarAnulacao(undefined, t0)).toEqual({ pode: true });
    expect(podeIniciarAnulacao('Falha antiga qualquer', t0)).toEqual({ pode: true });
    expect(eMarcaAnulacao('Falha antiga qualquer')).toBe(false);
    expect(eMarcaAnulacao(null)).toBe(false);
  });

  it('"em curso" bloqueia outro pedido até o primeiro já não poder estar vivo', () => {
    const marca = marcaAnulacao('em_curso', t0);
    expect(eMarcaAnulacao(marca)).toBe(true);
    expect(podeIniciarAnulacao(marca, depois(60_000))).toEqual({
      pode: false,
      erro: expect.stringMatching(/já está a ser anulada/),
    });
    expect(podeIniciarAnulacao(marca, depois(ESPERA_ANULACAO_EM_CURSO_MS - 1)).pode).toBe(false);
    expect(podeIniciarAnulacao(marca, depois(ESPERA_ANULACAO_EM_CURSO_MS))).toEqual({ pode: true });
  });

  it('"por confirmar" pede para esperar e depois deixa repetir', () => {
    const marca = marcaAnulacao('por_confirmar', t0);
    expect(eMarcaAnulacao(marca)).toBe(true);
    expect(podeIniciarAnulacao(marca, depois(30_000))).toEqual({
      pode: false,
      erro: expect.stringMatching(/não cria uma segunda Nota de Débito/),
    });
    expect(podeIniciarAnulacao(marca, depois(ESPERA_ANULACAO_POR_CONFIRMAR_MS))).toEqual({
      pode: true,
    });
  });

  it('marca com data ilegível não prende a NC para sempre', () => {
    expect(podeIniciarAnulacao('Anulação em curso desde ontem', t0)).toEqual({ pode: true });
  });
});

describe('notaDebitoDaAnulacao (repetir numa NC já anulada)', () => {
  it('devolve o número gravado na anulação', () => {
    const raw = { DocNum: '22', anulacao: { nota_debito: { numero: '8 53/1' } } };
    expect(notaDebitoDaAnulacao(raw)).toBe('8 53/1');
  });

  it('sem anulação gravada (anulada antes desta versão) não inventa número', () => {
    expect(notaDebitoDaAnulacao({ DocNum: '22' })).toBeUndefined();
    expect(notaDebitoDaAnulacao(null)).toBeUndefined();
    expect(notaDebitoDaAnulacao({ anulacao: { nota_debito: { numero: '  ' } } })).toBeUndefined();
  });
});
