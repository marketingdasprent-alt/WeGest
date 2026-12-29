import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { montarLinhas } from '@/hooks/useFaturacaoDocumentos';
import { AnulamentosLista } from './AnulamentosLista';
import { documentoNotaAnulada, movimento, movimentoNota, nota } from './anulamentosFixtures';

const baixar = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@/lib/faturacao', () => ({
  abrirDocumentoPdf: vi.fn(),
  baixarDocumentoPdf: baixar,
  fetchDocumentoPdf: vi.fn(),
  guardarDocumentoPdf: vi.fn(),
}));

const { linhas } = montarLinhas(
  {
    raw: [movimentoNota({}, true), movimento({ id: 'rev', tipo: 'credito', cobranca_id: 'c2' })],
    notas: [nota({ estado: 'anulado' })],
    documentos: [documentoNotaAnulada()],
    utilizadores: {},
    capped: false,
  },
  {}
);
const bloco = (nome: string) => within(screen.getByRole('region', { name: nome }));
const mostrar = (docTipo = 'todos', onAbrir = vi.fn()) => {
  render(<AnulamentosLista linhas={linhas} loading={false} docTipo={docTipo} onAbrir={onAbrir} />);
  return onAbrir;
};

describe('AnulamentosLista', () => {
  beforeEach(() => baixar.mockClear());

  it('separa o anulamento de fatura do de nota de crédito', () => {
    mostrar();
    expect(bloco('Anulamentos de fatura').getByText('Sem documento fiscal')).toBeTruthy();
    const notas = bloco('Anulamentos de nota de crédito');
    expect(notas.getByText('Nota de débito ND 1/3')).toBeTruthy();
    expect(notas.getByText('Nota de crédito NC 1/7')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Anulamentos de recibo' })).toBeNull();
  });

  it('o filtro deixa só o bloco escolhido', () => {
    mostrar('anulamento_nota_credito');
    expect(screen.queryByRole('region', { name: 'Anulamentos de fatura' })).toBeNull();
  });

  it('descarrega a nota de débito sem abrir o painel', () => {
    const onAbrir = mostrar();
    fireEvent.click(screen.getByRole('button', { name: 'Descarregar Nota de débito ND 1/3' }));
    expect(baixar).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'ND', id: 'd-nc' }));
    expect(onAbrir).not.toHaveBeenCalled();
  });

  it('sem documento fiscal os botões ficam desligados', () => {
    mostrar();
    const b = screen.getByRole('button', { name: 'Ver Sem documento fiscal' });
    expect((b as HTMLButtonElement).disabled).toBe(true);
  });
});
