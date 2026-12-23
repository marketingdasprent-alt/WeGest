// Anulação de uma fatura (FT/FR) no programa de faturação, pedida pelo "Anular
// faturação" do WeGest. TS puro, sem APIs de Deno: usado pela edge function
// faturacao-emitir e testado pelo Vitest (src/lib/faturacaoAnulacaoFatura.test.ts).
//
// Na KeyInvoice o setDocumentVoid anula a fatura e não emite nota de crédito
// (testado na DEMO a 23/12/2026). Aceita anular uma fatura que já tem nota de
// crédito parcial, deixando a NC a apontar para uma fatura anulada: é o WeGest
// que tem de recusar esse caso. Recusa a fatura liquidada por recibo.

export interface FaturaDaCobranca {
  id: string;
  tipo: string;
  status: string;
  numero: string | null;
}

export type EscolhaFatura<T extends FaturaDaCobranca> =
  | { tipo: 'fatura'; fatura: T }
  | { tipo: 'ja_anulada'; fatura: T }
  | { tipo: 'nenhuma' }
  | { tipo: 'varias'; numeros: string[] };

/** A fatura da cobrança a anular: a do número gravado na cobrança, quando existe. */
export function escolherFaturaDaCobranca<T extends FaturaDaCobranca>(
  faturas: T[],
  refExterna: string | null | undefined
): EscolhaFatura<T> {
  const ft = faturas.filter((f) => f.tipo === 'FT' || f.tipo === 'FR');
  const ref = (refExterna ?? '').trim();
  const doNumero = ref ? ft.filter((f) => (f.numero ?? '').trim() === ref) : [];
  const base = doNumero.length > 0 ? doNumero : ft;
  const emitidas = base.filter((f) => f.status === 'emitida');
  if (emitidas.length === 1) return { tipo: 'fatura', fatura: emitidas[0] };
  if (emitidas.length > 1) {
    return { tipo: 'varias', numeros: emitidas.map((f) => f.numero ?? f.id) };
  }
  const anulada = base.find((f) => f.status === 'anulada');
  return anulada ? { tipo: 'ja_anulada', fatura: anulada } : { tipo: 'nenhuma' };
}

export interface NcLigada {
  numero: string | null;
  status: string;
  documento_referencia_id: string | null;
  cobranca_id: string | null;
}

/** Notas de crédito emitidas contra a fatura (mesmo critério do teto das NC).
 *  As anuladas por Nota de Débito também contam: a fatura já tem documentos ligados. */
export function notasCreditoDaFatura<T extends NcLigada>(
  fatura: { id: string; cobranca_id: string | null },
  ncs: T[]
): T[] {
  return ncs.filter(
    (n) =>
      (n.status === 'emitida' || n.status === 'anulada') &&
      (n.documento_referencia_id === fatura.id ||
        (n.documento_referencia_id == null &&
          fatura.cobranca_id != null &&
          n.cobranca_id === fatura.cobranca_id))
  );
}

export function mensagemFaturaComNotaCredito(numero: string, ncs: NcLigada[]): string {
  const lista = ncs
    .map((n) => (n.numero ?? '').trim())
    .filter(Boolean)
    .join(', ');
  return (
    `A fatura ${numero} já tem nota de crédito${lista ? ` (${lista})` : ''} e não pode ser ` +
    'anulada: a correção tem de seguir por nota de crédito.'
  );
}

/** A KeyInvoice responde "Documento está anulado" a quem anula uma fatura já anulada. */
export function eRespostaJaAnulada(erro: string | null | undefined): boolean {
  return /documento\s+est[aá]\s+anulad/i.test(erro ?? '');
}

/** Texto para o ecrã quando a KeyInvoice recusa anular a fatura. */
export function mensagemRecusaAnulacao(numero: string, erro: string | null | undefined): string {
  const texto = (erro ?? '').trim() || 'recusado';
  if (/recibo/i.test(texto)) {
    const recibo = /recibo\s+(\S+(?:\s+\S+\/\d+)?)/i.exec(texto)?.[1];
    return (
      `A KeyInvoice não deixa anular a fatura ${numero}: está liquidada pelo recibo` +
      `${recibo ? ` ${recibo}` : ''}. Anule primeiro o recibo e tente de novo.`
    );
  }
  return `A KeyInvoice recusou anular a fatura ${numero}: ${texto}`;
}
