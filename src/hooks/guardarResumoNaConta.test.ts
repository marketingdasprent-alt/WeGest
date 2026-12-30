import { beforeEach, describe, expect, it, vi } from 'vitest';

import { supabase } from '@/integrations/supabase/client';
import { guardarResumoNaConta } from './guardarResumoNaConta';

const resumo = {
  motorista_id: 'm1',
  descricao: 'Resumo',
  ficheiro_url: 'm1/r.pdf',
  semana_referencia_inicio: '2026-12-21',
};

type Resposta = { data: unknown; error: unknown };

function mockar(update: Resposta, insert: Resposta = { data: null, error: null }) {
  const eq = vi.fn();
  const cadeia = { eq, select: vi.fn().mockResolvedValue(update) };
  eq.mockReturnValue(cadeia);
  const tabela = { update: vi.fn(() => cadeia), insert: vi.fn().mockResolvedValue(insert) };
  (supabase.from as unknown as ReturnType<typeof vi.fn>).mockReturnValue(tabela);
  return { eq, ...tabela };
}

describe('guardarResumoNaConta', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sem resumo nessa semana, cria um novo', async () => {
    const t = mockar({ data: [], error: null });
    await guardarResumoNaConta(resumo);
    expect(t.insert).toHaveBeenCalledWith({ ...resumo, tipo: 'relatorio' });
  });

  it('com resumo nessa semana, substitui-o e nunca toca no recibo verde', async () => {
    const t = mockar({ data: [{ id: 'r1' }], error: null });
    await guardarResumoNaConta(resumo);
    expect(t.eq).toHaveBeenCalledWith('tipo', 'relatorio');
    expect(t.insert).not.toHaveBeenCalled();
  });

  it('passa o erro a quem chamou', async () => {
    mockar({ data: [], error: null }, { data: null, error: { code: '23505' } });
    await expect(guardarResumoNaConta(resumo)).rejects.toMatchObject({ code: '23505' });
  });
});
