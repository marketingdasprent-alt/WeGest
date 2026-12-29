import { describe, expect, it } from 'vitest';
import { montarLinhas, type DadosFaturacao } from '@/hooks/useFaturacaoDocumentos';
import {
  documento,
  documentoNota,
  documentoNotaAnulada,
  movimento,
  movimentoNota,
  nota,
} from './anulamentosFixtures';
import { creditaFaturaInteira, lerMotivoNota } from './consolidarAnulamentos';
import { documentosRelacionados } from './documentosFiscais';
import { acoesDaLinha, totalAnulado } from './separadores';

const montar = (d: Partial<DadosFaturacao>) =>
  montarLinhas(
    {
      raw: [],
      notas: [],
      documentos: [],
      utilizadores: { u1: 'Gestor Exemplo' },
      capped: false,
      ...d,
    },
    {}
  );

const MOTIVO_ANULADA =
  'Valor errado | Anulada: Cliente ficou | Nota de Débito ND 1/3 na KeyInvoice';

describe('lerMotivoNota', () => {
  it('separa o motivo da nota, o da anulação e a nota de débito', () => {
    expect(lerMotivoNota(MOTIVO_ANULADA)).toEqual({
      emissao: 'Valor errado',
      anulacao: 'Cliente ficou',
      notaDebito: 'ND 1/3',
    });
  });

  it('aguenta motivos sem anulação, só com anulação e vazios', () => {
    expect(lerMotivoNota('Valor errado').emissao).toBe('Valor errado');
    expect(lerMotivoNota('Anulada: engano')).toEqual({
      emissao: null,
      anulacao: 'engano',
      notaDebito: null,
    });
    expect(lerMotivoNota(null)).toEqual({ emissao: null, anulacao: null, notaDebito: null });
  });
});

describe('creditaFaturaInteira', () => {
  it('soma as notas ativas anteriores, mas não as anuladas nem as seguintes', () => {
    const n = nota({ id: 'b', valor: 60, created_at: '2026-12-12' });
    const antes = nota({ id: 'a', valor: 40, created_at: '2026-12-11' });
    expect(creditaFaturaInteira(n, [n, antes], 100)).toBe(true);
    expect(creditaFaturaInteira(n, [n, { ...antes, estado: 'anulado' }], 100)).toBe(false);
    expect(creditaFaturaInteira(antes, [n, antes], 100)).toBe(false);
  });

  it('sem total da fatura nunca diz que está toda creditada', () => {
    expect(creditaFaturaInteira(nota(), [], null)).toBe(false);
    expect(creditaFaturaInteira(nota(), [], 0)).toBe(false);
  });
});

describe('anulamento de fatura', () => {
  it('uma nota de crédito pelo total é um anulamento de fatura e risca a fatura', () => {
    const { linhas } = montar({
      raw: [movimentoNota(), movimento()],
      notas: [nota()],
      documentos: [documento(), documentoNota()],
    });
    const anulamento = linhas.find((l) => l.docTipo === 'anulamento_fatura');
    expect(anulamento).toMatchObject({
      numeroAnulado: 'FT 1/10',
      motivo: 'Valor errado',
      anulado: false,
      documento: { tipo: 'NC', numero: 'NC 1/7' },
      relacao: { rotulo: 'Anula fatura', texto: 'FT 1/10', linhaId: 'm1' },
    });
    expect(linhas.find((l) => l.docTipo === 'fatura')).toMatchObject({
      anulado: true,
      relacao: { rotulo: 'Anulada por', texto: 'NC 1/7' },
    });
  });

  it('uma correção parcial continua nas notas de crédito', () => {
    const { linhas } = montar({
      raw: [movimentoNota({ valor: 30 }), movimento()],
      notas: [nota({ valor: 30 })],
      documentos: [documento(), documentoNota()],
    });
    expect(linhas.map((l) => [l.docTipo, l.anulado])).toEqual(
      expect.arrayContaining([
        ['nota_credito', false],
        ['fatura', false],
      ])
    );
    expect(linhas.find((l) => l.docTipo === 'fatura')?.relacao?.rotulo).toBe('Corrigida por');
  });

  it('sem nota de crédito, abre a própria fatura anulada', () => {
    const { linhas } = montar({
      raw: [
        movimento({ id: 'rev', tipo: 'credito', descricao: 'Anulação' }),
        movimento({
          cobranca: {
            id: 'c1',
            documento_externo_ref: 'FT 1/10',
            estado: 'anulada',
            valor_total: 100,
          },
        }),
      ],
      documentos: [documento({ status: 'anulada', anulacao: { motivo: 'Duplicada' } })],
    });
    expect(linhas.find((l) => l.id === 'rev')).toMatchObject({
      docTipo: 'anulamento_fatura',
      motivo: 'Duplicada',
      documento: { tipo: 'FT', status: 'anulada' },
    });
  });

  it('não mostra uma fatura ainda válida como prova do anulamento', () => {
    const { linhas } = montar({
      raw: [movimento({ id: 'rev', tipo: 'credito' })],
      documentos: [documento()],
    });
    expect(linhas[0].documento).toBeNull();
  });

  it('a reversão no contrato e a NC que a formaliza ficam numa só linha', () => {
    const desc = 'Nota de crédito Nº 7 (fatura já anulada)';
    const { linhas } = montar({
      raw: [
        movimentoNota({ id: 'nc-c', descricao: desc }),
        movimentoNota({ id: 'nc-d', tipo: 'debito', descricao: desc }),
        movimento({ id: 'rev', tipo: 'credito' }),
        movimento(),
      ],
      notas: [nota()],
      documentos: [documento({ status: 'anulada' }), documentoNota()],
    });
    const anulamentos = linhas.filter((l) => l.docTipo === 'anulamento_fatura');
    expect(anulamentos).toHaveLength(1);
    expect(anulamentos[0]).toMatchObject({ id: 'rev', credito: 100, documento: { tipo: 'NC' } });
    expect(linhas).toHaveLength(2);
  });
});

describe('anulamento de nota de crédito', () => {
  const dados = {
    raw: [
      movimentoNota({}, true),
      movimentoNota({
        notaCredito: { id: 'n1', codigo: 7, documento_externo_ref: 'NC 1/7', estado: 'anulado' },
      }),
      movimento(),
    ],
    notas: [nota({ estado: 'anulado', motivo: MOTIVO_ANULADA })],
    documentos: [documento(), documentoNotaAnulada()],
  };

  it('é um tipo à parte e abre a nota de débito, nunca a nota de crédito', () => {
    const l = montar(dados).linhas.find((x) => x.docTipo === 'anulamento_nota_credito');
    expect(l).toMatchObject({
      debito: 100,
      numeroAnulado: 'NC 1/7',
      motivo: 'Cliente ficou',
      documento: { id: 'd-nc', tipo: 'ND', provider_doctype: '8', provider_docnum: '3' },
      relacao: { rotulo: 'Anula nota de crédito', texto: 'NC 1/7' },
    });
  });

  it('a nota anulada fica riscada e a fatura volta a valer', () => {
    const { linhas } = montar(dados);
    expect(linhas.find((l) => l.docTipo === 'fatura')?.anulado).toBe(false);
    expect(linhas.find((l) => l.id === 'm2')?.anulado).toBe(true);
  });

  it('sem nota de débito diz que não há documento', () => {
    const { linhas } = montar({
      ...dados,
      notas: [nota({ estado: 'anulado', motivo: 'Valor errado | Anulada: engano' })],
      documentos: [documento(), documentoNota({ status: 'anulada' })],
    });
    expect(linhas.find((l) => l.docTipo === 'anulamento_nota_credito')?.documento).toBeNull();
  });

  it('com a nota fora do período continua a ligar ao documento dela', () => {
    const { linhas } = montar({ ...dados, raw: [dados.raw[0]] });
    expect(linhas[0].relacao).toMatchObject({ texto: 'NC 1/7', linhaId: null });
    expect(linhas[0].relacao?.documento?.tipo).toBe('NC');
  });

  it('o painel junta fatura, nota de crédito e nota de débito sem repetir', () => {
    const { linhas, indice } = montar(dados);
    const numeros = documentosRelacionados(linhas[0], linhas, indice).map((d) => d.numero);
    expect(numeros).toEqual(['FT 1/10', 'NC 1/7', 'ND 1/3']);
  });
});

describe('nota de crédito sobre uma fatura já anulada no contrato', () => {
  const desc = 'Nota de crédito Nº 7 (fatura já anulada)';
  const par = (valor: number) => [
    movimentoNota({ id: 'nc-c', descricao: desc, valor }),
    movimentoNota({ id: 'nc-d', tipo: 'debito', descricao: desc, valor }),
  ];
  const documentos = [documento({ status: 'anulada' }), documentoNota()];

  it('se for parcial fica à parte e ainda se pode creditar o resto', () => {
    const { linhas } = montar({
      raw: [...par(40), movimento({ id: 'rev', tipo: 'credito' }), movimento()],
      notas: [nota({ valor: 40 })],
      documentos,
    });
    const anulamentos = linhas.filter((l) => l.docTipo === 'anulamento_fatura');
    expect(anulamentos.map((l) => [l.id, l.credito, l.documento?.tipo])).toEqual([
      ['rev', 100, 'FT'],
    ]);
    expect(acoesDaLinha(anulamentos[0]).notaCredito).toBe(true);
    expect(linhas.find((l) => l.id === 'nc-c')?.docTipo).toBe('nota_credito');
  });

  it('com a reversão fora do período o total do bloco não dá zero', () => {
    const { linhas } = montar({ raw: par(100), notas: [nota()], documentos });
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ docTipo: 'anulamento_fatura', credito: 100, debito: 100 });
    expect(totalAnulado(linhas)).toBe(100);
  });
});

describe('recibos', () => {
  const recibo = (id: string, numero: string | null, estado = 'ativo') =>
    movimento({
      id: `m-${id}`,
      // Os recibos guardam a cobrança em `referencia` e não a trazem no movimento.
      cobranca_id: null,
      cobranca: null,
      tipo: 'credito',
      origem: 'recibo',
      descricao: 'Recibo',
      recibo_id: id,
      recibo: {
        id,
        codigo: 1,
        metodo: 'numerario',
        documento_externo_ref: numero,
        referencia: 'c1',
        data_recibo: '2026-12-10',
        estado,
        observacoes: null,
      },
    });
  const rc = (over = {}) => documento({ id: 'd-rc', tipo: 'RC', numero: 'RC 1/5', ...over });

  it('um recibo válido nunca mostra o PDF anulado de outro', () => {
    const { linhas } = montar({
      raw: [recibo('r2', null)],
      documentos: [rc({ status: 'anulada' })],
    });
    expect(linhas[0].documento).toBeNull();
  });

  it('nem o PDF válido que pertence a outro recibo da lista', () => {
    const { linhas } = montar({
      raw: [recibo('r2', null), recibo('r1', 'RC 1/5')],
      documentos: [rc()],
    });
    expect(linhas.find((l) => l.id === 'm-r2')?.documento).toBeNull();
    expect(linhas.find((l) => l.id === 'm-r1')?.documento?.numero).toBe('RC 1/5');
  });
});

describe('na dúvida não escolhe', () => {
  it('duas notas sem número na mesma cobrança ficam sem documento', () => {
    const semRef = { documento_externo_ref: null };
    const { linhas } = montar({
      raw: [
        movimentoNota({
          valor: 10,
          descricao: 'Nota de crédito',
          notaCredito: { id: 'n1', codigo: 7, documento_externo_ref: null, estado: 'ativo' },
        }),
      ],
      notas: [nota({ valor: 10, ...semRef }), nota({ id: 'n2', codigo: 8, valor: 10, ...semRef })],
      documentos: [documentoNota({ numero: 'NC 1/99' })],
    });
    expect(linhas[0].documento).toBeNull();
  });
});
