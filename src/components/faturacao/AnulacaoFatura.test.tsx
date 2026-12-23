import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const { anularMock, toastMock } = vi.hoisted(() => ({
  anularMock: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock('sonner', () => ({ toast: toastMock }));
vi.mock('@/lib/faturacao', () => ({ anularFaturaNoProvider: anularMock }));

import { AnularFaturaFornecedorDialog, MotivoAnulacaoFatura } from './AnulacaoFatura';

const alvo = { cobrancaId: 'cob-1', ref: '4 67/10' };

describe('AnularFaturaFornecedorDialog', () => {
  beforeEach(() => {
    anularMock.mockReset();
    toastMock.success.mockReset();
  });

  it('só deixa anular com motivo, e só mostra os motivos que anulam', () => {
    render(
      <AnularFaturaFornecedorDialog alvo={alvo} onOpenChange={() => {}} onAnulada={() => {}} />
    );
    expect(screen.getByRole('button', { name: 'Anular fatura' })).toBeDisabled();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.queryByText('Valor errado ou fatura em duplicado')).toBeNull();
  });

  it('anula na KeyInvoice com o motivo escrito', async () => {
    anularMock.mockResolvedValue({ ok: true, numero: '4 67/10' });
    const onAnulada = vi.fn();
    const onOpenChange = vi.fn();
    render(
      <AnularFaturaFornecedorDialog alvo={alvo} onOpenChange={onOpenChange} onAnulada={onAnulada} />
    );
    fireEvent.click(screen.getByRole('radio', { name: 'O aluguer não chegou a acontecer' }));
    fireEvent.change(screen.getByLabelText('Detalhe (opcional)'), {
      target: { value: 'cliente desistiu' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Anular fatura' }));
    await waitFor(() => expect(onAnulada).toHaveBeenCalled());
    expect(anularMock).toHaveBeenCalledWith(
      'cob-1',
      'O aluguer não chegou a acontecer: cliente desistiu'
    );
    expect(toastMock.success).toHaveBeenCalledWith(
      'Fatura 4 67/10 anulada no programa de faturação.'
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('recusa da KeyInvoice fica escrita na janela', async () => {
    anularMock.mockResolvedValue({
      ok: false,
      error: 'A fatura 4 67/10 já tem nota de crédito (7 68/4) e não pode ser anulada.',
    });
    const onAnulada = vi.fn();
    render(
      <AnularFaturaFornecedorDialog alvo={alvo} onOpenChange={() => {}} onAnulada={onAnulada} />
    );
    fireEvent.click(screen.getByRole('radio', { name: /Dados do cliente/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Anular fatura' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('7 68/4');
    expect(onAnulada).not.toHaveBeenCalled();
  });
});

describe('MotivoAnulacaoFatura', () => {
  it('motivo de nota de crédito explica que abre a nota de crédito', () => {
    render(
      <MotivoAnulacaoFatura
        motivo="valor_errado"
        onMotivo={() => {}}
        detalhe=""
        onDetalhe={() => {}}
        deOutroDia
      />
    );
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.getByText(/abre logo a nota de crédito/)).toBeInTheDocument();
    expect(screen.queryByText(/só anula faturas do próprio dia/)).toBeNull();
  });

  it('motivo de anular com fatura de outro dia avisa que segue por nota de crédito', () => {
    render(
      <MotivoAnulacaoFatura
        motivo="dados_errados"
        onMotivo={() => {}}
        detalhe=""
        onDetalhe={() => {}}
        deOutroDia
      />
    );
    expect(screen.getByText(/só anula faturas do próprio dia/)).toBeInTheDocument();
  });
});
