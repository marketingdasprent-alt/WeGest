// ============================================================
// Faturação — tipos, constantes e mapeamento partilhados
// (usado pela aba Faturação do Administrativo)
// ============================================================

/** Métodos de pagamento (espelha o CHECK da tabela recibos). */
export const METODO_LABEL: Record<string, string> = {
  numerario: 'Numerário',
  transferencia: 'Transferência Bancária',
  mbway: 'MB Way',
  multibanco: 'Multibanco',
  cheque: 'Cheque',
  outro: 'Outro',
};

export const METODO_OPTIONS = Object.entries(METODO_LABEL).map(([value, label]) => ({
  value,
  label,
}));

export function metodoLabel(m: string | null | undefined): string {
  if (!m) return '—';
  return METODO_LABEL[m] ?? m;
}

/** Origem do movimento de conta-corrente. */
export const ORIGEM_LABEL: Record<string, string> = {
  cobranca: 'Cobrança',
  recibo: 'Recibo',
  nota_credito: 'Nota de Crédito',
  dano: 'Dano',
  ajuste: 'Ajuste',
};

export const ORIGEM_CLASS: Record<string, string> = {
  cobranca: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  recibo: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  nota_credito: 'bg-fuchsia-500/10 text-fuchsia-600 dark:text-fuchsia-400',
  dano: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  ajuste: 'bg-muted text-muted-foreground',
};

/** Tipo de documento mostrado ao utilizador. Fatura-Recibo é 1 documento mesmo gerando 2 movimentos — ver `mergeMovimentosToRows`. */
export type DocTipo =
  | 'fatura'
  | 'fatura_recibo'
  | 'recibo'
  | 'nota_credito'
  | 'dano'
  | 'ajuste'
  | 'anulamento_fatura'
  | 'anulamento_nota_credito'
  | 'anulamento_recibo';

export const DOC_TIPO_LABEL: Record<DocTipo, string> = {
  fatura: 'Fatura',
  fatura_recibo: 'Fatura-Recibo',
  recibo: 'Recibo',
  nota_credito: 'Nota de crédito',
  dano: 'Dano',
  ajuste: 'Ajuste',
  anulamento_fatura: 'Anulamento de fatura',
  anulamento_nota_credito: 'Anulamento de nota de crédito',
  anulamento_recibo: 'Anulamento de recibo',
};

export const DOC_TIPO_CLASS: Record<DocTipo, string> = {
  fatura: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  fatura_recibo: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  recibo: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  nota_credito: 'bg-fuchsia-500/10 text-fuchsia-600 dark:text-fuchsia-400',
  dano: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  ajuste: 'bg-muted text-muted-foreground',
  anulamento_fatura: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
  anulamento_nota_credito: 'bg-orange-500/10 text-orange-700 dark:text-orange-400',
  anulamento_recibo: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
};

/** Uma cobrança gerada como "Factura-Recibo" (pelo descritivo). */
function isFaturaReciboDesc(desc: string | null | undefined): boolean {
  if (!desc) return false;
  const d = desc.toLowerCase();
  return d.startsWith('factura-recibo') || d.startsWith('fatura-recibo');
}

/**
 * Movimento lançado pela base de dados quando uma nota de crédito é anulada
 * ("Estorno de nota de crédito anulada"). O sinal não chega para o reconhecer: uma NC de
 * uma fatura já anulada também lança um débito, mas na emissão.
 */
export function isEstornoDeNotaCredito(desc: string | null | undefined): boolean {
  return (desc ?? '').trim().toLowerCase().startsWith('estorno');
}

/** Tipo de documento de um único movimento (sem emparelhar). */
function singleDocTipo(m: MovimentoRaw): DocTipo {
  if (m.origem === 'nota_credito')
    return isEstornoDeNotaCredito(m.descricao) ? 'anulamento_nota_credito' : 'nota_credito';
  if (m.origem === 'cobranca') {
    if (m.tipo === 'credito') return 'anulamento_fatura';
    return isFaturaReciboDesc(m.descricao) ? 'fatura_recibo' : 'fatura';
  }
  if (m.origem === 'recibo') {
    return m.tipo === 'debito' ? 'anulamento_recibo' : 'recibo';
  }
  if (m.origem === 'dano') return 'dano';
  return 'ajuste';
}

/** Fallback "NC-{codigo}" quando a NC não chegou a ser emitida no provider. Ver `numeroDoc` em `mapMovimentoToRow`. */
function ncNumeroFromDesc(m: MovimentoRaw): string {
  if (m.origem !== 'nota_credito') return '';
  const match = (m.descricao ?? '').match(/Nº\s*(\d+)/);
  return match ? `NC-${match[1]}` : '';
}

// ── Formas embebidas (Supabase) ──────────────────────────────
interface EmbedEntidade {
  id: string;
  nome: string;
  codigo: number | null;
}
interface EmbedCobranca {
  id: string;
  documento_externo_ref: string | null;
  estado: string | null;
  valor_total: number | null;
}
interface EmbedRecibo {
  id: string;
  codigo: number | null;
  metodo: string | null;
  documento_externo_ref: string | null;
  referencia: string | null;
  data_recibo: string | null;
  estado?: string | null;
  observacoes?: string | null;
}
interface EmbedContrato {
  id: string;
  codigo: number | null;
  regime: string | null;
  estacao_entrega_id: string | null;
}
interface EmbedNotaCredito {
  id: string;
  codigo: number | null;
  documento_externo_ref: string | null;
  estado?: string | null;
}

/** Linha crua de conta_movimentos com embeds. */
export interface MovimentoRaw {
  id: string;
  data_movimento: string | null;
  created_at: string;
  tipo: string; // 'debito' | 'credito'
  valor: number;
  origem: string;
  descricao: string | null;
  primavera_ref: string | null;
  sincronizado_primavera: boolean | null;
  contrato_id: string | null;
  cobranca_id: string | null;
  recibo_id: string | null;
  nota_credito_id: string | null;
  entidade_id: string;
  created_by: string | null;
  entidade: EmbedEntidade | null;
  cobranca: EmbedCobranca | null;
  recibo: EmbedRecibo | null;
  contrato: EmbedContrato | null;
  notaCredito: EmbedNotaCredito | null;
}

/** Linha pronta a apresentar. */
export interface FaturacaoRow {
  id: string;
  /** cobrança de origem — liga ao documento fiscal em `invoices`. */
  cobrancaId: string | null;
  /** contrato de origem — p/ navegar para o detalhe do contrato. */
  contratoId: string | null;
  /** recibo de origem (quando o movimento é um recibo) — p/ anular. */
  reciboId: string | null;
  /** nota de crédito de origem (quando o movimento é uma NC) — p/ anular. */
  notaCreditoId: string | null;
  /** data contabilística (ISO date) */
  dataMovimento: string | null;
  /** timestamp do registo (com hora) */
  createdAt: string;
  /** nº do documento (referência do programa externo / recibo) */
  numeroDoc: string;
  /** ex: "#0123" ou "—" */
  contratoLabel: string;
  estacaoEntregaId: string | null;
  clienteNome: string;
  /** valor a crédito (recebido) — null quando é um débito */
  credito: number | null;
  /** valor a débito (faturado) — null quando é um crédito */
  debito: number | null;
  descritivo: string;
  metodoRaw: string | null;
  metodoLabel: string;
  estacaoNome: string;
  utilizador: string;
  origem: string;
  /** tipo de documento apresentado (Fatura / Fatura-Recibo / Recibo / …) */
  docTipo: DocTipo;
  tipo: string;
  valor: number;
  referencia: string | null;
  sincronizado: boolean;
  primaveraRef: string | null;
  entidadeId: string | null;
  /** o documento desta linha foi anulado (fica riscado; continua no histórico). */
  anulado: boolean;
  /** nº do documento que esta linha anula (só nos anulamentos). */
  numeroAnulado: string | null;
  /** nº da nota de crédito desta linha, também quando a linha é um anulamento. */
  numeroNotaCredito: string | null;
  /** motivo registado na nota de crédito ou na anulação. */
  motivo: string | null;
}

/** O documento da própria linha está anulado? */
function documentoAnulado(m: MovimentoRaw, docTipo: DocTipo): boolean {
  if (docTipo === 'fatura' || docTipo === 'fatura_recibo') return m.cobranca?.estado === 'anulada';
  if (docTipo === 'nota_credito') return m.notaCredito?.estado === 'anulado';
  if (docTipo === 'recibo') return m.recibo?.estado === 'anulado';
  return false;
}

export function mapMovimentoToRow(
  m: MovimentoRaw,
  estacoesMap: Record<string, string>,
  profilesMap: Record<string, string>
): FaturacaoRow {
  const isCredito = m.tipo === 'credito';
  const docTipo = singleDocTipo(m);
  const valor = Number(m.valor) || 0;
  const numeroDoc =
    // NC tem numeração própria — não herda a ref. da fatura original (mesmo cobranca_id).
    (m.origem === 'nota_credito'
      ? m.notaCredito?.documento_externo_ref || ncNumeroFromDesc(m)
      : '') ||
    m.cobranca?.documento_externo_ref ||
    m.recibo?.documento_externo_ref ||
    m.primavera_ref ||
    (m.recibo?.codigo != null ? `R-${m.recibo.codigo}` : '') ||
    '—';
  const contratoLabel =
    m.contrato?.codigo != null ? `#${String(m.contrato.codigo).padStart(4, '0')}` : '—';
  const estacaoEntregaId = m.contrato?.estacao_entrega_id ?? null;
  const estacaoNome = estacaoEntregaId ? estacoesMap[estacaoEntregaId] || '—' : '—';
  const utilizador = m.created_by ? profilesMap[m.created_by] || '—' : '—';
  return {
    id: m.id,
    cobrancaId: m.cobranca_id,
    contratoId: m.contrato_id,
    reciboId: m.recibo_id,
    notaCreditoId: m.nota_credito_id,
    dataMovimento: m.data_movimento,
    createdAt: m.created_at,
    numeroDoc,
    contratoLabel,
    estacaoEntregaId,
    clienteNome: m.entidade?.nome || '—',
    credito: isCredito ? valor : null,
    debito: isCredito ? null : valor,
    descritivo: m.descricao || '—',
    metodoRaw: m.recibo?.metodo ?? null,
    metodoLabel: metodoLabel(m.recibo?.metodo),
    estacaoNome,
    utilizador,
    origem: m.origem,
    docTipo,
    tipo: m.tipo,
    valor,
    referencia: m.recibo?.referencia ?? null,
    sincronizado: !!m.sincronizado_primavera,
    primaveraRef: m.primavera_ref ?? m.cobranca?.documento_externo_ref ?? null,
    entidadeId: m.entidade_id ?? null,
    anulado: documentoAnulado(m, docTipo),
    numeroAnulado: docTipo.startsWith('anulamento_') && numeroDoc !== '—' ? numeroDoc : null,
    numeroNotaCredito: m.origem === 'nota_credito' && numeroDoc !== '—' ? numeroDoc : null,
    motivo: docTipo === 'anulamento_recibo' ? m.recibo?.observacoes || null : null,
  };
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Consolida os movimentos em documentos apresentáveis: uma Fatura-Recibo gera 2 movimentos
 * (débito da cobrança + crédito do recibo) mas é 1 documento só, por isso emparelham-se aqui.
 * Tem de correr sobre a janela COMPLETA (antes de paginar), senão o par fica partido entre páginas.
 */
export function mergeMovimentosToRows(
  raw: MovimentoRaw[],
  estacoesMap: Record<string, string>,
  profilesMap: Record<string, string>
): FaturacaoRow[] {
  // recibos a crédito (candidatos a liquidação de uma Fatura-Recibo)
  const reciboCreditos = raw
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.origem === 'recibo' && m.tipo === 'credito');

  // Pré-indexado para emparelhar em O(1)/O(k) em vez de O(n²); preserva ordem p/ "primeiro não-usado" (ver faturacao.merge.test.ts).
  type ReciboEntry = { m: MovimentoRaw; i: number };
  const byRef = new Map<string, ReciboEntry[]>();
  const byContratoValor = new Map<string, ReciboEntry[]>();
  for (const entry of reciboCreditos) {
    const ref = entry.m.recibo?.referencia;
    if (ref) {
      const arr = byRef.get(ref);
      if (arr) arr.push(entry);
      else byRef.set(ref, [entry]);
    }
    const key = `${entry.m.contrato_id}|${round2(entry.m.valor)}`;
    const arr = byContratoValor.get(key);
    if (arr) arr.push(entry);
    else byContratoValor.set(key, [entry]);
  }

  const usados = new Set<number>();

  const rows: FaturacaoRow[] = [];

  raw.forEach((m) => {
    // recibos a crédito são tratados no fim (ou absorvidos por uma Fatura-Recibo)
    if (m.origem === 'recibo' && m.tipo === 'credito') return;

    const base = mapMovimentoToRow(m, estacoesMap, profilesMap);

    // Cobrança "Factura-Recibo" → tentar absorver o recibo correspondente
    if (m.origem === 'cobranca' && m.tipo === 'debito' && isFaturaReciboDesc(m.descricao)) {
      const valor = round2(m.valor);
      // 1) match primário por referência (cobranca_id === recibo.referencia)
      let par = m.cobranca_id
        ? byRef.get(m.cobranca_id)?.find(({ i }) => !usados.has(i))
        : undefined;
      // 2) fallback por contrato + valor
      if (!par) {
        par = byContratoValor.get(`${m.contrato_id}|${valor}`)?.find(({ i }) => !usados.has(i));
      }
      if (par) {
        usados.add(par.i);
        const recRow = mapMovimentoToRow(par.m, estacoesMap, profilesMap);
        rows.push({
          ...base,
          docTipo: 'fatura_recibo',
          // liquidação imediata → mostra-se como crédito, não como dívida em aberto
          credito: recRow.credito,
          debito: null,
          metodoRaw: recRow.metodoRaw,
          metodoLabel: recRow.metodoLabel,
          numeroDoc: base.numeroDoc !== '—' ? base.numeroDoc : recRow.numeroDoc,
          referencia: recRow.referencia,
        });
        return;
      }
    }

    rows.push(base);
  });

  // recibos a crédito que não pertencem a nenhuma Fatura-Recibo → recibos avulsos
  reciboCreditos.forEach(({ m, i }) => {
    if (usados.has(i)) return;
    rows.push(mapMovimentoToRow(m, estacoesMap, profilesMap));
  });

  // ordenar por data contabilística desc, depois registo desc
  rows.sort((a, b) => {
    const da = a.dataMovimento ?? '';
    const db = b.dataMovimento ?? '';
    if (da !== db) return da < db ? 1 : -1;
    return a.createdAt < b.createdAt ? 1 : -1;
  });

  return rows;
}

/** `select` completo de conta_movimentos com embeds; hints de FK explícitos porque contrato_id partilha a FK com a view de totais. */
export function movimentoSelect(
  opts: { contratoInner?: boolean; reciboInner?: boolean } = {}
): string {
  const { contratoInner = false, reciboInner = false } = opts;
  return `id, data_movimento, created_at, tipo, valor, origem, descricao, primavera_ref, sincronizado_primavera, contrato_id, cobranca_id, recibo_id, nota_credito_id, entidade_id, created_by,
    entidade:clientes!conta_movimentos_entidade_id_fkey(id, nome, codigo),
    cobranca:contrato_cobrancas!conta_movimentos_cobranca_id_fkey(id, documento_externo_ref, estado, valor_total),
    recibo:recibos!conta_movimentos_recibo_id_fkey${reciboInner ? '!inner' : ''}(id, codigo, metodo, documento_externo_ref, referencia, data_recibo, estado, observacoes),
    contrato:contratos_renting!conta_movimentos_contrato_id_fkey${contratoInner ? '!inner' : ''}(id, codigo, regime, estacao_entrega_id),
    notaCredito:notas_credito!conta_movimentos_nota_credito_id_fkey(id, codigo, documento_externo_ref, estado)`;
}

// ── Filtros da lista ─────────────────────────────────────────
/** Filtros aplicados sobre as linhas já carregadas (a estação e o período vão na consulta). */
export interface FiltrosFaturacao {
  /** texto livre: nº do documento, contrato, cliente, descritivo ou valor */
  pesquisa?: string;
  /** DocTipo, ou vazio para todos */
  docTipo?: string;
  /** tipos do separador escolhido, ou vazio para todos */
  tipos?: readonly DocTipo[];
  /** nome do utilizador, ou vazio para todos */
  utilizador?: string;
  /** método de pagamento (recibos), ou vazio para todos */
  metodo?: string;
}

/** Minúsculas, sem acentos e sem espaços: "7 68/48" e "768/48" passam a ser iguais. */
function normalizarPesquisa(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, '');
}

function textoDaLinha(r: FaturacaoRow): string {
  const contratoSemZeros = r.contratoLabel.replace(/^#0*/, '#');
  const valor = r.valor.toFixed(2);
  return normalizarPesquisa(
    [
      r.numeroDoc,
      r.contratoLabel,
      contratoSemZeros,
      r.clienteNome,
      r.descritivo,
      r.numeroAnulado ?? '',
      r.numeroNotaCredito ?? '',
      DOC_TIPO_LABEL[r.docTipo],
      valor,
      valor.replace('.', ','),
    ].join('|')
  );
}

export function filtrarFaturacao<T extends FaturacaoRow>(rows: T[], f: FiltrosFaturacao): T[] {
  const termos = (f.pesquisa ?? '').split(/\s+/).map(normalizarPesquisa).filter(Boolean);
  // "7 68/48" escrito com espaço também tem de bater no documento inteiro.
  const pesquisaJunta = normalizarPesquisa(f.pesquisa ?? '');
  return rows.filter((r) => {
    if (f.tipos?.length && !f.tipos.includes(r.docTipo)) return false;
    if (f.docTipo && r.docTipo !== f.docTipo) return false;
    if (f.utilizador && r.utilizador !== f.utilizador) return false;
    if (f.metodo && r.metodoRaw !== f.metodo) return false;
    if (!termos.length) return true;
    const texto = textoDaLinha(r);
    return texto.includes(pesquisaJunta) || termos.every((t) => texto.includes(t));
  });
}
