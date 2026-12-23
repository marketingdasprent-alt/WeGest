import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { CONTRATO_SELECT_LEITURA, juntarTotais } from '@/hooks/useContratosRenting';
import { normalizeMatricula } from '@/components/renting/contratos/contratosUtils';
import {
  padraoMatricula,
  umaVersaoPorContrato,
} from '@/components/renting/contratos/pesquisaMatricula';
import { comMatriculaDaFicha, type ContratoComFicha } from '@/utils/matriculaContrato';
import type { ContratoRenting } from '@/types/contratoRenting';

type Pessoa = { nome: string | null; nif: string | null } | null;

interface CondutorEmbebido {
  is_principal: boolean | null;
  motoristas_ativos: Pessoa;
  clientes: Pessoa;
}

export interface ContratoPorMatricula extends ContratoRenting {
  condutorNome: string | null;
  condutorNif: string | null;
}

/**
 * Todos os contratos que tiveram a viatura, incluindo aqueles de onde ela saiu
 * por troca. A lista normal só traz a versão actual de cada contrato, que já
 * tem a matrícula nova, e por isso a pesquisa não os encontrava.
 */
export function useContratosPorMatricula(termo: string | null) {
  return useQuery({
    queryKey: ['renting', 'contratos', 'por-matricula', termo],
    queryFn: async (): Promise<ContratoPorMatricula[]> => {
      if (!termo) return [];
      const padrao = padraoMatricula(termo);
      const contemTermo = (m: string | null) => normalizeMatricula(m ?? '').includes(termo);

      const { data: viaturas, error: errViaturas } = await supabase
        .from('viaturas')
        .select('id, matricula')
        .ilike('matricula', padrao);
      if (errViaturas) throw errViaturas;
      const viaturaIds = new Set(
        (viaturas ?? []).filter((v) => contemTermo(v.matricula)).map((v) => v.id)
      );

      // Pela viatura (como o histórico da viatura) e pelo texto gravado no contrato.
      const condicoes = [`matricula.ilike.${padrao}`];
      if (viaturaIds.size > 0) condicoes.push(`viatura_id.in.(${[...viaturaIds].join(',')})`);

      const { data, error } = await supabase
        .from('contratos_renting')
        .select(
          `${CONTRATO_SELECT_LEITURA}, contrato_condutores(is_principal, motoristas_ativos(nome, nif), clientes(nome, nif))`
        )
        .is('deleted_at', null)
        .or(condicoes.join(','))
        .order('data_inicio', { ascending: false });
      if (error) throw error;

      const versoes = (
        (data ?? []) as unknown as (ContratoComFicha & {
          contrato_condutores: CondutorEmbebido[] | null;
        })[]
      ).filter((c) => contemTermo(c.matricula) || (!!c.viatura_id && viaturaIds.has(c.viatura_id)));

      const contratos = umaVersaoPorContrato(versoes).map(({ contrato_condutores, ...c }) => {
        const principal = (contrato_condutores ?? []).find((x) => x.is_principal);
        const pessoa = principal?.motoristas_ativos ?? principal?.clientes ?? null;
        return {
          ...comMatriculaDaFicha(c),
          condutorNome: pessoa?.nome ?? null,
          condutorNif: pessoa?.nif ?? null,
        };
      });
      return juntarTotais(contratos);
    },
    enabled: !!termo,
    staleTime: 30_000,
  });
}
