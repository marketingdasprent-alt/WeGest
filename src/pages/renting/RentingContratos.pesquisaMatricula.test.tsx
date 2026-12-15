// Ticket 2026-12-15: a pesquisa por matrícula tem de mostrar também os
// contratos de onde a viatura saiu, e só enquanto se pesquisa.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const contrato = (id: string, codigo: number, matricula: string, extra = {}) => ({
  id,
  codigo,
  matricula,
  versao: 1,
  viatura_id: `v-${matricula}`,
  data_inicio: '2026-10-01T10:00:00Z',
  data_fim: null,
  estado_operacional: 'em_curso',
  estado_financeiro: 'pendente',
  regime: 'tvde',
  substituido_em: null,
  ...extra,
});

const actual = contrato('a', 100, 'BJ-50-GL');
const trocado = {
  ...contrato('b', 90, 'BJ-50-GL', { substituido_em: '2026-11-03T12:00:00Z' }),
  condutorNome: 'Motorista Antigo',
  condutorNif: null,
};
const outro = contrato('z', 90, 'AA-11-BB', { versao: 2 });

vi.mock('@/hooks/useContratosRenting', () => ({
  useContratosRenting: () => ({ data: [actual, outro], isLoading: false }),
}));
vi.mock('@/hooks/useContratosPorMatricula', () => ({
  useContratosPorMatricula: (termo: string | null) => ({
    data: termo === 'bj50gl' ? [{ ...actual, condutorNome: null, condutorNif: null }, trocado] : [],
    isFetching: false,
    error: null,
  }),
}));
vi.mock('@/hooks/useContratoCondutores', () => ({
  useContratoCondutoresPrincipais: () => ({ data: [] }),
}));
vi.mock('@/hooks/useClientes', () => ({ useClientes: () => ({ data: [] }) }));
vi.mock('@/hooks/useEstacoes', () => ({ useEstacoes: () => ({ data: [] }) }));
vi.mock('@/hooks/useAmbitoViaturas', () => ({
  SEM_VIATURAS: new Set(),
  useAmbitoViaturas: () => ({ activo: false, ambito: null }),
  useViaturasDoAmbito: () => ({ data: undefined, isLoading: false }),
}));
vi.mock('@/hooks/useEventosPendentesRenting', () => ({
  useEventosPendentesRenting: () => ({ data: [] }),
}));
vi.mock('@/components/viaturas/AmbitoFrotaAviso', () => ({ AmbitoFrotaAviso: () => null }));
vi.mock('@/components/ui/StickyPageHeader', () => ({ StickyPageHeader: () => null }));
vi.mock('@/components/renting/contratos/ContratoSelectorReserva', () => ({
  ContratoSelectorReserva: () => null,
}));
vi.mock('@/components/renting/contratos/RenovacoesBanner', () => ({
  RenovacoesBanner: () => null,
}));
vi.mock('@/components/renting/contratos/AnyRentPendentesBanner', () => ({
  AnyRentPendentesBanner: () => null,
}));
vi.mock('@/components/renting/contratos/FolhaDanosPendentesBanner', () => ({
  FolhaDanosPendentesBanner: () => null,
}));
vi.mock('@/components/renting/contratos/ExpiradosSemRenovacaoBanner', () => ({
  ExpiradosSemRenovacaoBanner: () => null,
}));
vi.mock('@/components/renting/contratos/ContratosTerminamHojeDialog', () => ({
  ContratosTerminamHojeDialog: () => null,
}));

import RentingContratos from './RentingContratos';

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

describe('RentingContratos — pesquisa por matrícula', () => {
  it('mostra também o contrato de onde a viatura saiu por troca', async () => {
    render(
      <MemoryRouter>
        <RentingContratos />
      </MemoryRouter>
    );
    expect(screen.getAllByText('BJ-50-GL')).toHaveLength(1);

    const campo = screen.getByPlaceholderText(/Pesquisar por código/);
    fireEvent.change(campo, { target: { value: 'BJ-50-GL' } });

    await waitFor(() => expect(screen.getAllByText('BJ-50-GL')).toHaveLength(2));
    expect(screen.getByText('Motorista Antigo')).toBeInTheDocument();
    expect(screen.getByText('Substituído em 03/11/2026')).toBeInTheDocument();
    expect(screen.queryByText('AA-11-BB')).not.toBeInTheDocument();

    fireEvent.change(campo, { target: { value: '' } });
    await waitFor(() => expect(screen.getAllByText('BJ-50-GL')).toHaveLength(1));
  });
});
