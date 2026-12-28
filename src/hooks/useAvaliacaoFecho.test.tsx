import { describe, it, expect, vi } from 'vitest';
import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { single, select } = vi.hoisted(() => {
  const single = vi.fn();
  return { single, select: vi.fn(() => ({ eq: () => ({ single }) })) };
});
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => ({ select }) } }));

import { useAvaliacaoFecho } from './useAvaliacaoFecho';

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);

describe('useAvaliacaoFecho', () => {
  it('antes da migração (sem a coluna do combustível) lê na mesma os km', async () => {
    single.mockResolvedValue({ data: { km_excedente_avaliado_em: '2026-10-31' }, error: null });
    const { result } = renderHook(() => useAvaliacaoFecho('c1'), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ km: '2026-10-31', combustivel: null });
    // Pedir a coluna pelo nome dava erro enquanto ela não existir.
    expect(select).toHaveBeenCalledWith('*');
  });
});
