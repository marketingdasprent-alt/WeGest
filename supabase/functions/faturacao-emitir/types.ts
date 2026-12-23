// ============================================================
// Tipos partilhados da edge function de faturação (provider-agnostic)
// ============================================================
// O handler `index.ts` é genérico: resolve a config da org e despacha
// para o adapter do provider configurado. Cada adapter (ex.: KeyInvoice)
// implementa `FaturacaoProvider` e aplica os seus próprios defaults.

export interface Item {
  descricao: string;
  quantidade: number;
  preco_unitario: number;
  taxa_iva: number; // 0, 6, 13, 23
  ref?: string;
  id_produto?: string;
  id_tax?: string;
  desconto?: number; // %
}

export interface Cliente {
  nome: string;
  nif?: string;
  email?: string;
  morada?: string;
  codigo_postal?: string;
  localidade?: string;
  country_code?: string; // ISO-3166 alpha-2 (default PT)
}

/** Identificadores do documento ORIGINAL (FT/FR) que um Recibo liquida —
 *  resolvidos pelo index.ts a partir de `invoices`, nunca pelo chamador.
 *  insertReceipt (KeyInvoice) não usa "tipo de documento" próprio: referencia
 *  o documento original por estes 3 campos + o valor a liquidar. */
export interface DocumentoOriginal {
  doctype: string;
  serie: string;
  docnum: string;
}

export interface EmitInput {
  tipo: 'FT' | 'FR' | 'NC' | 'RC';
  cliente: Cliente;
  itens: Item[];
  observacoes?: string;
  referencia_externa?: string;
  documento_referencia?: string; // obrigatório p/ NC e RC
  /** Id da cobrança que origina o documento. O serviço do Primavera usa-o como chave contra faturas duplicadas. */
  cobrancaId?: string;
  /** Só para RC — ver DocumentoOriginal. */
  documentoOriginal?: DocumentoOriginal;
}

export interface PdfInput {
  doctype: string;
  docnum: string;
  serie?: string;
  signed?: boolean;
}

/** Identifica um Recibo já emitido, para o anular no provider (setReceiptVoid
 *  no KeyInvoice) — DocSeries é opcional (o provider usa a série da própria
 *  chave API quando omissa). */
export interface VoidReceiptInput {
  docnum: string;
  docseries?: string;
}

/** Identifica uma Nota de Crédito já emitida, para a anular no provider. O motivo
 *  fica registado lá. */
export interface VoidDocumentInput {
  doctype: string;
  docnum: string;
  docseries?: string;
  motivo: string;
}

/** Identifica uma fatura (FT/FR) já emitida, para a anular no provider. O motivo
 *  fica registado lá. */
export interface VoidInvoiceInput {
  doctype: string;
  docnum: string;
  docseries?: string;
  motivo: string;
}

/** Documento que o provider emitiu para anular a NC (na KeyInvoice, uma Nota de Débito). */
export interface DocumentoDeAnulacao {
  doctype: string;
  serie: string;
  docnum: string;
  /** Número completo, ex.: "8 53/1". */
  numero: string;
  /** Total com IVA que o provider guardou na Nota de Débito. */
  total: number | null;
  /** Total com IVA da NC anulada, para confirmar que batem. */
  totalOriginal: number | null;
  /** A Nota de Débito já existia (anulação repetida): não se emitiu outra. */
  jaExistia: boolean;
}

/**
 * Config do provider já resolvida (vinda da org em `plataformas_configuracao`
 * ou de um teste de ligação). O adapter aplica os seus próprios defaults e
 * fallbacks (ex.: secrets do deployment) por cima disto.
 */
export interface ProviderConfig {
  /** Chave da API (plataformas_configuracao.client_secret). */
  apiKey?: string | null;
  /** Settings específicos do provider (plataformas_configuracao.config jsonb). */
  settings?: Record<string, unknown> | null;
  /** Organização resolvida pelo index.ts. Providers síncronos (KeyInvoice)
   *  não precisam disto — falam directo com o serviço externo. Providers
   *  baseados em fila (Primavera/AS Connect) precisam para saber em que
   *  fila pôr o pedido. NULL no teste de credenciais ainda não guardadas
   *  (acção 'health' com apiKey no body, antes de existir uma org por trás). */
  orgId?: string | null;
  /** Linha de plataformas_configuracao resolvida (a integração concreta).
   *  O Primavera precisa dela: a fila é por integração, não por organização,
   *  para o agente de uma empresa nunca emitir os pedidos da outra. */
  integracaoId?: string | null;
}

/** Identificadores genéricos devolvidos pela emissão. */
export interface EmitDocResult {
  doctype: string;
  docnum: string;
  serie: string;
  numero: string; // nº legal apresentável (FullDocNumber)
  raw: unknown; // resposta crua do provider (auditoria)
  /** Total com IVA do documento tal como o provider o emitiu; null se não se conseguiu ler. */
  total?: number | null;
}

/** O que o provider guardou de um documento já emitido (totais com IVA, sem IVA e IVA). */
export interface DocumentoNoProvider {
  grossTotal: number;
  netTotal: number | null;
  taxTotal: number | null;
  vatin: string | null;
  voided: boolean;
  /** Data do documento (AAAA-MM-DD), quando o provider a devolve. */
  data?: string | null;
}

/** Contrato que cada provider de faturação implementa. */
export interface FaturacaoProvider {
  /** Confirma que as credenciais autenticam. Lança em caso de falha. */
  health(cfg: ProviderConfig): Promise<void>;
  /** Emite um documento fiscal. Lança em caso de falha. */
  emit(input: EmitInput, cfg: ProviderConfig): Promise<EmitDocResult>;
  /** Devolve o PDF (base64) de um documento já emitido. */
  pdf(input: PdfInput, cfg: ProviderConfig): Promise<string>;
  /** Anula um Recibo já emitido (reverte a liquidação real no provider). Lança em caso de falha. */
  voidReceipt(input: VoidReceiptInput, cfg: ProviderConfig): Promise<void>;
  /** Anula uma Nota de Crédito já emitida e devolve o documento que o provider
   *  emitiu para isso. Opcional: sem ele a NC tem de ser anulada à mão no provider.
   *  Lança Error se o provider recusar (nada foi criado) e EmissaoAmbiguaError se
   *  não der para confirmar se o documento de anulação foi criado. */
  voidDocument?(input: VoidDocumentInput, cfg: ProviderConfig): Promise<DocumentoDeAnulacao>;
  /** Anula uma fatura (FT/FR) já emitida. Opcional: sem ele a fatura tem de ser anulada
   *  à mão no provider. jaAnulada = já estava anulada antes deste pedido. notaCredito =
   *  o provider emitiu essa nota de crédito em vez de anular (a fatura continua emitida).
   *  Lança FaturaSoPorNotaCreditoError se a fatura já só se corrige por nota de crédito
   *  (nada foi pedido), Error se o provider recusar (nada mudou) e EmissaoAmbiguaError
   *  se não der para confirmar. */
  voidInvoice?(
    input: VoidInvoiceInput,
    cfg: ProviderConfig
  ): Promise<{ jaAnulada: boolean; notaCredito?: string }>;
  /** Confirma se o provider tem o doctype do tipo indicado configurado (config da org OU fallback do deployment). Usado no pré-voo, antes de se aceitar criar um acordo de parcelamento. */
  hasDoctype(tipo: EmitInput['tipo'], cfg: ProviderConfig): boolean;
  /** Lê um documento já emitido no provider. Opcional: sem ele não há teto de NC pelo total do provider. Lança se não conseguir ler. */
  consultar?(ref: DocumentoOriginal, cfg: ProviderConfig): Promise<DocumentoNoProvider>;
}

/**
 * Erro que um adapter lança quando NÃO é possível confirmar se um documento
 * chegou a ser criado no provider antes da falha (timeout, ligação perdida,
 * resposta ilegível). Distinto de um Error normal, que significa que o
 * provider respondeu e recusou, ou que a falha ocorreu antes de qualquer
 * tentativa de criação — nesses dois casos sabe-se que nada foi criado.
 * Um chamador NUNCA deve reemitir automaticamente depois deste erro; precisa
 * de reconciliar (confirmar manualmente no provider) primeiro.
 */
export class EmissaoAmbiguaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EmissaoAmbiguaError';
  }
}
