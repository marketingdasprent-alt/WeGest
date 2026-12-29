import { describe, expect, it } from 'vitest';
import { montarLinhas } from '@/hooks/useFaturacaoDocumentos';
import { janelaDePaginas } from '@/hooks/useListaFaturacao';
import {
  documento,
  documentoNotaAnulada,
  movimento,
  movimentoNota,
  nota,
} from './anulamentosFixtures';
import { htmlParaImprimir, linhasParaExcel } from './exportarFaturacao';
import {
  acoesDaLinha,
  contarPorSeparador,
  contarPorTipo,
  opcoesDeDocumento,
  ordenarFaturacao,
  totalAnulado,
} from './separadores';

const { linhas } = montarLinhas(
  {
    raw: [
      movimentoNota({}, true),
      movimentoNota({
        valor: 30,
        notaCredito: { id: 'n1', codigo: 7, documento_externo_ref: 'NC 1/7', estado: 'anulado' },
      }),
      movimento({ entidade: { id: 'e1', nome: '<b>Zé</b>', codigo: 1 } }),
    ],
    notas: [nota({ valor: 30, estado: 'anulado', motivo: 'Erro | Anulada: Afinal estava certo' })],
    documentos: [documento(), documentoNotaAnulada()],
    utilizadores: {},
    capped: false,
  },
  {}
);
const porTipo = contarPorTipo(linhas);
const linha = (tipo: string) => {
  const l = linhas.find((x) => x.docTipo === tipo);
  if (!l) throw new Error(`sem linha ${tipo}`);
  return l;
};

describe('separadores', () => {
  it('conta cada documento no seu separador', () => {
    expect(contarPorSeparador(porTipo)).toEqual({
      todos: 3,
      faturas: 1,
      recibos: 0,
      notas: 1,
      anulamentos: 1,
    });
  });

  it('o filtro separa os dois anulamentos e só mostra o de recibo quando há algum', () => {
    const valores = opcoesDeDocumento('anulamentos', porTipo, 'todos').map((o) => o.value);
    expect(valores).toEqual(['anulamento_fatura', 'anulamento_nota_credito']);
    expect(
      opcoesDeDocumento('anulamentos', { ...porTipo, anulamento_recibo: 1 }, 'todos')
    ).toHaveLength(3);
  });

  it('o total de um bloco não conta anulamentos que foram anulados', () => {
    const l = linha('anulamento_nota_credito');
    expect(totalAnulado([l, { ...l, id: 'x', anulado: true }])).toBe(100);
  });

  it('ordena por número como número e não como texto', () => {
    const base = linha('fatura');
    const n = ['FT 1/10', 'FT 1/9'].map((numeroDoc) => ({ ...base, numeroDoc }));
    expect(ordenarFaturacao(n, 'id', 'asc').map((l) => l.numeroDoc)).toEqual(['FT 1/9', 'FT 1/10']);
  });

  it('a janela de páginas acompanha a atual', () => {
    expect(janelaDePaginas(1, 3)).toEqual([1, 2, 3]);
    expect(janelaDePaginas(10, 10)).toEqual([6, 7, 8, 9, 10]);
  });
});

describe('acoesDaLinha', () => {
  it('uma nota já anulada e o anulamento dela não têm nada para anular', () => {
    expect(acoesDaLinha(linha('nota_credito')).anular).toBeNull();
    expect(acoesDaLinha(linha('anulamento_nota_credito')).anular).toBeNull();
  });

  it('uma fatura válida pode ser anulada, uma anulada não', () => {
    const f = linha('fatura');
    expect(acoesDaLinha(f).anular).toBe('Anular fatura');
    expect(acoesDaLinha({ ...f, anulado: true })).toEqual({
      fazerRecibo: false,
      parcelar: false,
      notaCredito: false,
      anular: null,
    });
  });
});

describe('exportar', () => {
  it('o Excel diz que tipo de anulamento é, o motivo e a que se refere', () => {
    const l = linhasParaExcel([linha('anulamento_nota_credito')])[0];
    expect(l.Documento).toBe('Anulamento de nota de crédito');
    expect(l.Motivo).toBe('Afinal estava certo');
    expect(l['Relacionado com']).toBe('Anula nota de crédito NC 1/7');
  });

  it('a impressão não deixa passar HTML vindo dos dados', () => {
    const html = htmlParaImprimir(linhas, {
      estacao: 'Todas',
      periodo: 'Tudo',
      pesquisa: '<img src=x>',
      tipo: '',
      utilizador: '',
    });
    expect(html).toContain('&lt;b&gt;Zé&lt;/b&gt;');
    expect(html).not.toContain('<b>Zé');
    expect(html).not.toContain('<img');
  });
});
