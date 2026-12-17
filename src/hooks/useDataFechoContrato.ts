import { useQuery } from '@tanstack/react-query';

import { supabase } from '@/integrations/supabase/client';

interface ContratoFechado {
  regime: string | null;
  estado_operacional: string;
  tipo_fecho: string | null;
  data_fim: string | null;
}

interface EventoRecolha {
  data_inicio: string;
  descricao: string | null;
}

/** Data em que o contrato acabou mesmo (a escolhida no diálogo de fecho), ou
 *  null se não se souber. Num rent-a-car a recolha existe desde a abertura com
 *  a data prevista: essa só conta quando há sinal de que o fecho a escreveu. */
export function escolherDataFecho(
  contrato: ContratoFechado | null,
  recolha: EventoRecolha | null
): string | null {
  if (!contrato || !recolha) return null;
  // tipo_fecho só é escrito pelo diálogo de fecho, e limpo ao reverter.
  if (!contrato.tipo_fecho || !['fechado', 'devolvido'].includes(contrato.estado_operacional))
    return null;

  const escritaPeloFecho =
    contrato.regime === 'tvde' || !!recolha.descricao?.includes('Fecho do contrato #');
  // As observações do contrato substituem a descrição do evento; aí, uma data
  // diferente da prevista continua a denunciar o fecho.
  const diferenteDaPrevista =
    !!contrato.data_fim &&
    new Date(contrato.data_fim).getTime() !== new Date(recolha.data_inicio).getTime();

  return escritaPeloFecho || diferenteDaPrevista ? recolha.data_inicio : null;
}

export function useDataFechoContrato(contratoId: string | null | undefined) {
  return useQuery({
    queryKey: ['contrato-historico', contratoId ?? null, 'data-fecho'],
    queryFn: async (): Promise<string | null> => {
      if (!contratoId) return null;
      const [contrato, recolha] = await Promise.all([
        supabase
          .from('contratos_renting')
          .select('regime, estado_operacional, tipo_fecho, data_fim')
          .eq('id', contratoId)
          .maybeSingle(),
        // A mais recente, a mesma que useFecharContrato actualiza.
        supabase
          .from('calendario_eventos')
          .select('data_inicio, descricao')
          .eq('origem_tipo', 'contrato_renting')
          .eq('origem_id', contratoId)
          .eq('tipo', 'recolha')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (contrato.error) throw contrato.error;
      if (recolha.error) throw recolha.error;
      return escolherDataFecho(contrato.data, recolha.data);
    },
    enabled: !!contratoId,
    staleTime: 15_000,
  });
}
