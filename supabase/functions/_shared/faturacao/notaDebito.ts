// Anulação de uma Nota de Crédito na KeyInvoice com uma Nota de Débito.
// TS puro, sem APIs de Deno: usado pela edge function faturacao-emitir e
// testado pelo Vitest (src/lib/faturacaoNotaDebito.test.ts).
//
// A API da KeyInvoice não anula notas de crédito: o setDocumentVoid só aceita
// faturas (e nesse caso é ela que emite a NC) e recusa a NC com "Tipo de
// documento inválido". Não há outro método para isso (testado na conta DEMO a
// 22/12/2026). O que a lei prevê para desfazer uma NC é um documento de débito
// do mesmo valor, ligado a ela: é isso que se monta aqui, a partir da própria NC
// lida na KeyInvoice, para o total sair igual ao cêntimo.

import { round2 } from './totais.ts';

/** Linha de um documento como o getDocument da KeyInvoice a devolve (tudo em texto). */
export interface LinhaDocumentoKI {
  IdProduct?: string | null;
  ProductName?: string | null;
  UnitPrice?: string | number | null;
  Qty?: string | number | null;
  Discount?: string | number | null;
  TaxValue?: string | number | null;
}

/** Documento como o getDocument da KeyInvoice o devolve (`Data`). */
export interface DocumentoKI {
  DocType?: string | number | null;
  DocSeries?: string | number | null;
  DocNum?: string | number | null;
  IdClient?: string | number | null;
  GrossTotal?: string | number | null;
  Lines?: LinhaDocumentoKI[] | null;
}

export interface OpcoesNotaDebito {
  /** Tipo de documento "Nota de Débito" na conta (KeyInvoice: 8). */
  doctypeND: string;
  /** Série da Nota de Débito; sem ela a KeyInvoice usa a série por omissão da chave. */
  serieND?: string | null;
  /** Motivo escrito por quem anulou: fica nas observações da Nota de Débito. */
  motivo: string;
  /** Conta configurada com preços com IVA incluído (ver precoParaProvider). */
  precosComIva: boolean;
  /** Taxa de IVA (%) → IdTax da conta (getTaxes). */
  idTaxPorTaxa: Record<number, string>;
}

/** "7 68/48": o número completo de um documento da KeyInvoice. */
export function numeroDocumentoKI(
  doctype: string | number | null | undefined,
  serie: string | number | null | undefined,
  docnum: string | number | null | undefined
): string {
  const tipo = String(doctype ?? '').trim();
  const num = String(docnum ?? '').trim();
  const s = String(serie ?? '').trim();
  return s ? `${tipo} ${s}/${num}` : `${tipo} ${num}`;
}

/** Número de um campo da KeyInvoice; vazio ou ausente dá NaN (nunca 0). */
const num = (v: unknown): number => {
  if (v == null) return NaN;
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.') || 'x');
  return Number.isFinite(n) ? n : NaN;
};

/**
 * Parâmetros do insertDocument da Nota de Débito que anula a NC `nc`.
 * Copia as linhas da NC (artigo, quantidade, preço, IVA e desconto) e liga a ND
 * à NC pelo DocReference. Lança se a NC vier incompleta: nesse caso nada se emite.
 */
export function corpoNotaDebitoDeAnulacao(
  nc: DocumentoKI,
  opcoes: OpcoesNotaDebito
): Record<string, unknown> {
  const numeroNc = numeroDocumentoKI(nc.DocType, nc.DocSeries, nc.DocNum);
  const idClient = String(nc.IdClient ?? '').trim();
  if (!idClient) {
    throw new Error(`A KeyInvoice não indicou o cliente da nota de crédito ${numeroNc}.`);
  }
  const linhas = nc.Lines ?? [];
  if (!linhas.length) {
    throw new Error(`A KeyInvoice não devolveu as linhas da nota de crédito ${numeroNc}.`);
  }
  if (!String(opcoes.doctypeND ?? '').trim()) {
    throw new Error('A conta KeyInvoice não tem o tipo de documento Nota de Débito configurado.');
  }

  const DocLines = linhas.map((l, i) => {
    const idProduct = String(l.IdProduct ?? '').trim();
    const precoSemIva = num(l.UnitPrice);
    const taxa = num(l.TaxValue);
    const qtd = num(l.Qty);
    if (
      !idProduct ||
      !Number.isFinite(precoSemIva) ||
      precoSemIva < 0 ||
      !Number.isFinite(qtd) ||
      qtd <= 0
    ) {
      throw new Error(
        `A linha ${i + 1} da nota de crédito ${numeroNc} veio incompleta da KeyInvoice.`
      );
    }
    if (!Number.isFinite(taxa)) {
      throw new Error(`A linha ${i + 1} da nota de crédito ${numeroNc} não tem taxa de IVA.`);
    }
    const idTax = opcoes.idTaxPorTaxa[taxa];
    if (!idTax) {
      throw new Error(`A taxa de IVA de ${taxa}% não existe nesta conta KeyInvoice.`);
    }
    // Com preços com IVA incluído a conta tira o IVA de dentro do preço: manda-se o
    // preço com IVA arredondado a cêntimos, como na emissão (precoParaProvider).
    // Sem eles vai o preço sem IVA exatamente como a KeyInvoice o guardou.
    const preco = opcoes.precosComIva
      ? String(round2(precoSemIva * (1 + taxa / 100)))
      : String(l.UnitPrice).trim();
    const desconto = num(l.Discount);
    const nome = String(l.ProductName ?? '').trim();
    return {
      IdProduct: idProduct,
      ProductName: `Anulação da nota de crédito ${numeroNc}${nome ? ` (${nome})` : ''}`.slice(
        0,
        180
      ),
      Qty: String(qtd),
      Price: preco,
      IdTax: String(idTax),
      ...(Number.isFinite(desconto) && desconto > 0 ? { Discount: String(desconto) } : {}),
    };
  });

  const motivo = String(opcoes.motivo ?? '').trim();
  const serie = String(opcoes.serieND ?? '').trim();
  return {
    DocType: String(opcoes.doctypeND),
    ...(serie ? { DocSeries: serie } : {}),
    IdClient: idClient,
    DocLines,
    Comments: `Anulação da nota de crédito ${numeroNc}${motivo ? ` | ${motivo}` : ''}`.slice(
      0,
      250
    ),
    DocReference: numeroNc,
  };
}

/** Valor em cêntimos inteiros: compara totais sem erros de vírgula flutuante. */
const centimos = (v: number): number => Math.round(round2(v) * 100);

/** A Nota de Débito saiu com o total da NC (tolerância de 1 cêntimo)? */
export function totalNotaDebitoBate(
  totalNc: number | null | undefined,
  totalNd: number | null | undefined
): boolean {
  if (totalNc == null || totalNd == null) return true;
  if (!Number.isFinite(totalNc) || !Number.isFinite(totalNd)) return true;
  return Math.abs(centimos(totalNc) - centimos(totalNd)) <= 1;
}

/** Documento como o documentsList da KeyInvoice o devolve (`Data.Documents`). */
export interface ResumoDocumentoKI {
  DocType?: string | number | null;
  DocSeries?: string | number | null;
  DocNum?: string | number | null;
  GrossTotal?: string | number | null;
}

/** Máximo de Notas de Débito lidas uma a uma à procura da anulação já feita. */
export const MAX_CANDIDATOS_ND = 20;

/**
 * Notas de Débito do cliente da NC que podem ser a sua anulação: o mesmo total
 * (ao cêntimo), as mais recentes primeiro. Sem total na NC, vão todas. Quem decide
 * é a referência à NC, lida depois documento a documento (notaDebitoAnulaNc).
 */
export function candidatosNotaDebito(
  documentos: ResumoDocumentoKI[] | null | undefined,
  totalNc: unknown
): ResumoDocumentoKI[] {
  const alvo = num(totalNc);
  return (documentos ?? [])
    .filter((d) => d && String(d.DocNum ?? '').trim() !== '')
    .filter(
      (d) =>
        !Number.isFinite(alvo) ||
        (Number.isFinite(num(d.GrossTotal)) &&
          Math.abs(centimos(num(d.GrossTotal)) - centimos(alvo)) <= 1)
    )
    .sort((a, b) => num(b.DocNum) - num(a.DocNum))
    .slice(0, MAX_CANDIDATOS_ND);
}

/** A Nota de Débito lida (getDocument) é a anulação da NC `numeroNc`? Liga-se pela referência. */
export function notaDebitoAnulaNc(
  nd: { Reference?: unknown } | null | undefined,
  numeroNc: string
): boolean {
  const norm = (v: unknown) =>
    String(v ?? '')
      .replace(/\s+/g, ' ')
      .trim();
  const ref = norm(nd?.Reference);
  return ref !== '' && ref === norm(numeroNc);
}

// ── Trinco da anulação (invoices.erro_msg da NC) ──
// Dois cliques ou dois utilizadores a anular a mesma NC não podem emitir duas
// Notas de Débito. Quem anula grava primeiro uma destas marcas na NC e só avança
// se a gravou (compare-and-swap); no fim a marca sai.
const EM_CURSO = 'Anulação em curso desde ';
const POR_CONFIRMAR = 'Anulação por confirmar desde ';
/** Um pedido vivo nunca passa disto (limite de relógio das edge functions: 400 s). */
export const ESPERA_ANULACAO_EM_CURSO_MS = 7 * 60_000;
/** Depois de uma resposta duvidosa, dá-se tempo à KeyInvoice antes de voltar a procurar. */
export const ESPERA_ANULACAO_POR_CONFIRMAR_MS = 2 * 60_000;

export function marcaAnulacao(estado: 'em_curso' | 'por_confirmar', agora: Date): string {
  return (estado === 'em_curso' ? EM_CURSO : POR_CONFIRMAR) + agora.toISOString();
}

/** A marca em erro_msg é deste trinco (e não outro texto qualquer)? */
export function eMarcaAnulacao(erroMsg: string | null | undefined): boolean {
  const s = String(erroMsg ?? '');
  return s.startsWith(EM_CURSO) || s.startsWith(POR_CONFIRMAR);
}

/**
 * Pode começar (ou retomar) a anulação da NC com este erro_msg? Retomar é seguro:
 * antes de emitir procura-se na KeyInvoice a Nota de Débito que já a anule, e
 * nesse caso não se cria outra. Texto que não seja uma marca deste trinco não
 * bloqueia.
 */
export function podeIniciarAnulacao(
  erroMsg: string | null | undefined,
  agora: Date
): { pode: true } | { pode: false; erro: string } {
  const s = String(erroMsg ?? '');
  const desde = (prefixo: string) => Date.parse(s.slice(prefixo.length));
  if (s.startsWith(EM_CURSO)) {
    const t = desde(EM_CURSO);
    if (Number.isFinite(t) && agora.getTime() - t < ESPERA_ANULACAO_EM_CURSO_MS) {
      return {
        pode: false,
        erro: 'Esta nota de crédito já está a ser anulada. Aguarde um momento e atualize a página.',
      };
    }
  } else if (s.startsWith(POR_CONFIRMAR)) {
    const t = desde(POR_CONFIRMAR);
    if (Number.isFinite(t) && agora.getTime() - t < ESPERA_ANULACAO_POR_CONFIRMAR_MS) {
      return {
        pode: false,
        erro:
          'A KeyInvoice não confirmou a última tentativa de anular esta nota de crédito. ' +
          'Tente de novo daqui a 2 minutos: o WeGest verifica primeiro e não cria uma segunda Nota de Débito.',
      };
    }
  }
  return { pode: true };
}

/** Número da Nota de Débito gravado na NC anulada (invoices.raw_response.anulacao). */
export function notaDebitoDaAnulacao(rawResponse: unknown): string | undefined {
  const numero = (rawResponse as { anulacao?: { nota_debito?: { numero?: unknown } } } | null)
    ?.anulacao?.nota_debito?.numero;
  return typeof numero === 'string' && numero.trim() ? numero.trim() : undefined;
}
