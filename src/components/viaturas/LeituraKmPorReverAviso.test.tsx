import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { LeituraKmPorReverAviso } from './LeituraKmPorReverAviso';

const { rpc, linhas, permissao } = vi.hoisted(() => ({
  rpc: vi.fn(),
  linhas: { atual: [] as unknown[] },
  permissao: { editar: true },
}));

vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ canEdit: () => permissao.editar }),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/integrations/supabase/client', () => {
  const consulta = {
    select: () => consulta,
    eq: () => consulta,
    order: () => consulta,
    limit: () => Promise.resolve({ data: linhas.atual, error: null }),
  };
  return {
    supabase: {
      from: () => consulta,
      rpc,
      storage: {
        from: () => ({
          createSignedUrl: () => Promise.resolve({ data: { signedUrl: 'https://foto.test/1' } }),
        }),
      },
    },
  };
});

const LEITURA = {
  id: 'l1',
  km_confirmado: 124581,
  foto_url: 'm1/1.jpg',
  created_at: '2026-12-22T06:10:00Z',
  motorista: { nome: 'Motorista Teste' },
};

function abrir() {
  const onCorrigido = vi.fn();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LeituraKmPorReverAviso viaturaId="v1" kmFicha={194220} onCorrigido={onCorrigido} />
    </QueryClientProvider>
  );
  return onCorrigido;
}

describe('LeituraKmPorReverAviso', () => {
  beforeEach(() => {
    rpc.mockReset().mockResolvedValue({ error: null });
    linhas.atual = [LEITURA];
    permissao.editar = true;
  });

  it('aceitar corrige a ficha e recarrega a viatura', async () => {
    const onCorrigido = abrir();
    fireEvent.click(await screen.findByRole('button', { name: /aceitar e corrigir/i }));
    await waitFor(() => expect(onCorrigido).toHaveBeenCalledOnce());
    expect(rpc).toHaveBeenCalledWith('rever_leitura_km', {
      p_leitura_id: 'l1',
      p_aceitar: true,
      p_km_ficha: 194220,
    });
  });

  it('recusar não recarrega a viatura', async () => {
    const onCorrigido = abrir();
    fireEvent.click(await screen.findByRole('button', { name: /recusar/i }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('rever_leitura_km', {
        p_leitura_id: 'l1',
        p_aceitar: false,
        p_km_ficha: 194220,
      })
    );
    expect(onCorrigido).not.toHaveBeenCalled();
  });

  it('se a gravação falhar, a viatura não é dada como corrigida', async () => {
    rpc.mockResolvedValue({ error: { message: 'Sem permissão' } });
    const onCorrigido = abrir();
    fireEvent.click(await screen.findByRole('button', { name: /aceitar e corrigir/i }));
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(onCorrigido).not.toHaveBeenCalled();
  });

  it('sem permissão para editar viaturas, não aparece', () => {
    permissao.editar = false;
    abrir();
    expect(screen.queryByText(/por confirmar/i)).toBeNull();
  });
});
