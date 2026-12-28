// Ticket 2026-12-15: pesquisar a matrícula só mostrava 1 contrato, e o
// histórico da viatura tinha vários. Faltavam os de onde ela saiu por troca.
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { respostas, chamadas } = vi.hoisted(() => ({
  respostas: {} as Record<string, { data: unknown; error: unknown }>,
  chamadas: [] as { tabela: string; metodo: string; args: unknown[] }[],
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (tabela: string) => {
      const q: Record<string, unknown> = {};
      for (const metodo of ['select', 'is', 'or', 'order', 'ilike', 'in']) {
        q[metodo] = (...args: unknown[]) => {
          chamadas.push({ tabela, metodo, args });
          return q;
        };
      }
      q.then = (ok: (r: unknown) => unknown) => Promise.resolve(respostas[tabela]).then(ok);
      return q;
    },
  },
}));

import { useContratosPorMatricula } from './useContratosPorMatricula';

const contrato = (id: string, codigo: number, extra: Record<string, unknown> = {}) => ({
  id,
  codigo,
  versao: 1,
  viatura_id: 'v1',
  matricula: 'BJ-50-GL',
  substituido_em: null,
  contrato_condutores: [
    {
      is_principal: true,
      motoristas_ativos: { nome: `Motorista ${id}`, nif: '1' },
      clientes: null,
    },
  ],
  ...extra,
});

function correr(termo: string | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useContratosPorMatricula(termo), { wrapper });
}

beforeEach(() => {
  chamadas.length = 0;
  respostas.viaturas = { data: [{ id: 'v1', matricula: 'BJ-50-GL' }], error: null };
  respostas.contrato_renting_totais = { data: [{ contrato_id: 'a', total: 250 }], error: null };
  respostas.contratos_renting = {
    data: [
      contrato('a', 100),
      contrato('b', 90, { substituido_em: '2026-10-01T10:00:00Z' }),
      contrato('c', 80, { matricula: null, substituido_em: '2026-09-01T10:00:00Z' }),
    ],
    error: null,
  };
});

describe('useContratosPorMatricula', () => {
  it('traz os contratos de onde a viatura saiu, com condutor e total', async () => {
    const { result } = correr('bj50gl');
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data?.map((c) => c.codigo)).toEqual([100, 90, 80]);
    expect(result.current.data?.[0]).toMatchObject({
      condutorNome: 'Motorista a',
      total_calculado: 250,
    });
    // O filtro que escondia as versões antigas não pode voltar.
    expect(chamadas.some((c) => c.metodo === 'is' && c.args[0] === 'substituido_em')).toBe(false);
    expect(chamadas.find((c) => c.metodo === 'or')?.args[0]).toBe(
      'matricula.ilike.%b%j%5%0%g%l%,viatura_id.in.(v1)'
    );
  });

  it('mostra a matrícula da ficha, não a cópia errada gravada no contrato', async () => {
    respostas.contratos_renting = {
      data: [contrato('a', 804, { matricula: 'BJ-50-GM', viaturas: { matricula: 'BJ-50-GL' } })],
      error: null,
    };
    const { result } = correr('bj50gl');
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0].matricula).toBe('BJ-50-GL');
  });

  it('descarta viaturas que o padrão largo apanhou por engano', async () => {
    respostas.viaturas = { data: [{ id: 'v9', matricula: 'BJ-51-0G-L' }], error: null };
    respostas.contratos_renting = {
      data: [contrato('x', 70, { viatura_id: 'v9', matricula: 'BJ-51-0G-L' })],
      error: null,
    };
    const { result } = correr('bj50gl');
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([]);
  });

  it('propaga o erro da base de dados', async () => {
    respostas.contratos_renting = { data: null, error: new Error('falhou') };
    const { result } = correr('bj50gl');
    await waitFor(() => expect(result.current.isError).toBe(true));
  });

  it('sem termo de matrícula não vai à base de dados', () => {
    correr(null);
    expect(chamadas).toHaveLength(0);
  });
});
