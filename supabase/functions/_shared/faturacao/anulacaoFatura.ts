// Anulação de uma fatura (FT/FR) no programa de faturação, pedida pelo "Anular
// faturação" do WeGest. TS puro, sem APIs de Deno: usado pela edge function
// faturacao-emitir e testado pelo Vitest (src/lib/faturacaoAnulacaoFatura.test.ts).
//
// Na KeyInvoice o setDocumentVoid só anula a fatura do próprio dia. A uma fatura de
// um dia anterior responde com uma nota de crédito pelo valor total, emitida em vez
// da anulação (testado na DEMO a 23/12/2026): por isso o WeGest só a pede para
// faturas de hoje (dia de Lisboa) e as outras seguem por nota de crédito. Aceita
// anular uma fatura que já tem nota de crédito parcial, deixando a NC a apontar para
// uma fatura anulada: é o WeGest que tem de recusar esse caso. Recusa a fatura
// liquidada por recibo.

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

/** Dia de hoje em Lisboa (AAAA-MM-DD): a KeyInvoice decide pelo dia português. */
export function hojeEmLisboa(agora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Lisbon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(agora);
  const v = (t: string) => partes.find((p) => p.type === t)?.value ?? '';
  return `${v('year')}-${v('month')}-${v('day')}`;
}

/** A fatura não é de hoje (ou não tem data legível): a KeyInvoice já não a anula e
 *  pedir a anulação emitia uma nota de crédito. Corrige-se por nota de crédito. */
export function faturaSoPorNotaCredito(
  dataDocumento: string | null | undefined,
  hoje: string
): boolean {
  const d = String(dataDocumento ?? '').slice(0, 10);
  return !/^\d{4}-\d{2}-\d{2}$/.test(d) || d !== hoje;
}

function dataPt(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : d;
}

export function mensagemSoNotaCredito(
  numero: string,
  dataDocumento: string | null | undefined
): string {
  const d = String(dataDocumento ?? '').trim();
  return (
    `A KeyInvoice só anula faturas do próprio dia: a fatura ${numero}` +
    `${d ? ` (de ${dataPt(d)})` : ''} corrige-se por nota de crédito.`
  );
}

/** A fatura não é de hoje: nada foi pedido à KeyInvoice; segue por nota de crédito. */
export class FaturaSoPorNotaCreditoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FaturaSoPorNotaCreditoError';
  }
}

/** O setDocumentVoid devolveu outro documento em vez de anular: o número da nota de
 *  crédito que a KeyInvoice emitiu. Ao anular, a resposta é só { Voided, Message }. */
export function notaCreditoNaResposta(
  data: unknown,
  fatura: { doctype: string; serie: string; docnum: string }
): string | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const d = data as Record<string, unknown>;
  const tipo = d.DocType != null ? String(d.DocType).trim() : '';
  const num = d.DocNum != null ? String(d.DocNum).trim() : '';
  if (!tipo || !num) return null;
  const serie = d.DocSeries != null ? String(d.DocSeries).trim() : '';
  const mesmo =
    tipo === String(fatura.doctype) &&
    num === String(fatura.docnum) &&
    (!serie || serie === String(fatura.serie));
  if (mesmo) return null;
  const completo = d.FullDocNumber != null ? String(d.FullDocNumber).trim() : '';
  return completo || `${tipo} ${serie ? `${serie}/` : ''}${num}`;
}

export function mensagemNotaCreditoEmVezDeAnular(numero: string, nc: string): string {
  return (
    `A KeyInvoice não anulou a fatura ${numero}: emitiu em vez disso a nota de crédito ${nc} ` +
    'pelo valor total. Não emita outra nota de crédito para esta fatura.'
  );
}
