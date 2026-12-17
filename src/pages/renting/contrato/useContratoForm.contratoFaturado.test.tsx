import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';

import { useContratoForm } from './useContratoForm';
import { CAMPOS_CONGELADOS_AO_FATURAR } from './valoresFaturados';
import type { ContratoRenting } from '@/types/contratoRenting';

// Ticket do contrato #741: juntar um condutor a um contrato faturado era recusado
// pela BD, porque o formulário reenviava IVA/franquia/caução/kms recalculados.
const UUID = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const VIATURA = UUID(2);
const TARIFA = UUID(3);

const { atualizar } = vi.hoisted(() => ({ atualizar: vi.fn() }));
let contratoDoServidor: ContratoRenting | undefined;

const CONDUTORES = [{ cliente_id: UUID(5), motorista_id: null, is_principal: true }];
const PRECOS_MODELO = [
  {
    tarifa_id: TARIFA,
    modelo_id: 'modelo-1',
    preco_dia: 20,
    km_mensal_iva: 4500,
    km_adicional_valor_iva: 0.19,
    franquia_valor_iva: 2214,
    caucao_valor_iva: 300,
  },
];

vi.mock('@/hooks/useReservas', () => ({
  useReserva: () => ({ data: undefined, isLoading: false }),
}));
vi.mock('@/hooks/useReservaCondutores', () => ({
  useReservaCondutores: () => ({ data: undefined }),
}));
vi.mock('@/hooks/useViaturas', () => ({
  useViaturas: () => ({
    data: [{ id: VIATURA, matricula: 'AA-00-BB', grupo_id: 'g1', modelo_id: 'modelo-1' }],
  }),
}));
vi.mock('@/hooks/useClientes', () => ({ useClientes: () => ({ data: [] }) }));
vi.mock('@/hooks/useMotoristas', () => ({ useMotoristas: () => ({ data: [] }) }));
vi.mock('@/hooks/useClientesEmpresas', () => ({ useClientesEmpresas: () => ({ empresas: [] }) }));
vi.mock('@/hooks/useEstacoes', () => ({ useEstacoes: () => ({ data: [] }) }));
vi.mock('@/hooks/useRentingCoberturas', () => ({ useRentingCoberturas: () => ({ data: [] }) }));
vi.mock('@/hooks/useRentingExtras', () => ({ useRentingExtras: () => ({ data: [] }) }));
vi.mock('@/hooks/useRentingTaxas', () => ({ useRentingTaxas: () => ({ data: [] }) }));
vi.mock('@/hooks/useModelosElegiveisTvde', () => ({
  useModelosElegiveisTvde: () => ({ data: new Set<string>() }),
}));
vi.mock('@/hooks/useViaturasOcupadasPeriodo', () => ({
  useViaturasOcupadasPeriodo: () => ({ data: undefined }),
}));
vi.mock('@/hooks/useOrgDefinicoes', () => ({
  useOrgDefinicoes: () => ({ data: null }),
  ivaParaModalidade: () => 23,
}));
vi.mock('@/hooks/useRentingGruposTarifas', () => ({
  useRentingGruposMin: () => ({ data: [{ id: 'g1', nome: 'B' }] }),
  useRentingTarifasMin: () => ({ data: [] }),
  useRentingTarifaPrecosModelo: () => ({ data: PRECOS_MODELO }),
  calcularBaseAluguerRenting: () => 0,
  calcularFaturacaoRenting: () => null,
}));
vi.mock('@/hooks/useContratosRenting', () => ({
  useContratoRenting: () => ({ data: contratoDoServidor, isLoading: false }),
  useContratoVizinhos: () => ({ data: undefined }),
  useContratoConflito: () => ({ data: false }),
  useCreateContratoRenting: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useUpdateContratoRenting: () => ({ mutate: atualizar, mutateAsync: vi.fn(), isPending: false }),
  useDeleteContratoRenting: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useCancelarContratoRenting: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useCriarVersaoContrato: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/useContratoCondutores', () => ({
  useContratoCondutores: () => ({ data: CONDUTORES }),
  useSyncContratoCondutores: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/useContratoCoberturas', () => ({
  useContratoCoberturas: () => ({ data: undefined }),
  useSyncContratoCoberturas: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/useContratoExtras', () => ({
  useContratoExtras: () => ({ data: undefined }),
  useSyncContratoExtras: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  calcExtraTotal: () => 0,
}));
vi.mock('@/hooks/useContratoTaxas', () => ({
  useContratoTaxas: () => ({ data: undefined }),
  useSyncContratoTaxas: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
}));

function contrato(over: Partial<ContratoRenting> = {}): ContratoRenting {
  return {
    id: 'contrato-1',
    codigo: 741,
    reserva_id: UUID(4),
    cliente_id: UUID(1),
    emissor_id: UUID(6),
    gestor_id: null,
    viatura_id: VIATURA,
    matricula: 'AA-00-BB',
    grupo: 'B',
    estacao_entrega_id: UUID(7),
    estacao_recolha_id: UUID(7),
    estacao_origem_viatura_id: null,
    data_inicio: '2026-11-04T10:00:00.000Z',
    data_fim: '2026-12-04T10:00:00.000Z',
    estado_operacional: 'em_curso',
    estado_financeiro: 'facturado',
    origem: 'balcao',
    regime: 'rent_a_car',
    tarifa_id: TARIFA,
    tarifa_diaria: null,
    desconto_percentagem: null,
    taxa_iva: 6,
    valor_total_manual: 590,
    is_longa_duracao: false,
    renovacao_opcao: null,
    renovacao_intervalo_dias: null,
    franquia_valor: null,
    caucao_valor: null,
    kms_incluidos: null,
    km_adicional_valor: null,
    voucher_codigo: null,
    observacoes: null,
    observacoes_internas: null,
    substituido_em: null,
    ...over,
  } as ContratoRenting;
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>
    <MemoryRouter initialEntries={['/renting/contratos/contrato-1']}>
      <Routes>
        <Route path="/renting/contratos/:id" element={children} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>
);

type Resultado = { current: ReturnType<typeof useContratoForm> };

async function juntarCondutorEGuardar(result: Resultado) {
  act(() => {
    result.current.form.setValue(
      'condutores',
      [...CONDUTORES, { cliente_id: UUID(8), motorista_id: null, is_principal: false }],
      { shouldDirty: true }
    );
  });
  await act(async () => {
    await result.current.handleSubmit();
  });
  expect(atualizar).toHaveBeenCalledTimes(1);
  return atualizar.mock.calls[0][0] as ContratoRenting;
}

beforeEach(() => {
  atualizar.mockClear();
});

describe('useContratoForm — contrato faturado', () => {
  it.each(['facturado', 'pago'] as const)(
    'juntar um condutor não altera nenhum valor protegido (%s)',
    async (estado_financeiro) => {
      contratoDoServidor = contrato({ estado_financeiro });
      const { result } = renderHook(() => useContratoForm(), { wrapper });

      const enviado = await juntarCondutorEGuardar(result);

      for (const campo of CAMPOS_CONGELADOS_AO_FATURAR) {
        expect(enviado[campo], campo).toBe(contratoDoServidor[campo]);
      }
    }
  );

  it('repõe os valores faturados quando a fatura sai com o formulário já aberto', async () => {
    contratoDoServidor = contrato({ estado_financeiro: 'pendente' });
    const { result, rerender } = renderHook(() => useContratoForm(), { wrapper });
    expect(result.current.form.getValues('franquia_valor')).toBe(2214);

    contratoDoServidor = contrato({ estado_financeiro: 'facturado' });
    rerender();
    const enviado = await juntarCondutorEGuardar(result);

    for (const campo of CAMPOS_CONGELADOS_AO_FATURAR) {
      expect(enviado[campo], campo).toBe(contratoDoServidor[campo]);
    }
  });

  it('por faturar, continua a preencher pela tarifa e pelo IVA da organização', () => {
    contratoDoServidor = contrato({ estado_financeiro: 'pendente' });
    const { result } = renderHook(() => useContratoForm(), { wrapper });

    expect(result.current.form.getValues('taxa_iva')).toBe(23);
    expect(result.current.form.getValues('franquia_valor')).toBe(2214);
    expect(result.current.form.getValues('kms_incluidos')).toBe(4500);
  });
});
