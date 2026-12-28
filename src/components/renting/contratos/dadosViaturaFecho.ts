import type { ContratoRenting } from '@/types/contratoRenting';

export type ContratoDadosViatura = Pick<
  ContratoRenting,
  | 'estado_operacional'
  | 'km_saida'
  | 'km_entrada'
  | 'kms_incluidos'
  | 'km_adicional_valor'
  | 'combustivel_saida'
  | 'combustivel_entrada'
  | 'eletricidade_saida'
  | 'eletricidade_entrada'
>;

const OITAVOS: Record<string, number> = {
  reserva: 0,
  vazio: 0,
  '1/8': 1,
  '1/4': 2,
  '3/8': 3,
  '1/2': 4,
  '5/8': 5,
  '3/4': 6,
  '7/8': 7,
  cheio: 8,
};

function lerOitavos(valor: string | null | undefined): number | null {
  const chave = (valor ?? '').trim().toLowerCase();
  if (!chave) return null;
  return chave in OITAVOS ? OITAVOS[chave] : null;
}

function lerPercentagem(valor: string | null | undefined): number | null {
  const limpo = (valor ?? '').trim();
  if (!limpo.endsWith('%')) return null;
  const n = Number(limpo.slice(0, -1).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export interface DiferencaNivel {
  delta: number;
  texto: string;
}

export function diferencaNivelEnergia(
  saida: string | null | undefined,
  entrada: string | null | undefined
): DiferencaNivel | null {
  const sOit = lerOitavos(saida);
  const eOit = lerOitavos(entrada);
  if (sOit != null && eOit != null) {
    const delta = eOit - sOit;
    if (delta === 0) return { delta: 0, texto: 'Igual à saída' };
    return { delta, texto: `${delta > 0 ? '+' : ''}${delta}/8` };
  }

  const sPct = lerPercentagem(saida);
  const ePct = lerPercentagem(entrada);
  if (sPct != null && ePct != null) {
    const delta = Math.round(ePct - sPct);
    if (delta === 0) return { delta: 0, texto: 'Igual à saída' };
    return { delta, texto: `${delta > 0 ? '+' : ''}${delta}%` };
  }

  return null;
}

export function deveMostrarDadosViaturaFecho(contrato: ContratoDadosViatura): boolean {
  const fechado =
    contrato.estado_operacional === 'fechado' || contrato.estado_operacional === 'devolvido';
  const temEntrada =
    contrato.km_entrada != null ||
    Boolean(contrato.combustivel_entrada?.trim()) ||
    Boolean(contrato.eletricidade_entrada?.trim());
  return fechado || temEntrada;
}
