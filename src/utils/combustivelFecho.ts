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

/** Nível de combustível em oitavos de depósito; null se não se reconhece. */
export function lerOitavos(valor: string | null | undefined): number | null {
  const chave = (valor ?? '').trim().toLowerCase();
  if (!chave) return null;
  return chave in OITAVOS ? OITAVOS[chave] : null;
}

export interface CombustivelEmFalta {
  /** Oitavos de depósito a menos do que à saída. */
  oitavos: number;
  valor: number;
}

/**
 * Combustível em falta e quanto custa — a mesma conta que
 * fn_combustivel_cobrar_fecho faz na BD; aqui serve para o gestor a ver antes
 * de fechar. null quando não há nada a cobrar (sem preço, nível ilegível, igual
 * ou acima do de saída).
 */
export function calcularCombustivelEmFalta(input: {
  saida: string | null | undefined;
  entrada: string | null | undefined;
  precoOitavo: number | null | undefined;
}): CombustivelEmFalta | null {
  const saida = lerOitavos(input.saida);
  const entrada = lerOitavos(input.entrada);
  if (saida == null || entrada == null || !input.precoOitavo) return null;
  const oitavos = saida - entrada;
  if (oitavos <= 0) return null;
  return { oitavos, valor: Math.round(oitavos * input.precoOitavo * 100) / 100 };
}
