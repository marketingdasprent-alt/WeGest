// Que documento fiscal (fatura, recibo, nota de crédito ou de débito) pertence a cada linha da
// Faturação, e que documentos estão ligados entre si. Só cálculo, sem rede.
import type { InvoiceMetadata } from '@/types/faturacao';
import { formatDate } from '@/utils/formatters';
import type { DocTipo, FaturacaoRow } from '../faturacao';
import type { NotaCreditoResumo } from './consolidarAnulamentos';

/** O que a anulação deixou gravado no documento (invoices.raw_response.anulacao). */
export interface AnulacaoDocumento {
  motivo?: string | null;
  em?: string | null;
  nota_debito?: {
    doctype?: string | null;
    serie?: string | null;
    docnum?: string | null;
    numero?: string | null;
    total?: number | null;
  } | null;
}

export interface DocumentoFiscal extends InvoiceMetadata {
  anulacao?: AnulacaoDocumento | null;
}

export const NOME_DOCUMENTO: Record<DocumentoFiscal['tipo'], string> = {
  FT: 'Fatura',
  FR: 'Fatura-Recibo',
  NC: 'Nota de crédito',
  RC: 'Recibo',
  ND: 'Nota de débito',
};

/** Documento ligado a outro: abre a linha se estiver na lista, senão só o PDF. */
export interface DocumentoRelacionado {
  chave: string;
  docTipo: DocTipo;
  numero: string;
  data: string | null;
  valor: number | null;
  anulado: boolean;
  linhaId: string | null;
  documento: DocumentoFiscal | null;
}

export interface Relacao {
  rotulo: string;
  texto: string;
  linhaId: string | null;
  documento: DocumentoFiscal | null;
}

export interface LinhaFaturacao extends FaturacaoRow {
  documento: DocumentoFiscal | null;
  relacao: Relacao | null;
}

export type IndiceDocumentos = ReadonlyMap<string, DocumentoFiscal[]>;

const isFatura = (d: DocumentoFiscal) => d.tipo === 'FT' || d.tipo === 'FR';
const semNumero = (n: string | null | undefined) => !n || n === '—';

/** Documentos por cobrança, do mais recente para o mais antigo. */
export function indexarDocumentos(documentos: DocumentoFiscal[]): IndiceDocumentos {
  const indice = new Map<string, DocumentoFiscal[]>();
  for (const d of documentos) {
    if (!d.cobranca_id || d.status === 'erro') continue;
    const lista = indice.get(d.cobranca_id);
    if (lista) lista.push(d);
    else indice.set(d.cobranca_id, [d]);
  }
  indice.forEach((l) => l.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '')));
  return indice;
}

/** A Nota de Débito que anulou uma NC, na forma dos outros documentos (vive dentro da NC). */
export function notaDebitoDaNota(nota: DocumentoFiscal | null): DocumentoFiscal | null {
  const nd = nota?.anulacao?.nota_debito;
  if (!nota || !nd?.docnum) return null;
  return {
    ...nota,
    tipo: 'ND',
    provider_doctype: nd.doctype ?? null,
    provider_docnum: nd.docnum,
    serie: nd.serie ?? null,
    numero: nd.numero ?? null,
    total: nd.total ?? nota.total,
    data_emissao: nota.anulacao?.em ?? null,
    status: 'emitida',
    anulacao: null,
  };
}

function faturaDaCobranca(
  indice: IndiceDocumentos,
  cobrancaId: string | null,
  numero?: string | null
): DocumentoFiscal | null {
  const faturas = (cobrancaId ? (indice.get(cobrancaId) ?? []) : []).filter(isFatura);
  return (
    faturas.find((f) => !semNumero(numero) && f.numero === numero) ??
    faturas.find((f) => f.status === 'emitida') ??
    faturas[0] ??
    null
  );
}

function notaDaLinha(
  row: FaturacaoRow,
  indice: IndiceDocumentos,
  notas: ReadonlyMap<string, NotaCreditoResumo>
): DocumentoFiscal | null {
  const candidatas = (row.cobrancaId ? (indice.get(row.cobrancaId) ?? []) : []).filter(
    (d) => d.tipo === 'NC'
  );
  const nota = row.notaCreditoId ? notas.get(row.notaCreditoId) : undefined;
  const porNumero = candidatas.find(
    (d) => !semNumero(row.numeroNotaCredito) && d.numero === row.numeroNotaCredito
  );
  if (porNumero) return porNumero;
  const porReferencia =
    nota?.codigo != null
      ? candidatas.find((d) => d.referencia_externa === `NC-${nota.codigo}`)
      : undefined;
  if (porReferencia) return porReferencia;
  // Dados antigos, sem número nem referência: só é seguro quando não há dúvida de qual é.
  const notasDaCobranca = [...notas.values()].filter((n) => n.cobranca_id === row.cobrancaId);
  return candidatas.length === 1 && notasDaCobranca.length <= 1 ? candidatas[0] : null;
}

function reciboDaLinha(
  row: FaturacaoRow,
  indice: IndiceDocumentos,
  numerosDeRecibos: ReadonlySet<string>
): DocumentoFiscal | null {
  const cobrancaId = row.referencia ?? row.cobrancaId;
  const recibos = (cobrancaId ? (indice.get(cobrancaId) ?? []) : []).filter((d) => d.tipo === 'RC');
  // Um acordo de pagamento gera vários recibos para a mesma cobrança: o número é que decide.
  const porNumero = recibos.find((d) => !semNumero(row.numeroDoc) && d.numero === row.numeroDoc);
  if (porNumero) return porNumero;
  // Sem número a condizer só serve o único que houver, e nunca o de outro recibo nem um anulado
  // num recibo que ainda vale (acontece quando a emissão do segundo falhou).
  const unico = recibos.length === 1 ? recibos[0] : null;
  if (!unico || (unico.numero && numerosDeRecibos.has(unico.numero))) return null;
  const valeAinda = row.docTipo === 'recibo' && !row.anulado;
  return valeAinda && unico.status === 'anulada' ? null : unico;
}

/** O documento a ver e descarregar numa linha, ou null quando a operação não gerou nenhum. */
export function documentoDaLinha(
  row: FaturacaoRow,
  indice: IndiceDocumentos,
  notas: ReadonlyMap<string, NotaCreditoResumo>,
  numerosDeRecibos: ReadonlySet<string> = new Set()
): DocumentoFiscal | null {
  switch (row.docTipo) {
    case 'fatura':
    case 'fatura_recibo':
      return faturaDaCobranca(indice, row.cobrancaId, row.numeroDoc);
    case 'nota_credito':
      return notaDaLinha(row, indice, notas);
    case 'anulamento_nota_credito':
      return notaDebitoDaNota(notaDaLinha(row, indice, notas));
    case 'anulamento_fatura': {
      if (row.notaCreditoId) return notaDaLinha(row, indice, notas);
      const fatura = faturaDaCobranca(indice, row.cobrancaId, row.numeroAnulado);
      return fatura?.status === 'anulada' ? fatura : null;
    }
    case 'recibo':
      return reciboDaLinha(row, indice, numerosDeRecibos);
    case 'anulamento_recibo': {
      const recibo = reciboDaLinha(row, indice, numerosDeRecibos);
      return recibo?.status === 'anulada' ? recibo : null;
    }
    default:
      return null;
  }
}

/** Cobrança a que a linha pertence; os recibos guardam-na em `referencia`. */
export const cobrancaDaLinha = (r: FaturacaoRow) => r.cobrancaId ?? r.referencia;

interface ContextoRelacao {
  indice: IndiceDocumentos;
  irmas: LinhaFaturacao[];
}

const paraLinha = (rotulo: string, l: LinhaFaturacao, numero = l.numeroDoc): Relacao => ({
  rotulo,
  texto: semNumero(numero) ? formatDate(l.dataMovimento) : numero,
  linhaId: l.id,
  documento: l.documento,
});

function relacaoComFatura(rotulo: string, r: LinhaFaturacao, c: ContextoRelacao): Relacao | null {
  const linha = c.irmas.find((l) => l.docTipo === 'fatura' || l.docTipo === 'fatura_recibo');
  if (linha) return paraLinha(rotulo, linha);
  const documento = faturaDaCobranca(c.indice, cobrancaDaLinha(r), r.numeroAnulado);
  const texto = documento?.numero ?? r.numeroAnulado;
  return texto ? { rotulo, texto, linhaId: null, documento } : null;
}

function relacaoDaFatura(r: LinhaFaturacao, c: ContextoRelacao): Relacao | null {
  if (r.anulado) {
    const anulamento = c.irmas.find((l) => l.docTipo === 'anulamento_fatura' && !l.anulado);
    if (anulamento?.numeroNotaCredito) return paraLinha('Anulada por', anulamento);
    if (anulamento) return { ...paraLinha('Anulada em', anulamento, '—') };
    const nota = (c.indice.get(r.cobrancaId ?? '') ?? []).find(
      (d) => d.tipo === 'NC' && d.status === 'emitida' && !!d.numero
    );
    if (nota?.numero)
      return { rotulo: 'Anulada por', texto: nota.numero, linhaId: null, documento: nota };
    const em = r.documento?.anulacao?.em;
    return em
      ? { rotulo: 'Anulada em', texto: formatDate(em), linhaId: null, documento: null }
      : null;
  }
  const correcao = c.irmas.find((l) => l.docTipo === 'nota_credito' && !l.anulado);
  if (correcao) return paraLinha('Corrigida por', correcao);
  const pagamento = c.irmas.find((l) => l.docTipo === 'recibo' && !l.anulado);
  return pagamento ? paraLinha('Paga por', pagamento) : null;
}

function relacaoDaLinha(r: LinhaFaturacao, c: ContextoRelacao): Relacao | null {
  switch (r.docTipo) {
    case 'fatura':
    case 'fatura_recibo':
      return relacaoDaFatura(r, c);
    case 'recibo':
      return relacaoComFatura('Paga fatura', r, c);
    case 'anulamento_fatura':
      return relacaoComFatura('Anula fatura', r, c);
    case 'nota_credito': {
      const anulamento = r.anulado
        ? c.irmas.find(
            (l) => l.docTipo === 'anulamento_nota_credito' && l.notaCreditoId === r.notaCreditoId
          )
        : undefined;
      if (anulamento)
        return anulamento.documento
          ? paraLinha('Anulada por', anulamento)
          : paraLinha('Anulada em', anulamento, '—');
      return relacaoComFatura('Corrige fatura', r, c);
    }
    case 'anulamento_nota_credito': {
      const nota = c.irmas.find(
        (l) =>
          l.notaCreditoId === r.notaCreditoId &&
          (l.docTipo === 'nota_credito' || l.docTipo === 'anulamento_fatura')
      );
      if (nota) return paraLinha('Anula nota de crédito', nota);
      if (!r.numeroAnulado) return null;
      const documento =
        (c.indice.get(r.cobrancaId ?? '') ?? []).find(
          (d) => d.tipo === 'NC' && d.numero === r.numeroAnulado
        ) ?? null;
      return {
        rotulo: 'Anula nota de crédito',
        texto: r.numeroAnulado,
        linhaId: null,
        documento,
      };
    }
    case 'anulamento_recibo': {
      const recibo = c.irmas.find((l) => l.docTipo === 'recibo' && l.reciboId === r.reciboId);
      if (recibo) return paraLinha('Anula recibo', recibo);
      return r.numeroAnulado
        ? { rotulo: 'Anula recibo', texto: r.numeroAnulado, linhaId: null, documento: null }
        : null;
    }
    default:
      return null;
  }
}

/** Junta a cada linha o seu documento fiscal, o número real dele e o documento relacionado. */
export function ligarDocumentos(
  rows: FaturacaoRow[],
  indice: IndiceDocumentos,
  notas: NotaCreditoResumo[]
): LinhaFaturacao[] {
  const notaPorId = new Map(notas.map((n) => [n.id, n]));
  const numerosDeRecibos = new Set(
    rows.filter((r) => r.docTipo === 'recibo' && !semNumero(r.numeroDoc)).map((r) => r.numeroDoc)
  );
  const linhas = rows.map((r): LinhaFaturacao => {
    const documento = documentoDaLinha(r, indice, notaPorId, numerosDeRecibos);
    return {
      ...r,
      documento,
      relacao: null,
      numeroDoc: documento?.numero || r.numeroDoc,
      motivo: r.motivo ?? documento?.anulacao?.motivo ?? null,
    };
  });
  const porCobranca = new Map<string, LinhaFaturacao[]>();
  for (const l of linhas) {
    const id = cobrancaDaLinha(l);
    if (!id) continue;
    const lista = porCobranca.get(id);
    if (lista) lista.push(l);
    else porCobranca.set(id, [l]);
  }
  return linhas.map((l) => ({
    ...l,
    relacao: relacaoDaLinha(l, { indice, irmas: porCobranca.get(cobrancaDaLinha(l) ?? '') ?? [] }),
  }));
}

const DOC_TIPO_DO_DOCUMENTO: Record<DocumentoFiscal['tipo'], DocTipo> = {
  FT: 'fatura',
  FR: 'fatura_recibo',
  NC: 'nota_credito',
  RC: 'recibo',
  ND: 'anulamento_nota_credito',
};

/** Um documento sem linha na lista (de outro período, por exemplo), pronto a mostrar. */
export function documentoSolto(d: DocumentoFiscal): DocumentoRelacionado {
  return {
    chave: `${d.id}-${d.tipo}`,
    docTipo: DOC_TIPO_DO_DOCUMENTO[d.tipo],
    numero: d.numero ?? '—',
    data: d.data_emissao ?? d.created_at,
    valor: d.total,
    anulado: d.status === 'anulada',
    linhaId: null,
    documento: d,
  };
}

/** Tudo o que pertence à mesma fatura, por ordem de data, esteja ou não no período mostrado. */
export function documentosRelacionados(
  row: LinhaFaturacao,
  linhas: LinhaFaturacao[],
  indice: IndiceDocumentos
): DocumentoRelacionado[] {
  const cobrancaId = cobrancaDaLinha(row);
  if (!cobrancaId) return [];
  const daLista = linhas
    .filter((l) => cobrancaDaLinha(l) === cobrancaId)
    .map((l) => ({
      chave: l.id,
      docTipo: l.docTipo,
      numero: l.numeroDoc,
      data: l.createdAt,
      valor: l.credito ?? l.debito ?? l.valor,
      anulado: l.anulado,
      linhaId: l.id,
      documento: l.documento,
    }));
  // Pelo documento e não pelo número: um anulamento sem documento mostra o número da fatura.
  const chaveDe = (d: DocumentoFiscal) => `${d.id}-${d.tipo}`;
  const jaListados = new Set(daLista.flatMap((l) => (l.documento ? [chaveDe(l.documento)] : [])));
  const foraDaLista = (indice.get(cobrancaId) ?? [])
    .flatMap((d) => [d, notaDebitoDaNota(d)])
    .filter((d): d is DocumentoFiscal => !!d?.numero && !jaListados.has(chaveDe(d)))
    .map(documentoSolto);
  return [...daLista, ...foraDaLista].sort((a, b) => (a.data ?? '').localeCompare(b.data ?? ''));
}
