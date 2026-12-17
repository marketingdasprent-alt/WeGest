import type { ContratoEstadoFinanceiro } from '@/types/contratoRenting';

/** Os mesmos campos que `fn_contratos_imutabilidade_facturados` protege na BD. */
export const CAMPOS_CONGELADOS_AO_FATURAR = [
  'tarifa_diaria',
  'desconto_percentagem',
  'taxa_iva',
  'valor_total_manual',
  'franquia_valor',
  'caucao_valor',
  'kms_incluidos',
  'km_adicional_valor',
] as const;

/** Contrato já faturado: o formulário não pode recalcular nem preencher valores. */
export function temValoresCongelados(estado: ContratoEstadoFinanceiro | null | undefined): boolean {
  return estado === 'facturado' || estado === 'pago';
}
