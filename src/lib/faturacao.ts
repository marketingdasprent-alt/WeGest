/**
 * Cliente de faturação fiscal (frontend) — provider-agnostic.
 *
 * A emissão fiscal é feita SERVER-SIDE pela edge function `faturacao-emitir`,
 * que despacha para o software de faturação configurado por organização (a
 * chave vive na config da org, nunca no browser). O browser só invoca a função.
 */
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type {
  ClienteFatura,
  CreateFaturaPayload,
  EmitResult,
  InvoiceMetadata,
  OpcaoFornecedor,
  TipoFatura,
} from '@/types/faturacao';

export type { CreateFaturaPayload, EmitResult };

/** Subconjunto de `clientes` necessário para o cabeçalho de um documento fiscal. */
export interface ClienteRowParaFatura {
  nome?: string | null;
  nif?: string | null;
  email?: string | null;
  morada?: string | null;
  codigo_postal?: string | null;
  localidade?: string | null;
}

/**
 * Mapeia um registo de `clientes` para o cliente do documento fiscal.
 * NOTA: usa `localidade` (campo fiscal), não `cidade`.
 */
export function clienteRowToFatura(
  row: ClienteRowParaFatura | null | undefined,
  fallbackNome?: string
): ClienteFatura {
  return {
    nome: row?.nome || fallbackNome || 'Cliente',
    nif: row?.nif || undefined,
    email: row?.email || undefined,
    morada: row?.morada || undefined,
    codigo_postal: row?.codigo_postal || undefined,
    localidade: row?.localidade || undefined,
    country_code: 'PT',
  };
}

const FN = 'faturacao-emitir';

const CAMPOS_CLIENTE_FATURA = 'nome, nif, email, morada, codigo_postal, localidade';

/**
 * Lê a ficha do cliente para o cabeçalho fiscal. Falha alto se a leitura der erro
 * ou a ficha não existir: seguir sem ela emitia como "Consumidor Final" sem NIF.
 */
export async function carregarClienteParaFatura(
  clienteId: string,
  fallbackNome?: string
): Promise<ClienteFatura> {
  const { data, error } = await supabase
    .from('clientes')
    .select(CAMPOS_CLIENTE_FATURA)
    .eq('id', clienteId)
    .maybeSingle();
  if (error) {
    throw new Error(
      `Não foi possível ler a ficha do cliente para a fatura: ${error.message || 'erro desconhecido'}. Nada foi emitido.`
    );
  }
  if (!data) {
    throw new Error('Ficha de cliente não encontrada: não é possível emitir o documento fiscal.');
  }
  return clienteRowToFatura(data, fallbackNome);
}

/** Emite um documento (FT / FR / NC / RC) no provider configurado. A função grava em `invoices`. */
/**
 * Cabeçalho fiscal de uma cobrança já criada: os dados do documento saem da
 * própria cobrança (destinatário, taxa, valor, descrição) e da ficha do cliente
 * dela — nunca recalculados por quem emite.
 *
 * É o que impede o documento fiscal de divergir do registo contabilístico: quem
 * criou a cobrança já decidiu a quem se cobra e quanto; aqui só se lê.
 */
export async function carregarCobrancaParaEmitir(cobrancaId: string) {
  const { data: cobranca, error } = await supabase
    .from('contrato_cobrancas')
    .select('destinatario_id, destinatario_nome, taxa_iva, valor_sem_iva, descricao')
    .eq('id', cobrancaId)
    .single();
  if (error || !cobranca) throw error ?? new Error('Cobrança não encontrada.');

  const cliente = await carregarClienteParaFatura(
    cobranca.destinatario_id,
    cobranca.destinatario_nome
  );
  return { cobranca, cliente };
}

type ClasseFalha = 'known_failed' | 'unknown';

// Recusados antes de a função correr (auth/gateway/método): nada foi emitido.
const STATUS_NAO_CORREU = [401, 403, 404, 405];

/** Classe de um erro do `invoke`; na dúvida `unknown`, que nunca convida a reemitir. */
async function classeDoErroDoInvoke(error: unknown): Promise<ClasseFalha> {
  if (!(error instanceof FunctionsHttpError)) return 'unknown';
  const resposta = error.context as Response | undefined;
  const corpo = (await resposta?.json?.().catch(() => null)) as { classe?: unknown } | null;
  if (corpo?.classe === 'known_failed' || corpo?.classe === 'unknown') return corpo.classe;
  return STATUS_NAO_CORREU.includes(resposta?.status ?? 0) ? 'known_failed' : 'unknown';
}

export async function emitirDocumento(payload: CreateFaturaPayload): Promise<EmitResult> {
  const { data, error } = await supabase.functions.invoke<EmitResult>(FN, {
    body: { action: 'emit', ...payload },
  });
  if (error) {
    // Falha de transporte/5xx: o pedido pode ter chegado e criado o documento, por isso só
    // um 401/403/404/405 ou uma `classe` no corpo diz que nada correu.
    const falha = new Error(error.message || 'Falha a contactar o serviço de faturação');
    (falha as Error & { classe?: string }).classe = await classeDoErroDoInvoke(error);
    throw falha;
  }
  if (!data?.success) {
    const err = new Error(data?.error || 'Falha ao emitir documento fiscal');
    // `classe` (known_failed | unknown) vem da edge function e distingue se é
    // seguro reagendar automaticamente. Anexada ao erro — não ao tipo de
    // retorno, que só existe no caminho de sucesso — para chamadores que
    // precisem dela (acordoPagamento.ts). Propriedade extra e inerte para
    // todos os chamadores existentes, que só leem `.message`.
    (err as Error & { classe?: string }).classe = data?.classe;
    throw err;
  }
  return data;
}

export interface ContextoFaturacao {
  contrato_id?: string;
  reserva_id?: string;
  cobranca_id?: string;
}

/** Fornecedores possíveis para um documento novo. Vem do servidor: a tabela das integrações é só de admins. */
export async function buscarOpcoesFaturacao(
  tipo: TipoFatura,
  ctx: ContextoFaturacao
): Promise<OpcaoFornecedor[]> {
  const { data, error } = await supabase.functions.invoke<{
    success: boolean;
    opcoes?: OpcaoFornecedor[];
    error?: string;
  }>(FN, { body: { action: 'opcoes', tipo, ...ctx } });
  if (error) throw new Error(error.message || 'Falha a contactar o serviço de faturação');
  if (!data?.success)
    throw new Error(data?.error || 'Não foi possível obter os fornecedores de faturação');
  return data.opcoes ?? [];
}

/** O que o software de faturação guardou de uma FT/FR e quanto dela já foi creditado. */
export type DocumentoFiscalConsultado =
  | { suportado: false }
  | {
      suportado: true;
      totalProvider: number;
      totalWegest: number | null;
      ncsEmitidas: number;
      saldoCreditavel: number;
      voided: boolean;
    };

/** Pergunta ao fornecedor o total real de uma fatura (teto das notas de crédito). Só leitura. */
export async function consultarDocumentoFiscal(
  documentoReferencia: string,
  cobrancaId?: string
): Promise<DocumentoFiscalConsultado> {
  const { data, error } = await supabase.functions.invoke<{
    success: boolean;
    error?: string;
    suportado?: boolean;
    totalProvider?: number;
    totalWegest?: number | null;
    ncsEmitidas?: number;
    saldoCreditavel?: number;
    voided?: boolean;
  }>(FN, {
    body: {
      action: 'consultar_documento',
      documento_referencia: documentoReferencia,
      cobranca_id: cobrancaId,
    },
  });
  if (error) throw new Error(error.message || 'Falha a contactar o serviço de faturação');
  if (!data?.success) throw new Error(data?.error || 'Não foi possível consultar o documento');
  if (data.suportado === false) return { suportado: false };
  return {
    suportado: true,
    totalProvider: Number(data.totalProvider ?? 0),
    totalWegest: data.totalWegest ?? null,
    ncsEmitidas: Number(data.ncsEmitidas ?? 0),
    saldoCreditavel: Number(data.saldoCreditavel ?? 0),
    voided: data.voided === true,
  };
}

/** Health-check: confirma que a edge function autentica no provider configurado. */
export async function checkFaturacaoHealth(): Promise<boolean> {
  try {
    const { data, error } = await supabase.functions.invoke<{ ok?: boolean }>(FN, {
      body: { action: 'health' },
    });
    if (error) return false;
    return !!data?.ok;
  } catch {
    return false;
  }
}

/**
 * Anula, no provider fiscal, um Recibo já emitido — best-effort, nunca lança.
 * Chamar SEMPRE a seguir a marcar `recibos.estado = 'anulado'` internamente.
 *
 * Sem isto (achado ao testar manualmente, 30/07/2026): anular um recibo só
 * na WeGest nunca revertia a liquidação real no KeyInvoice — a fatura
 * original ficava com "saldo pendente" errado lá (menor do que a WeGest
 * pensava), e uma tentativa nova de pagamento sobre a mesma fatura recusava
 * com "valor a liquidar superior ao valor pendente".
 */
export async function anularReciboNoProvider(reciboId: string): Promise<void> {
  try {
    const { data: recibo } = await supabase
      .from('recibos')
      .select('referencia, documento_externo_ref')
      .eq('id', reciboId)
      .maybeSingle();
    // Sem documento_externo_ref: o recibo nunca chegou a ser emitido no
    // provider (ou a emissão falhou) — nada para anular lá.
    if (!recibo?.referencia || !recibo?.documento_externo_ref) return;

    const { data: inv } = await supabase
      .from('invoices')
      .select('provider_docnum, serie')
      .eq('tipo', 'RC')
      .eq('cobranca_id', recibo.referencia)
      .eq('numero', recibo.documento_externo_ref)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!inv?.provider_docnum) return;

    const { data, error } = await supabase.functions.invoke<{ success: boolean; error?: string }>(
      FN,
      {
        body: {
          action: 'void_receipt',
          provider_docnum: inv.provider_docnum,
          serie: inv.serie ?? undefined,
        },
      }
    );
    if (error || !data?.success) {
      console.warn('Falha (não crítica) ao anular o recibo no KeyInvoice:', error || data?.error);
    }
  } catch (e) {
    console.warn('Falha (não crítica) ao anular o recibo no KeyInvoice:', e);
  }
}

/**
 * Anula no provider (KeyInvoice) a Nota de Crédito ligada a uma linha de
 * `notas_credito`. Ao contrário do recibo, a falha aqui IMPORTA: quem chama não
 * deve anular a NC no WeGest se ela continuar ativa no programa de faturação.
 * Devolve { ok: true } também quando a NC nunca chegou a ser emitida lá.
 */
export interface AnulacaoNotaCreditoNoProvider {
  ok: boolean;
  error?: string;
  /** Nota de Débito que anulou a NC na KeyInvoice (ex.: "8 53/1"). */
  notaDebito?: string;
  /** A Nota de Débito já existia de uma tentativa anterior: não se emitiu outra. */
  jaExistia?: boolean;
  /** Totais da ND e da NC diferentes: para confirmar na KeyInvoice. */
  aviso?: string;
}

/**
 * Anula no programa de faturação a NC emitida lá (na KeyInvoice, com uma Nota de
 * Débito do mesmo valor, ligada a ela). Sem documento externo, nada a fazer lá.
 */
export async function anularNotaCreditoNoProvider(
  notaCreditoId: string,
  motivo: string
): Promise<AnulacaoNotaCreditoNoProvider> {
  const { data: nc, error: ncErr } = await supabase
    .from('notas_credito')
    .select('cobranca_id, documento_externo_ref')
    .eq('id', notaCreditoId)
    .maybeSingle();
  if (ncErr) return { ok: false, error: ncErr.message };
  // Sem documento externo: a NC só existe no WeGest, nada para anular lá.
  if (!nc?.documento_externo_ref) return { ok: true };

  let q = supabase
    .from('invoices')
    .select('id')
    .eq('tipo', 'NC')
    .eq('numero', nc.documento_externo_ref);
  if (nc.cobranca_id) q = q.eq('cobranca_id', nc.cobranca_id);
  const { data: inv, error: invErr } = await q
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (invErr) return { ok: false, error: invErr.message };
  if (!inv?.id) return { ok: true };

  const { data, error } = await supabase.functions.invoke<{
    success: boolean;
    error?: string;
    nota_debito?: string;
    ja_existia?: boolean;
    aviso?: string;
  }>(FN, { body: { action: 'void_document', invoice_id: inv.id, motivo } });
  if (error)
    return { ok: false, error: error.message || 'Falha a contactar o serviço de faturação.' };
  if (!data?.success)
    return { ok: false, error: data?.error || 'O programa de faturação recusou.' };
  return {
    ok: true,
    notaDebito: data.nota_debito || undefined,
    jaExistia: data.ja_existia === true,
    aviso: data.aviso || undefined,
  };
}

export interface AnulacaoFaturaNoProvider {
  ok: boolean;
  error?: string;
  /** Número da fatura no programa de faturação (ex.: "4 67/10"). */
  numero?: string;
  /** Já estava anulada lá antes deste pedido. */
  jaAnulada?: boolean;
  /** A fatura tem nota de crédito: só pode ser corrigida por nota de crédito. */
  comNotasCredito?: boolean;
  /** O WeGest não tem a fatura desta cobrança: nada para anular lá. */
  semFatura?: boolean;
  /** A KeyInvoice só anula faturas do próprio dia: esta segue por nota de crédito
   *  (nada foi pedido lá). */
  soNotaCredito?: boolean;
  /** A KeyInvoice emitiu esta nota de crédito em vez de anular. */
  notaCreditoKeyinvoice?: string;
}

/**
 * Anula no programa de faturação a fatura (FT/FR) de uma cobrança, sem emitir NC
 * (na KeyInvoice, setDocumentVoid). Não lança: o erro vem em `error`.
 */
export async function anularFaturaNoProvider(
  cobrancaId: string,
  motivo: string
): Promise<AnulacaoFaturaNoProvider> {
  try {
    const { data, error } = await supabase.functions.invoke<{
      success: boolean;
      error?: string;
      numero?: string;
      ja_anulada?: boolean;
      com_notas_credito?: boolean;
      sem_fatura?: boolean;
      so_nota_credito?: boolean;
      nota_credito_keyinvoice?: string;
    }>(FN, { body: { action: 'void_invoice', cobranca_id: cobrancaId, motivo } });
    if (error)
      return { ok: false, error: error.message || 'Falha a contactar o serviço de faturação.' };
    if (!data?.success) {
      return {
        ok: false,
        error: data?.error || 'O programa de faturação recusou.',
        numero: data?.numero || undefined,
        comNotasCredito: data?.com_notas_credito === true,
        semFatura: data?.sem_fatura === true,
        soNotaCredito: data?.so_nota_credito === true,
        notaCreditoKeyinvoice: data?.nota_credito_keyinvoice || undefined,
      };
    }
    return { ok: true, numero: data.numero || undefined, jaAnulada: data.ja_anulada === true };
  } catch (e) {
    return {
      ok: false,
      error: (e as Error)?.message || 'Falha a contactar o serviço de faturação.',
    };
  }
}

/**
 * Anula a faturação de um conjunto de cobranças (estorna tudo → saldo a zero):
 * anula os recibos e notas de crédito ativos ligados e as próprias cobranças, e
 * fecha (cancela) qualquer acordo de pagamento/parcelamento ativo dessas
 * cobranças. Os triggers de conta-corrente lançam os estornos (recibo/NC →
 * débito; cobrança → crédito), que se cancelam entre si. Só mexe no WeGest: a
 * fatura no programa de faturação é anulada antes (anularFaturaNoProvider) ou
 * creditada depois (nota de crédito), conforme o motivo escolhido no ecrã
 * (src/lib/anulacaoFaturacao.ts). Lança em erro.
 */
export async function anularCobrancasFaturacao(cobrancaIds: string[]): Promise<void> {
  for (const id of cobrancaIds) {
    // Recibos ativos da cobrança → anulados (estorno a débito). Uma cobrança
    // pode ter VÁRIOS recibos ativos ao mesmo tempo (acordo de parcelamento:
    // um por parcela) — este UPDATE já os apanha todos, por `referencia`.
    // Grava um motivo automático — se o recibo pertencer a um motorista, o
    // aviso de anulação sai coerente e tranquilizador (em vez de vazio ou
    // alarmante: "faturação anulada" faria o motorista pensar que perdeu o
    // contrato, quando é apenas um reprocessamento administrativo).
    const { data: recibosAnulados, error: recErr } = await supabase
      .from('recibos')
      .update({
        estado: 'anulado',
        observacoes: 'Recibo anulado por reprocessamento da faturação — será emitido novo recibo.',
      })
      .eq('referencia', id)
      .eq('estado', 'ativo')
      .select('id');
    if (recErr) throw recErr;

    // Cada recibo anulado acima pode pertencer a uma parcela de um acordo de
    // pagamento — sem isto, a parcela ficava presa em 'liquidacao_pendente'/
    // 'paga' com recibo_id a apontar para um recibo já anulado, e o outbox
    // continuava a tentar reemitir (mesmo bug já corrigido para a anulação
    // avulsa em FaturacaoTab.confirmarAnular — aqui faltava). No-op para
    // recibos que não pertencem a nenhuma parcela.
    for (const r of recibosAnulados ?? []) {
      const reciboId = (r as { id: string }).id;
      const { error: reverterErr } = await supabase.rpc(
        'acordo_parcela_reverter_pagamento' as any,
        { p_recibo_id: reciboId }
      );
      if (reverterErr) {
        console.warn('Falha (não crítica) a reverter parcela do acordo:', reverterErr);
      }
      await anularReciboNoProvider(reciboId);
    }

    // Notas de crédito ativas da cobrança → anuladas (estorno a débito).
    // A tabela pode não existir em BDs antigas — não partir por isso.
    try {
      const { error: ncErr } = await supabase
        .from('notas_credito')
        .update({ estado: 'anulado' })
        .eq('cobranca_id', id)
        .eq('estado', 'ativo');
      // 42P01 = "undefined_table" — BD antiga sem esta tabela, ignorar.
      if (ncErr && (ncErr as any).code !== '42P01') throw ncErr;
    } catch (e: any) {
      if (e?.code !== '42P01') throw e;
      console.warn('notas_credito indisponível ao anular (BD antiga)');
    }

    // Cobrança → anulada (trigger lança o estorno a crédito).
    const { error: cobErr } = await supabase
      .from('contrato_cobrancas')
      .update({ estado: 'anulada' })
      .eq('id', id)
      .in('estado', ['emitida', 'paga']);
    if (cobErr) throw cobErr;

    // Se esta cobrança tinha sido cedida a um motorista na emissão (Nova
    // Fatura / Faturar contrato — 20260730170000), o crédito de anulamento
    // acima ainda vai para o destinatário fiscal, que já tinha sido
    // creditado uma vez na cessão — sem isto ficava creditado em dobro, e a
    // dívida do motorista nunca se revertia. No-op silencioso se a cobrança
    // nunca foi cedida.
    const { error: reverterCessaoErr } = await supabase.rpc(
      'cobranca_reverter_cessao_motorista' as any,
      { p_cobranca_id: id }
    );
    if (reverterCessaoErr) {
      console.warn('Falha (não crítica) a reverter a cessão ao motorista:', reverterCessaoErr);
    }

    // Se esta cobrança tinha um acordo de pagamento (parcelamento) ativo,
    // fecha-o também — sem isto o acordo ficava "ativo" para sempre, a
    // apontar para uma cobrança já anulada, e continuava a mostrar "falta
    // pagar" o valor nominal inteiro (achado ao verificar manualmente,
    // 30/07/2026: 2 acordos órfãos reais na BD). Ao contrário de
    // acordo_cancelar (só para um acordo "limpo"), esta função fecha
    // incondicionalmente — a fatura já foi anulada, não há nada a proteger.
    // No-op silencioso se não houver acordo ativo para esta cobrança.
    const { error: acordoErr } = await supabase.rpc('acordo_cancelar_por_fatura_anulada' as any, {
      p_cobranca_id: id,
    });
    if (acordoErr) {
      console.warn('Falha (não crítica) a cancelar o acordo de pagamento:', acordoErr);
    }
  }
}

/** Obtém o PDF (base64) de um documento já emitido. */
export async function fetchDocumentoPdf(invoice: InvoiceMetadata): Promise<string> {
  // Uma Nota de Débito traz o id da NC que anulou; `anulacao` diz ao servidor qual das duas é.
  const isNotaDebito = invoice.tipo === 'ND';
  const { data, error } = await supabase.functions.invoke<{
    success: boolean;
    base64?: string;
    anulacao?: boolean;
    error?: string;
  }>(FN, {
    body: {
      action: 'pdf',
      // O id distingue o FA 2026/50 de uma empresa do da outra na mesma organização.
      invoice_id: invoice.id,
      provider_doctype: invoice.provider_doctype,
      provider_docnum: invoice.provider_docnum,
      serie: invoice.serie ?? undefined,
      ...(isNotaDebito ? { anulacao: true } : {}),
    },
  });
  if (error) throw new Error(error.message || 'Falha a obter o PDF');
  if (!data?.success || !data.base64) throw new Error(data?.error || 'PDF indisponível');
  // Um servidor por atualizar ignora o pedido e devolve a NC: nunca a mostrar como se fosse a ND.
  if (isNotaDebito && !data.anulacao) throw new Error('Nota de débito ainda indisponível');
  return data.base64;
}

/** Faz download do PDF de um documento (converte o base64 e dispara o download). */
export async function baixarDocumentoPdf(invoice: InvoiceMetadata): Promise<void> {
  guardarDocumentoPdf(invoice, await fetchDocumentoPdf(invoice));
}

/** Guarda no computador um PDF já obtido. */
export function guardarDocumentoPdf(invoice: InvoiceMetadata, base64: string): void {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${invoice.tipo}_${invoice.numero ?? invoice.provider_docnum ?? 'documento'}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Descarrega o PDF de um documento acabado de emitir sem prender quem emitiu: a emissão já
 * terminou e o PDF do Primavera passa pelo agente local, que pode levar dezenas de segundos.
 * Uma falha aqui é só um aviso à parte; o documento continua emitido.
 */
export function baixarPdfEmSegundoPlano(
  invoice: InvoiceMetadata | null | undefined,
  avisar: (mensagem: string) => void,
  baixar: (invoice: InvoiceMetadata) => Promise<void> = baixarDocumentoPdf
): void {
  if (!invoice) return;
  void baixar(invoice).catch((e: unknown) => {
    const motivo = e instanceof Error && e.message ? e.message : 'indisponível';
    avisar(`Documento emitido, mas o PDF não descarregou (${motivo}). Use o botão PDF na lista.`);
  });
}

/**
 * Abre o PDF de um documento numa nova aba (pré-visualização).
 *
 * `win` deve ser uma janela aberta de forma SÍNCRONA no gesto do clique
 * (window.open após `await` é bloqueado pelos browsers). Se `win` for null
 * (pop-up bloqueado), faz fallback para download.
 */
export async function abrirDocumentoPdf(
  invoice: InvoiceMetadata,
  win: Window | null
): Promise<void> {
  let base64: string;
  try {
    base64 = await fetchDocumentoPdf(invoice);
  } catch (e) {
    win?.close();
    throw e;
  }
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  if (win) {
    win.location.href = url;
  } else {
    // pop-up bloqueado → fallback para download
    const a = document.createElement('a');
    a.href = url;
    a.download = `${invoice.tipo}_${invoice.numero ?? invoice.provider_docnum ?? 'documento'}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
