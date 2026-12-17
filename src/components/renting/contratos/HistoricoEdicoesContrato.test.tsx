import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HistoricoEdicoesContrato } from './HistoricoEdicoesContrato';

const dataFecho = vi.hoisted(() => ({ valor: null as string | null }));

vi.mock('@/hooks/useContratoHistorico', async (original) => ({
  ...(await original<typeof import('@/hooks/useContratoHistorico')>()),
  useContratoHistorico: () => ({
    isLoading: false,
    data: [
      {
        evento_tipo: 'contrato_fechado',
        ator_id: 'u-1',
        ator_nome: 'Gestor Teste',
        detalhe: 'em_curso → fechado',
        criado_em: '2026-12-02T09:50:00',
      },
    ],
  }),
}));
vi.mock('@/hooks/useDataFechoContrato', () => ({
  useDataFechoContrato: () => ({ data: dataFecho.valor }),
}));

describe('HistoricoEdicoesContrato — data do fecho', () => {
  beforeEach(() => {
    dataFecho.valor = null;
  });

  it('mostra a data real do fim e, à parte, quando foi registado', () => {
    dataFecho.valor = '2026-11-28T18:00:00';
    render(<HistoricoEdicoesContrato contratoId="c-688" />);
    expect(screen.getByText('28/11/2026 18:00')).toBeInTheDocument();
    expect(screen.getByText('Registado em 02/12/2026 09:50')).toBeInTheDocument();
  });

  it('sem data real conhecida, mantém a data do registo', () => {
    render(<HistoricoEdicoesContrato contratoId="c-688" />);
    expect(screen.getByText('02/12/2026 09:50')).toBeInTheDocument();
    expect(screen.queryByText(/Registado em/)).not.toBeInTheDocument();
  });
});
