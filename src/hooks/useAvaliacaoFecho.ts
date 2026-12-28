import { useQuery } from '@tanstack/react-query';

import { supabase } from '@/integrations/supabase/client';
import type { AvaliacaoFecho } from '@/lib/diferencasFecho';

/** Datas em que o fecho avaliou os km extra e o combustível em falta do contrato. */
export function useAvaliacaoFecho(contratoId: string) {
  return useQuery({
    // Sob ['renting', 'contratos']: fechar, corrigir ou reverter o contrato já a refresca.
    queryKey: ['renting', 'contratos', 'avaliacao-fecho', contratoId],
    queryFn: async (): Promise<AvaliacaoFecho> => {
      // `*` e não a lista: combustivel_avaliado_em só existe depois da migração
      // 20261228180000, e pedi-la pelo nome antes disso dava erro.
      const { data, error } = await supabase
        .from('contratos_renting')
        .select('*')
        .eq('id', contratoId)
        .single();
      if (error) throw error;
      const linha = data as typeof data & { combustivel_avaliado_em?: string | null };
      return {
        km: linha.km_excedente_avaliado_em,
        combustivel: linha.combustivel_avaliado_em ?? null,
      };
    },
  });
}
