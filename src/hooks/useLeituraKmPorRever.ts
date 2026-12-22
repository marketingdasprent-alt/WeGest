import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { toast } from 'sonner';

import { supabase } from '@/integrations/supabase/client';
import { errorMessage } from '@/utils/errorMessage';

// `estado_revisao` e a RPC vêm da migração 20261222150000 — cliente sem tipos
// até regenerar o types.ts.
const db = supabase as unknown as SupabaseClient;

const QUERY_KEY = 'km-por-rever';

export interface LeituraKmPorRever {
  id: string;
  km: number;
  motorista: string | null;
  enviadaEm: string;
  fotoUrl: string | null;
}

interface LinhaLeitura {
  id: string;
  km_confirmado: number;
  foto_url: string | null;
  created_at: string;
  motorista: { nome: string | null } | null;
}

/** A última leitura do motorista abaixo da ficha que ainda ninguém reviu. */
export function useLeituraKmPorRever(viaturaId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: [QUERY_KEY, viaturaId],
    enabled: enabled && !!viaturaId,
    queryFn: async (): Promise<LeituraKmPorRever | null> => {
      const { data, error } = await db
        .from('viatura_km_leituras')
        .select('id, km_confirmado, foto_url, created_at, motorista:motoristas_ativos (nome)')
        .eq('viatura_id', viaturaId!)
        .eq('estado_revisao', 'por_rever')
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) throw error;

      const linha = (data as unknown as LinhaLeitura[] | null)?.[0];
      if (!linha) return null;

      let fotoUrl: string | null = null;
      if (linha.foto_url) {
        // Sem foto a equipa ainda pode decidir: o cartão avisa que não abriu.
        const { data: assinado } = await supabase.storage
          .from('viatura-km')
          .createSignedUrl(linha.foto_url, 3600);
        fotoUrl = assinado?.signedUrl ?? null;
      }

      return {
        id: linha.id,
        km: linha.km_confirmado,
        motorista: linha.motorista?.nome ?? null,
        enviadaEm: linha.created_at,
        fotoUrl,
      };
    },
  });
}

interface ReverParams {
  id: string;
  aceitar: boolean;
  /** O km que está no ecrã: a base recusa se a ficha entretanto mudou. */
  kmFicha: number | null;
}

export function useReverLeituraKm(viaturaId: string | null | undefined) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, aceitar, kmFicha }: ReverParams) => {
      const { error } = await db.rpc('rever_leitura_km', {
        p_leitura_id: id,
        p_aceitar: aceitar,
        p_km_ficha: kmFicha,
      });
      if (error) throw error;
    },
    onSuccess: (_data, { aceitar }) => {
      toast.success(aceitar ? 'Quilómetros da viatura corrigidos' : 'Leitura recusada');
    },
    onError: (error: unknown) => {
      toast.error(errorMessage(error, 'Não foi possível guardar a revisão.'));
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: [QUERY_KEY, viaturaId] }),
        queryClient.invalidateQueries({ queryKey: ['viaturas'] }),
        queryClient.invalidateQueries({ queryKey: ['km-da-semana'] }),
      ]),
  });
}
