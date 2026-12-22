// Adapter de faturação: KeyInvoice (API 5.0 — REST).
// A chave nunca tem fallback global: é sempre cfg.apiKey (por org), para
// nunca arriscar emitir pela conta de outra organização.
// RC (Recibo) não tem doctype próprio — usa insertReceipt, que referencia o
// documento original (FT/FR); insertDocument recusa "Tipo de documento inválido".
import type {
  Cliente,
  DocumentoNoProvider,
  EmitDocResult,
  EmitInput,
  FaturacaoProvider,
  PdfInput,
  ProviderConfig,
  VoidDocumentInput,
  VoidReceiptInput,
} from '../types.ts';
import { EmissaoAmbiguaError } from '../types.ts';
import { precoParaProvider } from '../../_shared/faturacao/totais.ts';
import { corpoInsertReceipt } from '../../_shared/faturacao/recibo.ts';
import {
  mensagemArtigoRecusado,
  mensagemSemArtigo,
  recusaDeArtigo,
} from '../../_shared/faturacao/erroArtigo.ts';

const env = (k: string) => Deno.env.get(k);

const DEFAULT_ENDPOINT = 'https://login.keyinvoice.com/API5.php';
const CONSUMIDOR_FINAL = '999999990';

interface KIResponse {
  Status?: number;
  Sid?: string;
  Data?: any;
  ErrorMessage?: string;
  __httpStatus?: number;
}

const ok = (d: KIResponse) => Number(d?.Status) === 1;

/** Funde a config da org com os secrets do deployment e os defaults do adapter. */
function resolve(cfg: ProviderConfig) {
  const s = (cfg.settings ?? {}) as Record<string, any>;
  const dt = (s.doctypes ?? {}) as Record<string, any>;
  return {
    apiKey: String(cfg.apiKey || '').trim(),
    endpoint: String(s.endpoint || env('KEYINVOICE_ENDPOINT') || DEFAULT_ENDPOINT),
    doctypes: {
      FT: String(dt.FT ?? env('KI_DOCTYPE_FT') ?? '4'), // Fatura
      FR: String(dt.FR ?? env('KI_DOCTYPE_FR') ?? '34'), // Fatura-Recibo
      NC: String(dt.NC ?? env('KI_DOCTYPE_NC') ?? '7'), // Nota de Crédito
      // RC não entra aqui — não tem doctype próprio (ver topo do ficheiro).
    } as Record<string, string>,
    // Série por tipo (settings.docseries, ex.: { FT: 'FT26' }). Sem ela o KeyInvoice
    // escolhe a série "por omissão" da conta — numa conta sem esse padrão responde
    // "Série de documento inválida" (Dasp Rent Sul, 29-09-2026).
    docseries: (s.docseries ?? {}) as Record<string, unknown>,
    defaultProduct: String(s.default_product || env('KI_DEFAULT_PRODUCT') || ''),
    defaultIdTax: String(s.default_idtax || env('KI_DEFAULT_IDTAX') || ''),
    precosComIva: s.precos_com_iva === true,
  };
}

async function call(
  endpoint: string,
  method: string,
  params: Record<string, unknown>,
  auth: { apikey?: string; sid?: string }
): Promise<KIResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth.sid) headers.Sid = auth.sid;
  else if (auth.apikey) headers.Apikey = auth.apikey;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ method, ...params }),
  });
  const text = await res.text();
  try {
    const parsed = JSON.parse(text) as KIResponse;
    // Guarda o status HTTP: um gateway/WAF à frente do KeyInvoice pode
    // devolver JSON válido sem ser do próprio KeyInvoice.
    parsed.__httpStatus = res.status;
    return parsed;
  } catch {
    throw new Error(`KeyInvoice devolveu resposta não-JSON (${method}): ${text.slice(0, 200)}`);
  }
}

async function authenticate(apiKey: string, endpoint: string): Promise<string> {
  if (!apiKey) throw new Error('Chave do KeyInvoice não configurada.');
  const d = await call(endpoint, 'authenticate', {}, { apikey: apiKey });
  if (!ok(d) || !d.Sid) {
    throw new Error(`KeyInvoice authenticate falhou: ${d?.ErrorMessage || 'sem Sid'}`);
  }
  return d.Sid;
}

/** O artigo genérico das linhas é por conta: existir na DEMO não chega. Sem ele o
 *  insertDocument recusa — foi o que travou 25 emissões da Dasp Rent Sul em 09/2026. */
async function assertArtigoExiste(endpoint: string, sid: string, idProduct: string) {
  if (!idProduct) return;
  const d = await call(endpoint, 'productExists', { IdProduct: idProduct }, { sid });
  if (!ok(d)) {
    throw new Error(
      `O artigo "${idProduct}" não existe nesta conta KeyInvoice ` +
        `(${d?.ErrorMessage || 'productExists recusado'}). ` +
        'Crie-o no painel do KeyInvoice, em Artigos, antes de emitir.'
    );
  }
}

/** O que o getDocument diz de um documento: os totais que a KeyInvoice realmente guardou. */
async function lerDocumento(
  endpoint: string,
  sid: string,
  docType: string,
  docSeries: string,
  docNum: string
): Promise<DocumentoNoProvider | null> {
  if (!docType || !docNum) return null;
  try {
    const d = await call(
      endpoint,
      'getDocument',
      { DocType: docType, DocNum: docNum, ...(docSeries ? { DocSeries: docSeries } : {}) },
      { sid }
    );
    const gross = Number(d?.Data?.GrossTotal);
    if (ok(d) && d.Data?.GrossTotal != null && Number.isFinite(gross)) {
      const opcional = (v: unknown) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
      return {
        grossTotal: gross,
        netTotal: opcional(d.Data.NetTotal),
        taxTotal: opcional(d.Data.TaxTotal),
        vatin: d.Data.VATIN != null ? String(d.Data.VATIN) : null,
        voided: d.Data.Voided != null && Number(d.Data.Voided) !== 0,
      };
    }
    console.error('[keyinvoice] getDocument sem GrossTotal:', d?.ErrorMessage ?? 'sem Data', {
      docType,
      docSeries,
      docNum,
    });
  } catch (e) {
    console.error('[keyinvoice] getDocument falhou:', (e as Error).message, { docType, docNum });
  }
  return null;
}

/** GrossTotal do documento acabado de emitir. Cada conta decide se o Price vem com IVA
 *  incluído, e a resposta do insertDocument não traz totais. Best-effort: o documento
 *  já existe, por isso uma falha aqui devolve null e nunca lança. */
async function lerTotalEmitido(
  endpoint: string,
  sid: string,
  docType: string,
  docSeries: string,
  docNum: string
): Promise<number | null> {
  return (await lerDocumento(endpoint, sid, docType, docSeries, docNum))?.grossTotal ?? null;
}

/** getTaxes -> mapa { taxa(%) : IdTax }. Tolerante a nomes de campos. */
async function buildTaxMap(endpoint: string, sid: string): Promise<Record<number, string>> {
  const map: Record<number, string> = {};
  try {
    const d = await call(endpoint, 'getTaxes', {}, { sid });
    const list = Array.isArray(d?.Data) ? d.Data : (d?.Data?.Taxes ?? d?.Data?.Items ?? []);
    for (const t of list as any[]) {
      const rate = Number(t.Tax ?? t.Rate ?? t.Value ?? t.Percentage ?? t.TaxValue ?? t.Iva);
      const id = String(t.Id ?? t.IdTax ?? t.Key ?? t.IdIva ?? '');
      if (!Number.isNaN(rate) && id) map[rate] = id;
    }
  } catch (_) {
    /* usa fallback */
  }
  return map;
}

/** Garante o cliente no KeyInvoice (NIF) e devolve IdClient; null = consumidor final. */
async function resolveIdClient(
  endpoint: string,
  sid: string,
  cliente: Cliente
): Promise<string | null> {
  const nif = (cliente.nif || '').trim();
  if (!nif || nif === CONSUMIDOR_FINAL) return null;

  const ex = await call(endpoint, 'clientExists', { VATIN: nif }, { sid });
  if (ok(ex) && ex.Data?.Id) return String(ex.Data.Id);

  const ins = await call(
    endpoint,
    'insertClient',
    {
      VATIN: nif,
      Name: cliente.nome || 'Cliente',
      Address: cliente.morada || '',
      PostalCode: cliente.codigo_postal || '',
      Locality: cliente.localidade || '',
      CountryCode: cliente.country_code || 'PT',
      Email: cliente.email || '',
    },
    { sid }
  );
  if (ok(ins) && ins.Data?.Id) return String(ins.Data.Id);

  throw new Error(
    `Não foi possível criar/obter o cliente (NIF ${nif}): ${ins?.ErrorMessage || ex?.ErrorMessage || 'erro'}`
  );
}

export const keyInvoiceProvider: FaturacaoProvider = {
  async health(cfg) {
    const r = resolve(cfg);
    const sid = await authenticate(r.apiKey, r.endpoint);
    // "Testar ligação" apanha a conta mal preparada antes da primeira emissão.
    await assertArtigoExiste(r.endpoint, sid, r.defaultProduct);
  },

  hasDoctype(tipo: EmitInput['tipo'], cfg) {
    // RC não usa "tipo de documento" próprio — só precisa de autenticação.
    if (tipo === 'RC') return true;
    const r = resolve(cfg);
    return Boolean(r.doctypes[tipo]);
  },

  async emit(input: EmitInput, cfg): Promise<EmitDocResult> {
    const r = resolve(cfg);
    const cliente = input.cliente ?? ({} as Cliente);
    const sid = await authenticate(r.apiKey, r.endpoint);
    const idClient = await resolveIdClient(r.endpoint, sid, cliente);

    const clienteFields = idClient
      ? { IdClient: idClient }
      : {
          Name: cliente.nome || 'Consumidor Final',
          Address: cliente.morada || '',
          PostalCode: cliente.codigo_postal || '',
          Locality: cliente.localidade || '',
          CountryCode: cliente.country_code || 'PT',
        };

    let method: string;
    let doc: Record<string, unknown>;
    // Artigos enviados nas linhas: se a KeyInvoice recusar um, a mensagem diz qual.
    let artigosDasLinhas: string[] = [];

    if (input.tipo === 'RC') {
      // insertReceipt (não insertDocument): referencia o documento original
      // por DocType+DocSeries+DocNum, resolvidos pelo index.ts a partir de `invoices`.
      if (!input.documentoOriginal) {
        throw new Error('Recibo (RC) exige o documento original (doctype/série/nº) a liquidar.');
      }
      const settleValue = input.itens.reduce(
        (s, it) => s + (Number(it.quantidade) || 0) * (Number(it.preco_unitario) || 0),
        0
      );
      method = 'insertReceipt';
      doc = corpoInsertReceipt(
        r.docseries.RC as string | undefined,
        input.documentoOriginal,
        settleValue,
        clienteFields
      );
    } else {
      const taxMap = await buildTaxMap(r.endpoint, sid);
      const docLines = input.itens.map((it) => {
        const idProduct = it.id_produto || it.ref || r.defaultProduct;
        // Sem código de artigo a KeyInvoice recusa a linha com um erro que não explica nada.
        if (!idProduct) throw new Error(mensagemSemArtigo());
        const idTax = it.id_tax || taxMap[Number(it.taxa_iva)] || r.defaultIdTax;
        // KeyInvoice espera todos os valores como string.
        return {
          IdProduct: String(idProduct),
          ProductName: it.descricao,
          Qty: String(Number(it.quantidade) || 1),
          Price: String(precoParaProvider(it.preco_unitario, it.taxa_iva, r.precosComIva)),
          ...(idTax ? { IdTax: String(idTax) } : {}),
          ...(it.desconto ? { Discount: String(Number(it.desconto)) } : {}),
        };
      });
      artigosDasLinhas = docLines.map((l) => l.IdProduct);
      for (const idProduct of new Set(docLines.map((l) => l.IdProduct).filter(Boolean))) {
        await assertArtigoExiste(r.endpoint, sid, idProduct);
      }
      const comments = [input.observacoes, input.referencia_externa].filter(Boolean).join(' | ');
      method = 'insertDocument';
      const docSeries = r.docseries[input.tipo];
      doc = {
        DocType: r.doctypes[input.tipo],
        ...(docSeries ? { DocSeries: String(docSeries) } : {}),
        DocLines: docLines,
        ...clienteFields,
        ...(comments ? { Comments: comments } : {}),
        ...(input.documento_referencia ? { DocReference: input.documento_referencia } : {}),
      };
    }

    let res: KIResponse;
    try {
      res = await call(r.endpoint, method, doc, { sid });
    } catch (e) {
      // Falha de transporte: não se sabe se o documento chegou a ser criado — nunca reemitir sem reconciliar.
      throw new EmissaoAmbiguaError(`${method}: falha de transporte — ${(e as Error).message}`);
    }
    if (!ok(res)) {
      const status = res.__httpStatus ?? 0;
      if (status < 200 || status >= 300) {
        // HTTP não-2xx pode vir de um gateway/WAF à frente do KeyInvoice, não do próprio.
        throw new EmissaoAmbiguaError(
          `${method}: HTTP ${status} — impossível confirmar se o documento foi criado.`
        );
      }
      // 2xx com Status !== 1: o provider recusou explicitamente — nada foi criado.
      const motivo = res?.ErrorMessage || 'recusado';
      if (recusaDeArtigo(motivo)) {
        throw new Error(mensagemArtigoRecusado(motivo, artigosDasLinhas));
      }
      throw new Error(`${method} falhou: ${motivo}`);
    }
    if (!res.Data) {
      // Status OK sem Data não é recusa; impossível confirmar criação — nunca reemitir sem reconciliar.
      throw new EmissaoAmbiguaError(
        `${method}: provider respondeu Status OK sem Data — impossível confirmar se o documento foi criado.`
      );
    }
    const { DocType, DocSeries, DocNum, FullDocNumber } = res.Data as {
      DocType: string;
      DocSeries: string;
      DocNum: string;
      FullDocNumber: string;
    };

    const doctype = String(DocType ?? (input.tipo === 'RC' ? '' : r.doctypes[input.tipo]));
    const docnum = DocNum != null ? String(DocNum) : '';
    const serie = DocSeries != null ? String(DocSeries) : '';
    return {
      doctype,
      docnum,
      serie,
      numero: FullDocNumber ?? docnum,
      raw: res.Data,
      total:
        input.tipo === 'RC' ? null : await lerTotalEmitido(r.endpoint, sid, doctype, serie, docnum),
    };
  },

  async consultar(ref, cfg): Promise<DocumentoNoProvider> {
    const r = resolve(cfg);
    const sid = await authenticate(r.apiKey, r.endpoint);
    const doc = await lerDocumento(r.endpoint, sid, ref.doctype, ref.serie, ref.docnum);
    if (!doc) throw new Error('A KeyInvoice não devolveu o documento (getDocument sem totais).');
    return doc;
  },

  async voidReceipt(input: VoidReceiptInput, cfg): Promise<void> {
    // setReceiptVoid: anular só localmente não revertia a liquidação real no
    // KeyInvoice, deixando a fatura original com "saldo pendente" errado (30/07/2026).
    const r = resolve(cfg);
    const sid = await authenticate(r.apiKey, r.endpoint);
    const d = await call(
      r.endpoint,
      'setReceiptVoid',
      {
        DocNum: String(input.docnum),
        ...(input.docseries ? { DocSeries: String(input.docseries) } : {}),
      },
      { sid }
    );
    if (!ok(d)) {
      throw new Error(`setReceiptVoid falhou: ${d?.ErrorMessage || 'recusado'}`);
    }
  },

  async voidDocument(input: VoidDocumentInput, cfg): Promise<void> {
    // setDocumentVoid (API 5): anula o documento na KeyInvoice com o motivo.
    // Antes, anular uma NC só mudava o WeGest e o documento ficava ativo lá.
    const r = resolve(cfg);
    const sid = await authenticate(r.apiKey, r.endpoint);
    const d = await call(
      r.endpoint,
      'setDocumentVoid',
      {
        DocType: String(input.doctype),
        DocNum: String(input.docnum),
        ...(input.docseries ? { DocSeries: String(input.docseries) } : {}),
        CreditReason: input.motivo.slice(0, 200),
      },
      { sid }
    );
    if (!ok(d)) {
      throw new Error(`A KeyInvoice recusou anular o documento: ${d?.ErrorMessage || 'recusado'}`);
    }
  },

  async pdf(input: PdfInput, cfg): Promise<string> {
    const r = resolve(cfg);
    const sid = await authenticate(r.apiKey, r.endpoint);
    const d = await call(
      r.endpoint,
      'getDocumentPDF',
      {
        DocType: input.doctype,
        DocNum: input.docnum,
        ...(input.serie ? { DocSeries: input.serie } : {}),
        Format: 'A4',
        ...(input.signed ? { Signed: 1 } : {}),
      },
      { sid }
    );
    if (!ok(d) || !d.Data?.DocumentBinary) {
      throw new Error(d?.ErrorMessage || 'PDF indisponível');
    }
    return d.Data.DocumentBinary as string;
  },
};
