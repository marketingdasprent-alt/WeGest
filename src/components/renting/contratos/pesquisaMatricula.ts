import type { ContratoRenting } from '@/types/contratoRenting';
import { normalizeMatricula } from './contratosUtils';

/**
 * Termo normalizado quando a pesquisa parece uma matrícula, senão `null`.
 * Exige um algarismo e 4 a 8 caracteres: nomes e NIFs não vão à base de dados.
 */
export function termoDeMatricula(pesquisa: string): string | null {
  const termo = normalizeMatricula(pesquisa.trim());
  return /^(?=.*\d)[a-z0-9]{4,8}$/.test(termo) ? termo : null;
}

/** Padrão ILIKE que apanha a matrícula com ou sem hífens e espaços ("BX12" → "%b%x%1%2%"). */
export function padraoMatricula(termo: string): string {
  return `%${termo.split('').join('%')}%`;
}

/**
 * Uma linha por contrato (código): a versão actual ou, se a viatura já saiu do
 * contrato por troca, a última versão em que lá esteve.
 */
export function umaVersaoPorContrato<
  T extends Pick<ContratoRenting, 'codigo' | 'versao' | 'substituido_em'>,
>(versoes: T[]): T[] {
  const porCodigo = new Map<number, T>();
  for (const v of versoes) {
    const escolhida = porCodigo.get(v.codigo);
    const melhor =
      !escolhida ||
      (escolhida.substituido_em && !v.substituido_em) ||
      (!!escolhida.substituido_em === !!v.substituido_em && v.versao > escolhida.versao);
    if (melhor) porCodigo.set(v.codigo, v);
  }
  return [...porCodigo.values()];
}
