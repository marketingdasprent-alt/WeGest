import { round2, TOLERANCIA_TOTAL } from '../../supabase/functions/_shared/faturacao/totais';

/**
 * Máximo que uma nota de crédito pode ter. O documento fiscal pode valer menos que a cobrança
 * (26 FT da Sul, 10/2026): vale o menor. Se vale só uns cêntimos a mais, por arredondamento por
 * linha, vale o do documento; senão a fatura ficava com esses cêntimos em aberto no fornecedor.
 */
export function tetoNotaCredito(saldoWegest: number, saldoFiscal: number | null): number {
  if (saldoFiscal == null || saldoWegest <= 0) return round2(Math.max(0, saldoWegest));
  const aMais = round2(saldoFiscal - saldoWegest);
  if (aMais > TOLERANCIA_TOTAL) return round2(saldoWegest);
  return round2(saldoFiscal);
}

/** Valor a lançar na conta-corrente: a base de dados recusa mais do que o saldo da cobrança. */
export function creditoContaCorrente(valorDocumento: number, saldoWegest: number): number {
  return round2(Math.min(valorDocumento, saldoWegest));
}

/**
 * Preço sem IVA que, somado o IVA, dá o total pedido. Com dois decimais cerca de um em cada
 * cinco totais (IVA 23%) falha por um cêntimo; só nesses vai com quatro. É exato nas contas com
 * preços com IVA (precoParaProvider); nas outras depende de como o fornecedor arredonda a linha.
 */
export function baseParaTotal(totalComIva: number, taxaIva: number): number {
  const fator = 1 + taxaIva / 100;
  const base = round2(totalComIva / fator);
  if (round2(base * fator) === round2(totalComIva)) return base;
  return Math.round((totalComIva / fator) * 10000) / 10000;
}
