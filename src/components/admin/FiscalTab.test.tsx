import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const { mutate, erro, estado } = vi.hoisted(() => ({
  mutate: vi.fn(),
  erro: vi.fn(),
  estado: { definicoes: {} as Record<string, unknown> },
}));
vi.mock('sonner', () => ({ toast: { error: erro, success: vi.fn() } }));
vi.mock('@/hooks/useOrgDefinicoes', () => ({
  useOrgDefinicoes: () => ({ data: estado.definicoes, isLoading: false }),
  useUpdateOrgDefinicoes: () => ({ mutate, isPending: false }),
}));

import { FiscalTab } from './FiscalTab';

const guardarCom = (preco?: string) => {
  render(<FiscalTab />);
  if (preco != null) {
    fireEvent.change(screen.getByLabelText(/combustível em falta/i), { target: { value: preco } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
};

describe('FiscalTab — preço do combustível em falta', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    estado.definicoes = { iva_rent_a_car: 23, iva_tvde: 6 };
  });

  // Antes da migração a coluna não existe: mandá-la impedia de guardar o IVA.
  it('sem a coluna não mostra o campo e guarda só o IVA', () => {
    guardarCom();
    expect(screen.queryByLabelText(/combustível em falta/i)).toBeNull();
    expect(mutate.mock.calls[0][0]).toEqual({ iva_rent_a_car: 23, iva_tvde: 6 });
  });

  it('guarda o preço novo', () => {
    estado.definicoes = { ...estado.definicoes, combustivel_preco_oitavo: null };
    guardarCom('12.50');
    expect(mutate.mock.calls[0][0]).toMatchObject({ combustivel_preco_oitavo: 12.5 });
  });

  it('esvaziar deixa de cobrar', () => {
    estado.definicoes = { ...estado.definicoes, combustivel_preco_oitavo: 12.5 };
    guardarCom('');
    expect(mutate.mock.calls[0][0]).toMatchObject({ combustivel_preco_oitavo: null });
  });

  it.each(['0', '-1', '1000'])('recusa %s', (preco) => {
    estado.definicoes = { ...estado.definicoes, combustivel_preco_oitavo: null };
    guardarCom(preco);
    expect(erro).toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
  });
});
