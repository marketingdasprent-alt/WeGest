import type { ContratoRenting } from '@/types/contratoRenting';

export type ContratoComFicha = ContratoRenting & {
  viaturas?: { matricula: string | null } | null;
};

/**
 * Mostra a matrícula da ficha da viatura. A gravada no contrato é uma cópia do
 * dia em que foi feito e não acompanha as correcções da ficha: no contrato 804
 * a lista mostrava M e o detalhe N. Sem ficha acessível, fica a cópia.
 */
export function comMatriculaDaFicha<T extends ContratoComFicha>(linha: T): Omit<T, 'viaturas'> {
  const { viaturas, ...contrato } = linha;
  return { ...contrato, matricula: viaturas?.matricula || contrato.matricula };
}
