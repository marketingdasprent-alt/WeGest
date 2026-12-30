import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

type Resumo = Omit<Database['public']['Tables']['motorista_recibos']['Insert'], 'tipo'> & {
  semana_referencia_inicio: string;
};

/**
 * Põe o resumo da semana na conta do motorista; se já lá houver um, substitui-o.
 * Só mexe em linhas de tipo 'relatorio': o upsert por semana que havia aqui
 * apagava o recibo verde que o motorista tivesse entregue nessa semana.
 */
export async function guardarResumoNaConta(resumo: Resumo): Promise<void> {
  const { data: atualizados, error: erroUpdate } = await supabase
    .from('motorista_recibos')
    .update(resumo)
    .eq('motorista_id', resumo.motorista_id)
    .eq('semana_referencia_inicio', resumo.semana_referencia_inicio)
    .eq('tipo', 'relatorio')
    .select('id');
  if (erroUpdate) throw erroUpdate;
  if (atualizados?.length) return;

  const { error } = await supabase
    .from('motorista_recibos')
    .insert({ ...resumo, tipo: 'relatorio' });
  if (error) throw error;
}
