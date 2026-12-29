// ============================================================
// Edge Function: faturacao-emitir  (provider-agnostic)
// ============================================================
// Emite documentos fiscais (FT / FR / NC / RC) no software de faturação DA
// EMPRESA QUE ASSINA O DOCUMENTO e grava o espelho local em `public.invoices`.
//
// É genérica: resolve a config da empresa (qual provider + chave) e despacha
// para o adapter correspondente. KeyInvoice é apenas um dos providers.
//
// POR EMPRESA, não por organização (desde 2026-09-17). Quem emite uma factura
// é a empresa emissora do contrato (`contratos_renting.emissor_id` →
// `clientes.is_emissora`), cada uma com o seu NIF e a sua conta no software de
// facturação. Uma organização tem várias. Até esta data havia uma só chave por
// organização, e em produção uma única conta KeyInvoice tinha emitido 199
// facturas em nome de CINCO empresas diferentes.
//
// Resolução da config:
//   1) descobre a org do chamador via RPC get_current_org_id() (JWT do chamador) —
//      EXCETO quando o chamador é service-role E indica org_id explícito no body,
//      caso em que se usa esse org_id diretamente (workers internos, sem sessão de
//      utilizador para o RPC resolver — ver getOrgConfig);
//   2) descobre a EMPRESA do documento (ver resolverEmissorId): o que o body
//      disser, senão o contrato, senão a cobrança (contrato ou reserva), senão
//      — para PDF e anulação — a factura já emitida;
//   3) lê a linha `plataformas_configuracao` (plataforma='faturacao', ativo,
//      emissor_id) com SERVICE ROLE (a RLS é admin-only; quem fatura pode não
//      ser admin);
//   4) despacha para o adapter com a config dessa empresa (chave + settings).
//
// A CHAVE vem SEMPRE da empresa (client_secret) — NÃO há fallback para um
// secret global nem para a chave de outra empresa. Sem empresa resolvida, ou
// com uma empresa que não tem integração, a emissão falha cedo e claro: emitir
// pela conta de outra empresa poria o NIF errado num documento fiscal. (Só
// valores não-sensíveis que não identificam ninguém — endpoint, doctypes,
// defaults — é que o adapter pode ainda buscar a secrets do deployment.)
//
// Actions (body.action):
//   'emit'  (default) — cria o documento e grava em `invoices`.
//   'health' — confirma que a chave autentica. Aceita credenciais de teste no
//              body ({ provider, apiKey, settings }) para testar ANTES de gravar.
//   'preflight' — confirma que a org tem o Recibo (RC) configurado e a chave
//                 autentica, ANTES de se criar um acordo de parcelamento.
//   'consultar_documento' — lê na KeyInvoice o total de uma FT/FR e o que já foi creditado
//              (teto das notas de crédito). Só leitura. Body: { cobranca_id?, documento_referencia }
//   'pdf'    — devolve o PDF (base64). Body: { invoice_id, provider_doctype?, provider_docnum?, serie?, signed? }
//   'void_document' — anula uma Nota de Crédito já emitida (na KeyInvoice com uma Nota de
//              Débito do mesmo valor, ligada a ela). Body: { invoice_id, motivo }
//   'void_invoice' — anula uma fatura (FT/FR) já emitida, sem emitir NC (na KeyInvoice,
//              setDocumentVoid). Recusa se a fatura já tiver nota de crédito: aí a correção
//              segue por NC. Body: { invoice_id? | cobranca_id, motivo }
//              PDF, 'void_receipt', 'void_document' e 'void_invoice' usam a integração gravada
//              na fatura (invoices.integracao_id) — ver getConfigDoDocumento.
// ============================================================
import { serve } from 'https://deno.land/std@0.190.0/http/server.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.105.4';
import { keyInvoiceProvider } from './providers/keyinvoice.ts';
import { primaveraProvider } from './providers/primavera.ts';
import type { Cliente, EmitInput, FaturacaoProvider, Item, ProviderConfig } from './types.ts';
import { EmissaoAmbiguaError } from './types.ts';
import {
  eMarcaAnulacao,
  marcaAnulacao,
  notaDebitoDaAnulacao,
  podeIniciarAnulacao,
  totalNotaDebitoBate,
} from '../_shared/faturacao/notaDebito.ts';
import {
  escolherFaturaDaCobranca,
  FaturaSoPorNotaCreditoError,
  mensagemFaturaComNotaCredito,
  mensagemNotaCreditoEmVezDeAnular,
  notasCreditoDaFatura,
} from '../_shared/faturacao/anulacaoFatura.ts';
import {
  configDaLinha,
  eVariasLinhas,
  mensagemVariasIntegracoes,
  origemDaConsulta,
  originalPorNumeroValido,
  type LinhaIntegracao,
} from '../_shared/faturacao/integracao.ts';
import {
  escolherIntegracao,
  montarOpcoes,
  type IntegracaoDaEmpresa,
  type TipoDoc,
} from '../_shared/faturacao/escolha.ts';
import {
  type BdFaturas,
  type DocumentoConsultado,
  documentoDaConsulta,
  faturaDoDocumento,
} from '../_shared/faturacao/documento.ts';
import { linhaDeFalhaEmissao } from '../_shared/faturacao/falhas.ts';
import { lerConfigServico } from '../_shared/faturacao/primaveraServico.ts';
import {
  recusaPorEmissaoIncerta,
  verificarEmissaoIncerta,
} from '../_shared/faturacao/reemissao.ts';
import {
  ncsContraOriginal,
  recusaNotaCredito,
  saldoCreditavel,
  type NcParaSoma,
} from '../_shared/faturacao/correcao.ts';
import {
  avisoTotalDivergente,
  round2,
  totalComIva,
  totalEsperado,
} from '../_shared/faturacao/totais.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const env = (k: string) => Deno.env.get(k);

/** Confirma se o pedido vem autenticado com a service role key (workers internos).
 *  `Boolean(serviceRoleKey)` evita que, com a env var por definir, o literal
 *  "Bearer undefined" passe a autenticar como service role. */
function isServiceRoleRequest(req: Request): boolean {
  const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY');
  return (
    Boolean(serviceRoleKey) &&
    (req.headers.get('Authorization') ?? '') === `Bearer ${serviceRoleKey}`
  );
}

// Registo de providers — adicionar aqui novos adapters (ex.: moloni, invoicexpress).
const PROVIDERS: Record<string, FaturacaoProvider> = {
  keyinvoice: keyInvoiceProvider,
  primavera: primaveraProvider,
};
const DEFAULT_PROVIDER = 'keyinvoice';

interface Body {
  action?:
    | 'emit'
    | 'health'
    | 'pdf'
    | 'preflight'
    | 'void_receipt'
    | 'void_document'
    | 'void_invoice'
    | 'opcoes'
    | 'consultar_documento';
  // emit
  tipo?: 'FT' | 'FR' | 'NC' | 'RC';
  cliente?: Cliente;
  itens?: Item[];
  contrato_id?: string;
  cobranca_id?: string;
  /** Empresa emissora (clientes.is_emissora). Opcional: o servidor resolve-a a
   *  partir do contrato/cobrança quando não vier. É ela que escolhe a chave. */
  emissor_id?: string;
  /** Integração escolhida pelo utilizador (FT/FR). NC/RC seguem a da fatura original. */
  integracao_id?: string;
  /** Só para `opcoes`: o ecrã da reserva ainda não tem cobrança quando abre. */
  reserva_id?: string;
  observacoes?: string;
  referencia_externa?: string;
  documento_referencia?: string;
  /**
   * Organização em nome da qual emitir. SÓ é aceite de um chamador service-role
   * (workers internos). De um utilizador seria escalada de tenant — emitiria
   * pela conta de faturação de outra organização.
   */
  org_id?: string;
  // pdf
  /** A fatura local do documento; sem ele (clientes antigos) procura-se pelo número. */
  invoice_id?: string;
  /** Com o `invoice_id` de uma NC anulada: pede a Nota de Débito que a anulou. */
  anulacao?: boolean;
  /** Só para 'void_document' e 'void_invoice': motivo da anulação (fica registado no provider). */
  motivo?: string;
  provider_doctype?: string;
  provider_docnum?: string;
  serie?: string;
  signed?: boolean;
  // health (teste de ligação com credenciais ainda não gravadas)
  provider?: string;
  apiKey?: string;
  settings?: Record<string, unknown>;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Cliente Supabase com o JWT do chamador (p/ RLS + trigger de org_id). */
function callerClient(req: Request) {
  return createClient(env('SUPABASE_URL') ?? '', env('SUPABASE_ANON_KEY') ?? '', {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
}

/** Cliente com service role — a RLS de `plataformas_configuracao` é admin-only
 *  e quem fatura pode não ser admin. */
function serviceClient() {
  return createClient(env('SUPABASE_URL') ?? '', env('SUPABASE_SERVICE_ROLE_KEY') ?? '');
}

/** Guarda a emissão falhada em `failed_jobs` (separador de falhas + aviso aos
 *  admins). Best-effort: registar a falha nunca pode mascarar a resposta ao chamador. */
async function registarFalhaEmissao(linha: ReturnType<typeof linhaDeFalhaEmissao>) {
  if (!linha) return;
  try {
    const { error } = await serviceClient().from('failed_jobs').insert(linha);
    if (error)
      console.error('[faturacao-emitir] falha não registada em failed_jobs:', error.message);
  } catch (e) {
    console.error('[faturacao-emitir] falha não registada em failed_jobs:', (e as Error).message);
  }
}

/** Recusa (mensagem) se uma emissão anterior desta cobrança, na org do chamador, ficou
 *  'unknown' e ninguém a resolveu: o documento pode existir, até noutro fornecedor. */
async function recusaPorFalhaIncerta(req: Request, payload: Body): Promise<string | null> {
  const orgId = await resolverOrgId(req, payload.org_id);
  if (!orgId) return null; // sem org, configParaEmitir já recusa
  const { data, error } = await serviceClient()
    .from('failed_jobs')
    .select('payload')
    .eq('org_id', orgId)
    .eq('source_table', 'contrato_cobrancas')
    .eq('source_id', payload.cobranca_id ?? '')
    .like('job_type', 'faturacao.emitir.%')
    .eq('resolved', false)
    .eq('payload->>classe', 'unknown')
    .order('created_at', { ascending: false })
    .limit(5);
  // Sem esta leitura não se sabe se há documento incerto: não emitir é o lado seguro.
  if (error) {
    return `Não foi possível confirmar se há uma emissão anterior por resolver (${error.message}). Tente de novo.`;
  }
  return recusaPorEmissaoIncerta(data ?? []);
}

/**
 * Descobre a EMPRESA EMISSORA do documento — quem o assina fiscalmente.
 *
 * Quem emite não é a organização, é a empresa (`clientes.is_emissora`) a que o
 * contrato ou a reserva aponta. Uma organização tem várias, cada uma com o seu
 * NIF e a sua conta no software de facturação, e é por isso que a chave da API
 * se escolhe por empresa e não por organização.
 *
 * Ordem: o que o chamador disser explicitamente, senão o contrato, senão a
 * cobrança (que leva ao contrato ou à reserva). Devolve null quando nenhuma
 * destas vias dá resposta — e sem empresa não se emite nada.
 */
async function resolverEmissorId(
  payload: Body,
  invoiceHint?: { provider_doctype?: string; provider_docnum?: string; serie?: string }
): Promise<string | null> {
  if (payload.emissor_id) return payload.emissor_id;
  const db = serviceClient();

  if (payload.contrato_id) {
    const { data } = await db
      .from('contratos_renting')
      .select('emissor_id')
      .eq('id', payload.contrato_id)
      .maybeSingle();
    if (data?.emissor_id) return data.emissor_id as string;
  }

  if (payload.reserva_id) {
    const { data } = await db
      .from('reservas')
      .select('emissor_id')
      .eq('id', payload.reserva_id)
      .maybeSingle();
    if (data?.emissor_id) return data.emissor_id as string;
  }

  if (payload.cobranca_id) {
    const { data: cob } = await db
      .from('contrato_cobrancas')
      .select('contrato_id, reserva_id')
      .eq('id', payload.cobranca_id)
      .maybeSingle();
    if (cob?.contrato_id) {
      const { data } = await db
        .from('contratos_renting')
        .select('emissor_id')
        .eq('id', cob.contrato_id)
        .maybeSingle();
      if (data?.emissor_id) return data.emissor_id as string;
    }
    if (cob?.reserva_id) {
      const { data } = await db
        .from('reservas')
        .select('emissor_id')
        .eq('id', cob.reserva_id)
        .maybeSingle();
      if (data?.emissor_id) return data.emissor_id as string;
    }
  }

  // PDF e anulação de recibo referem um documento JÁ emitido: a empresa é a
  // que o emitiu, e isso está no espelho local.
  if (invoiceHint?.provider_docnum) {
    let q = db
      .from('invoices')
      .select('contrato_id')
      .eq('provider_docnum', invoiceHint.provider_docnum);
    if (invoiceHint.provider_doctype) q = q.eq('provider_doctype', invoiceHint.provider_doctype);
    if (invoiceHint.serie) q = q.eq('serie', invoiceHint.serie);
    const { data: inv } = await q.order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (inv?.contrato_id) {
      const { data } = await db
        .from('contratos_renting')
        .select('emissor_id')
        .eq('id', inv.contrato_id)
        .maybeSingle();
      if (data?.emissor_id) return data.emissor_id as string;
    }
  }

  return null;
}

/** Erro de configuração: a empresa do documento não tem software de faturação
 *  ligado. Não é falha técnica, é uma coisa que alguém tem de ir configurar. */
class EmpresaSemFaturacaoError extends Error {}

/** Linha de faturação por id, sempre limitada à org de quem pede. */
async function linhaDaOrgPorId(orgId: string, id: string): Promise<LinhaIntegracao | null> {
  const { data } = await serviceClient()
    .from('plataformas_configuracao')
    .select('id, client_secret, config')
    .eq('id', id)
    .eq('org_id', orgId)
    .eq('plataforma', 'faturacao')
    .maybeSingle();
  return (data as LinhaIntegracao | null) ?? null;
}

/** Nome da empresa, só se for da org de quem pede: o nome de outra org nunca sai numa mensagem. */
async function nomeDaEmpresa(orgId: string, emissorId: string): Promise<string | null> {
  const { data } = await serviceClient()
    .from('clientes')
    .select('nome')
    .eq('id', emissorId)
    .eq('org_id', orgId)
    .maybeSingle();
  return (data?.nome as string | null) ?? null;
}

/** Erro de empresa sem faturação (ou sem empresa determinada, se emissorId for null). */
async function erroEmpresaSemFaturacao(
  orgId: string,
  emissorId: string | null
): Promise<EmpresaSemFaturacaoError> {
  if (!emissorId) {
    return new EmpresaSemFaturacaoError(
      'Não foi possível determinar a empresa emissora deste documento. ' +
        'Verifique a empresa no contrato ou na reserva antes de faturar.'
    );
  }
  const nome = await nomeDaEmpresa(orgId, emissorId);
  return new EmpresaSemFaturacaoError(
    `${nome ?? 'Esta empresa'} não tem software de faturação configurado. ` +
      'Ligue-lhe uma integração em Definições → Integrações antes de emitir documentos em nome dela.'
  );
}

async function resolverOrgId(req: Request, orgIdExplicito?: string): Promise<string | null> {
  const isServiceRole = isServiceRoleRequest(req);
  // Worker interno a emitir em nome de uma org concreta.
  if (isServiceRole) return orgIdExplicito ?? null;
  // Utilizador normal: a org vem SEMPRE do JWT, nunca do body.
  try {
    const { data } = await callerClient(req).rpc('get_current_org_id');
    return (data as string) ?? null;
  } catch {
    return null;
  }
}

/** { provider, cfg } da integração ativa da empresa que emite (nunca a de outra: NIF errado),
 *  ou, com `providerFiltro`, a linha desse fornecedor ativa ou não, para o teste de ligação. */
async function getOrgConfig(
  req: Request,
  orgIdExplicito?: string,
  providerFiltro?: string,
  emissorId?: string | null
): Promise<{
  provider: string;
  cfg: ProviderConfig;
  orgId: string | null;
  integracaoId: string | null;
}> {
  const orgId = await resolverOrgId(req, orgIdExplicito);

  if (!orgId)
    return {
      provider: DEFAULT_PROVIDER,
      cfg: { apiKey: null, settings: null },
      orgId: null,
      integracaoId: null,
    };

  const service = serviceClient();
  let query = service
    .from('plataformas_configuracao')
    .select('id, client_secret, config')
    .eq('plataforma', 'faturacao')
    .eq('org_id', orgId);
  if (providerFiltro) {
    // Testar credenciais de uma integração concreta: a empresa é a que a
    // própria linha tiver, não se filtra por ela.
    query = query.eq('config->>provider', providerFiltro);
    if (emissorId) query = query.eq('emissor_id', emissorId);
  } else {
    // Emitir a sério: a chave TEM de ser a da empresa do documento.
    if (!emissorId) throw await erroEmpresaSemFaturacao(orgId, null);
    query = query.eq('ativo', true).eq('emissor_id', emissorId);
  }
  const { data: row, error } = await query.maybeSingle();
  if (error) {
    // Com KeyInvoice e Primavera ativos há duas linhas: dizê-lo, não "sem software".
    if (eVariasLinhas(error)) {
      const nome = emissorId ? await nomeDaEmpresa(orgId, emissorId) : null;
      throw new EscolhaFornecedorError(mensagemVariasIntegracoes(nome, providerFiltro));
    }
    throw new Error(`Falha a ler a integração de faturação: ${error.message}`);
  }

  if (!providerFiltro && !row) throw await erroEmpresaSemFaturacao(orgId, emissorId!);

  if (!row) {
    // Teste de ligação de um provider sem linha gravada: sem chave, falha no adapter.
    return {
      provider: providerFiltro || DEFAULT_PROVIDER,
      cfg: { apiKey: null, settings: null, orgId },
      orgId,
      integracaoId: null,
    };
  }
  const c = configDaLinha(row as LinhaIntegracao, providerFiltro);
  return {
    provider: c.provider,
    cfg: { apiKey: c.apiKey, settings: c.settings, orgId, integracaoId: c.integracaoId },
    orgId,
    integracaoId: c.integracaoId,
  };
}

/**
 * Config para CONSULTAR um documento já emitido (PDF, anulação de recibo).
 * Usa a integração gravada na própria fatura: a conta em que um documento
 * vive não muda, e as facturas anteriores a 17-09 estão na conta DEMO mesmo
 * quando o contrato é de outra empresa. Sem integração gravada, cai na
 * empresa do contrato (getOrgConfig), como antes.
 */
async function getConfigDoDocumento(
  req: Request,
  payload: Body,
  hint: {
    provider_doctype?: string;
    provider_docnum?: string;
    serie?: string;
    anulacao?: boolean;
  }
): Promise<{ provider: string; cfg: ProviderConfig; documento: DocumentoConsultado }> {
  const orgId = await resolverOrgId(req, payload.org_id);

  // Filtrado pela org do chamador: nunca consultar a chave de outra organização.
  const fatura = orgId
    ? await faturaDoDocumento(serviceClient() as unknown as BdFaturas, orgId, {
        ...hint,
        invoice_id: payload.invoice_id,
      })
    : null;
  const documento = documentoDaConsulta(fatura, hint);

  const origem = origemDaConsulta(fatura);
  if (origem.tipo === 'integracao_da_fatura') {
    // Activa ou não: uma integração desligada continua a ser onde o documento está.
    const row = await linhaDaOrgPorId(orgId!, origem.integracaoId);
    if (!row) {
      throw new EmpresaSemFaturacaoError(
        'A integração de faturação que emitiu este documento já não existe. ' +
          'Sem a chave dessa conta não é possível consultar o documento.'
      );
    }
    const c = configDaLinha(row);
    // O Primavera põe o pedido na fila desta integração; sem o id não tem onde o pôr.
    return {
      provider: c.provider,
      cfg: { apiKey: c.apiKey, settings: c.settings, orgId, integracaoId: c.integracaoId },
      documento,
    };
  }

  const emissorId = await resolverEmissorId(
    {
      ...payload,
      contrato_id: payload.contrato_id ?? fatura?.contrato_id ?? undefined,
      cobranca_id: payload.cobranca_id ?? fatura?.cobranca_id ?? undefined,
    },
    documento
  );
  const { provider, cfg } = await getOrgConfig(req, payload.org_id, undefined, emissorId);
  return { provider, cfg, documento };
}

/** Erro do utilizador ao escolher (empresa errada, inativa, tipo não suportado). Nada foi emitido. */
class EscolhaFornecedorError extends Error {}

interface LinhaDaEmpresa extends LinhaIntegracao {
  ativo: boolean;
}

/** Integrações de faturação desta empresa, sempre filtradas pela org de quem pede. */
async function integracoesDaEmpresa(orgId: string, emissorId: string): Promise<LinhaDaEmpresa[]> {
  const { data, error } = await serviceClient()
    .from('plataformas_configuracao')
    .select('id, client_secret, config, ativo')
    .eq('plataforma', 'faturacao')
    .eq('org_id', orgId)
    .eq('emissor_id', emissorId);
  if (error) throw new Error(`Falha a ler as integrações de faturação: ${error.message}`);
  return (data ?? []) as LinhaDaEmpresa[];
}

function paraEscolha(linhas: LinhaDaEmpresa[]): IntegracaoDaEmpresa[] {
  return linhas.map((l) => {
    const c = configDaLinha(l);
    return {
      id: l.id,
      provider: c.provider,
      ativo: !!l.ativo,
      // Primavera só emite com o serviço configurado.
      servico: lerConfigServico(c.settings).modo === 'servico',
    };
  });
}

/** Integração da fatura mais recente do mesmo contrato ou reserva, para a pré-seleção. */
async function ultimaIntegracaoUsada(orgId: string, payload: Body): Promise<string | null> {
  const db = serviceClient();
  let contratoId = payload.contrato_id ?? null;
  let reservaId = payload.reserva_id ?? null;
  if (!contratoId && !reservaId && payload.cobranca_id) {
    const { data: cob } = await db
      .from('contrato_cobrancas')
      .select('contrato_id, reserva_id')
      .eq('id', payload.cobranca_id)
      .maybeSingle();
    contratoId = (cob?.contrato_id as string | null) ?? null;
    reservaId = (cob?.reserva_id as string | null) ?? null;
  }
  let q = db
    .from('invoices')
    .select('integracao_id')
    .eq('org_id', orgId)
    .in('tipo', ['FT', 'FR'])
    .not('integracao_id', 'is', null);
  if (contratoId) {
    q = q.eq('contrato_id', contratoId);
  } else if (reservaId) {
    const { data: cobs } = await db
      .from('contrato_cobrancas')
      .select('id')
      .eq('reserva_id', reservaId);
    const ids = (cobs ?? []).map((c) => c.id as string);
    if (!ids.length) return null;
    q = q.in('cobranca_id', ids);
  } else {
    return null;
  }
  const { data } = await q.order('created_at', { ascending: false }).limit(1).maybeSingle();
  return (data?.integracao_id as string | null) ?? null;
}

/** Fatura (FT/FR) que uma NC ou um RC corrige ou liquida, como está no espelho local. */
interface FaturaOriginal {
  id: string;
  cobranca_id: string | null;
  total: number | null;
  integracao_id: string | null;
  provider_doctype: string | null;
  serie: string | null;
  provider_docnum: string | null;
}

/** Procura a fatura pelo número (documento_referencia), sempre dentro da org de quem pede. */
async function faturaOriginalPorNumero(
  orgId: string,
  payload: Body,
  emissorId: string | null
): Promise<FaturaOriginal | null> {
  // Do mais específico para o geral: duas empresas da org podem repetir o mesmo número.
  const porNumero = () =>
    serviceClient()
      .from('invoices')
      .select('id, cobranca_id, total, integracao_id, provider_doctype, serie, provider_docnum')
      .eq('org_id', orgId)
      .eq('numero', payload.documento_referencia ?? '')
      .in('tipo', ['FT', 'FR'])
      .not('integracao_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1);
  let original: FaturaOriginal | null = null;
  if (payload.cobranca_id) {
    ({ data: original } = await porNumero().eq('cobranca_id', payload.cobranca_id).maybeSingle());
  }
  if (!original?.integracao_id && payload.contrato_id) {
    ({ data: original } = await porNumero().eq('contrato_id', payload.contrato_id).maybeSingle());
  }
  if (!original?.integracao_id) {
    ({ data: original } = await porNumero().maybeSingle());
    if (original?.integracao_id) {
      const daEmpresa = emissorId ? await integracoesDaEmpresa(orgId, emissorId) : [];
      if (!originalPorNumeroValido(original.integracao_id, daEmpresa)) original = null;
    }
  }
  return original?.integracao_id ? original : null;
}

/**
 * Config para EMITIR. FT/FR: a integração escolhida (ou a única ativa). NC/RC: sempre a da
 * fatura original, mesmo inativa — o documento só pode ser corrigido ou liquidado onde existe.
 * `original` vem preenchido quando a NC/RC aponta para uma fatura identificada.
 */
async function configParaEmitir(
  req: Request,
  payload: Body,
  emissorId: string | null
): Promise<{
  provider: string;
  cfg: ProviderConfig;
  orgId: string;
  integracaoId: string;
  original: FaturaOriginal | null;
}> {
  const orgId = await resolverOrgId(req, payload.org_id);
  if (!orgId) throw new EmpresaSemFaturacaoError('Não foi possível determinar a organização.');

  if (payload.tipo === 'NC' || payload.tipo === 'RC') {
    const original = await faturaOriginalPorNumero(orgId, payload, emissorId);
    if (original?.integracao_id) {
      const row = await linhaDaOrgPorId(orgId, original.integracao_id);
      if (!row) {
        throw new EmpresaSemFaturacaoError(
          'A integração de faturação que emitiu o documento original já não existe.'
        );
      }
      const c = configDaLinha(row);
      return {
        provider: c.provider,
        cfg: { apiKey: c.apiKey, settings: c.settings, orgId, integracaoId: c.integracaoId },
        orgId,
        integracaoId: c.integracaoId,
        original,
      };
    }
    // Sem original identificável: nunca se pede escolha ao utilizador (a NC e o recibo seguem a fatura).
    // Tenta-se o fornecedor do último documento fiscal do mesmo contrato, reserva ou cobrança.
  }

  if (!emissorId) throw await erroEmpresaSemFaturacao(orgId, null);
  const linhas = await integracoesDaEmpresa(orgId, emissorId);
  const segueFatura = payload.tipo === 'NC' || payload.tipo === 'RC';
  if (segueFatura && !payload.integracao_id) {
    const ultima = await ultimaIntegracaoUsada(orgId, payload);
    const row = ultima ? linhas.find((l) => l.id === ultima) : undefined;
    if (row) {
      const c = configDaLinha(row);
      return {
        provider: c.provider,
        cfg: { apiKey: c.apiKey, settings: c.settings, orgId, integracaoId: c.integracaoId },
        orgId,
        integracaoId: c.integracaoId,
        original: null,
      };
    }
  }
  const escolha = escolherIntegracao(
    paraEscolha(linhas.filter((l) => l.ativo)),
    payload.tipo as TipoDoc,
    payload.integracao_id
  );
  if (!escolha.ok) {
    if (escolha.codigo === 'sem_integracao') throw await erroEmpresaSemFaturacao(orgId, emissorId);
    if (segueFatura && escolha.codigo === 'escolha_obrigatoria') {
      throw new EscolhaFornecedorError(
        'Não foi possível saber em que fornecedor foi emitida a fatura original. Indique o número da fatura original, tal como está no documento, e tente de novo.'
      );
    }
    throw new EscolhaFornecedorError(escolha.erro);
  }
  const row = linhas.find((l) => l.id === escolha.integracaoId)!;
  const c = configDaLinha(row);
  return {
    provider: c.provider,
    cfg: { apiKey: c.apiKey, settings: c.settings, orgId, integracaoId: c.integracaoId },
    orgId,
    integracaoId: c.integracaoId,
    original: null,
  };
}

function pickAdapter(provider: string): FaturacaoProvider {
  const adapter = PROVIDERS[provider];
  if (!adapter) throw new Error(`Provider de faturação desconhecido: ${provider}`);
  return adapter;
}

/** Total do documento no provider e o que já se creditou contra ele; null se o provider não consulta. */
async function saldoNoProvider(
  adapter: FaturacaoProvider,
  cfg: ProviderConfig,
  orgId: string,
  original: FaturaOriginal
) {
  if (!adapter.consultar) return null;
  const doc = await adapter.consultar(
    {
      doctype: original.provider_doctype ?? '',
      serie: original.serie ?? '',
      docnum: original.provider_docnum ?? '',
    },
    cfg
  );
  // Ligadas por id, e as antigas (sem ligação) da mesma cobrança; o filtro fino é do módulo puro.
  const porCobranca = original.cobranca_id
    ? `,and(documento_referencia_id.is.null,cobranca_id.eq.${original.cobranca_id})`
    : '';
  const { data, error } = await serviceClient()
    .from('invoices')
    .select('documento_referencia_id, cobranca_id, total')
    .eq('org_id', orgId)
    .eq('tipo', 'NC')
    .eq('status', 'emitida')
    .or(`documento_referencia_id.eq.${original.id}${porCobranca}`);
  if (error) throw new Error(`Falha a ler as notas de crédito já emitidas: ${error.message}`);
  const ncsEmitidas = ncsContraOriginal(original, (data ?? []) as NcParaSoma[]);
  const totalDocumento = round2(doc.grossTotal);
  return {
    doc,
    ncsEmitidas: round2(ncsEmitidas.reduce((a, b) => a + b, 0)),
    // Fatura anulada na KeyInvoice: já não há nada a creditar.
    saldo: doc.voided ? 0 : saldoCreditavel({ totalDocumento, ncsEmitidas }),
  };
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ success: false, error: 'Método não suportado' }, 405);

  let payload: Body;
  try {
    payload = await req.json();
  } catch {
    return json({ success: false, error: 'Body inválido (JSON esperado)' });
  }

  // ── health ──
  if (payload.action === 'health') {
    try {
      let provider: string;
      let cfg: ProviderConfig;
      if (payload.apiKey) {
        // teste direto com credenciais fornecidas (antes de gravar na app)
        provider = String(payload.provider || DEFAULT_PROVIDER).toLowerCase();
        cfg = {
          apiKey: payload.apiKey ?? null,
          settings: { provider, ...(payload.settings ?? {}) },
        };
      } else if (payload.integracao_id) {
        // Testa a integração concreta do diálogo: com várias do mesmo fornecedor na org,
        // filtrar só pelo fornecedor deixava de identificar uma linha.
        const orgId = await resolverOrgId(req, payload.org_id);
        const row = await linhaDaOrgPorId(orgId ?? '', payload.integracao_id);
        if (!row) throw new Error('Integração não encontrada nesta organização.');
        const c = configDaLinha(row);
        provider = c.provider;
        cfg = { apiKey: c.apiKey, settings: c.settings, orgId, integracaoId: c.integracaoId };
      } else if (payload.provider) {
        // testa a linha JÁ GRAVADA desse provider especificamente — pode não
        // ser a integração ativa (ex.: a testar o Primavera enquanto o
        // KeyInvoice continua em produção).
        // Com mais de uma integração do mesmo provider (uma por empresa), a
        // empresa diz qual se testa; sem ela o maybeSingle rebentava.
        ({ provider, cfg } = await getOrgConfig(
          req,
          payload.org_id,
          payload.provider,
          payload.emissor_id ?? null
        ));
      } else {
        ({ provider, cfg } = await getOrgConfig(req, payload.org_id));
      }
      await pickAdapter(provider).health(cfg);
      return json({ ok: true, provider });
    } catch (e) {
      console.error('[faturacao-emitir] health falhou:', (e as Error).message);
      return json({ ok: false, error: (e as Error).message });
    }
  }

  // ── opcoes (fornecedores possíveis para um documento novo) ──
  // Nunca devolve chaves nem settings: só o que o seletor do ecrã precisa.
  if (payload.action === 'opcoes') {
    try {
      const tipo = (payload.tipo ?? 'FT') as TipoDoc;
      const orgId = await resolverOrgId(req, payload.org_id);
      if (!orgId)
        return json({ success: false, error: 'Não foi possível determinar a organização.' });
      const emissorId = await resolverEmissorId(payload);
      // Sem emissor_id na resposta: vem do contrato/reserva sem filtro de org.
      if (!emissorId) return json({ success: true, opcoes: montarOpcoes([], tipo, null) });
      const linhas = await integracoesDaEmpresa(orgId, emissorId);
      const ultima = await ultimaIntegracaoUsada(orgId, payload);
      return json({ success: true, opcoes: montarOpcoes(paraEscolha(linhas), tipo, ultima) });
    } catch (e) {
      console.error('[faturacao-emitir] opcoes falhou:', (e as Error).message);
      return json({ success: false, error: (e as Error).message });
    }
  }

  // ── preflight ──
  // Responde "esta org consegue emitir Recibos?" ANTES de se criar um acordo.
  // Falhar aqui custa um diálogo de erro; falhar depois de receber dinheiro
  // custa um problema contabilístico.
  if (payload.action === 'preflight') {
    try {
      const emissorId = await resolverEmissorId(payload);
      const { provider, cfg } = await getOrgConfig(req, payload.org_id, undefined, emissorId);
      const adapter = pickAdapter(provider);
      const rcConfigurado = adapter.hasDoctype('RC', cfg);

      if (!rcConfigurado) {
        return json({
          ok: false,
          provider,
          rc_configurado: false,
          error:
            'O documento "Recibo" não está configurado. Sem ele, os pagamentos das ' +
            'parcelas não podem ser registados legalmente.',
        });
      }

      await adapter.health(cfg);
      return json({ ok: true, provider, rc_configurado: true });
    } catch (e) {
      console.error('[faturacao-emitir] preflight falhou:', (e as Error).message);
      return json({ ok: false, rc_configurado: false, error: (e as Error).message });
    }
  }

  // ── void_receipt (anula um Recibo já emitido no provider) ──
  // Chamado a partir da anulação interna de um recibo (recibos.estado →
  // 'anulado') — sem isto, a liquidação real no KeyInvoice nunca é revertida
  // e a fatura original fica com "saldo pendente" errado lá (achado ao
  // testar manualmente, 30/07/2026).
  if (payload.action === 'void_receipt') {
    try {
      if (!payload.provider_docnum) {
        return json({ success: false, error: 'void_receipt: provider_docnum obrigatório' });
      }
      const { provider, cfg } = await getConfigDoDocumento(req, payload, {
        provider_docnum: payload.provider_docnum,
        serie: payload.serie,
      });
      await pickAdapter(provider).voidReceipt(
        { docnum: payload.provider_docnum, docseries: payload.serie },
        cfg
      );
      return json({ success: true });
    } catch (e) {
      console.error('[faturacao-emitir] void_receipt falhou:', (e as Error).message, {
        provider_docnum: payload.provider_docnum ?? null,
      });
      return json({ success: false, error: (e as Error).message });
    }
  }

  // ── void_document (anula uma Nota de Crédito já emitida no provider) ──
  // Antes, anular a NC no WeGest deixava-a ativa na KeyInvoice (22/12/2026). A API
  // da KeyInvoice não anula NC: emite-se uma Nota de Débito do mesmo valor, ligada
  // a ela (adapter.voidDocument). O documento vem sempre da tabela invoices
  // (filtrada pela org do chamador), nunca de números enviados pelo ecrã. Só NC.
  if (payload.action === 'void_document') {
    // Trinco em invoices.erro_msg: dois pedidos à mesma NC não emitem duas ND.
    let trinco: {
      invoiceId: string;
      orgId: string;
      marca: string;
      anterior: string | null;
    } | null = null;
    try {
      const motivo = (payload.motivo ?? '').trim();
      if (!payload.invoice_id) {
        return json({ success: false, error: 'void_document: invoice_id obrigatório' });
      }
      if (motivo.length < 3) {
        return json({ success: false, error: 'Indique o motivo da anulação.' });
      }
      const orgId = await resolverOrgId(req, payload.org_id);
      if (!orgId) return json({ success: false, error: 'Organização não identificada.' });
      const { data: inv, error: invErr } = await serviceClient()
        .from('invoices')
        .select('id, tipo, status, erro_msg, observacoes, raw_response')
        .eq('id', payload.invoice_id)
        .eq('org_id', orgId)
        .maybeSingle();
      if (invErr) throw new Error(`Falha a ler o documento: ${invErr.message}`);
      if (!inv)
        return json({ success: false, error: 'Documento não encontrado nesta organização.' });
      if (inv.tipo !== 'NC') {
        return json({ success: false, error: 'Só é possível anular notas de crédito por aqui.' });
      }
      if (inv.status === 'anulada') {
        return json({
          success: true,
          ja_anulada: true,
          nota_debito: notaDebitoDaAnulacao(inv.raw_response),
        });
      }
      if (inv.status !== 'emitida') {
        return json({
          success: false,
          error: 'Esta nota de crédito não está emitida no programa de faturação.',
        });
      }
      const livre = podeIniciarAnulacao(inv.erro_msg, new Date());
      if (!livre.pode) return json({ success: false, error: livre.erro });

      const { provider, cfg, documento } = await getConfigDoDocumento(req, payload, {});
      if (!documento.provider_doctype || !documento.provider_docnum) {
        return json({
          success: false,
          error: 'O documento não tem número no programa de faturação.',
        });
      }
      const adapter = pickAdapter(provider);
      if (!adapter.voidDocument) {
        return json({
          success: false,
          error: 'Este programa de faturação não permite anular por aqui. Anule o documento lá.',
        });
      }

      // Compare-and-swap: só avança quem trocar o erro_msg que leu pela sua marca.
      const marca = marcaAnulacao('em_curso', new Date());
      let claim = serviceClient()
        .from('invoices')
        .update({ erro_msg: marca })
        .eq('id', inv.id)
        .eq('org_id', orgId)
        .eq('status', 'emitida');
      claim =
        inv.erro_msg == null ? claim.is('erro_msg', null) : claim.eq('erro_msg', inv.erro_msg);
      const { data: ganho, error: claimErr } = await claim.select('id').maybeSingle();
      if (claimErr) throw new Error(`Falha a reservar a anulação: ${claimErr.message}`);
      if (!ganho) {
        const { data: agora } = await serviceClient()
          .from('invoices')
          .select('status, raw_response')
          .eq('id', inv.id)
          .eq('org_id', orgId)
          .maybeSingle();
        if (agora?.status === 'anulada') {
          return json({
            success: true,
            ja_anulada: true,
            nota_debito: notaDebitoDaAnulacao(agora.raw_response),
          });
        }
        return json({
          success: false,
          error:
            'Esta nota de crédito já está a ser anulada. Aguarde um momento e atualize a página.',
        });
      }
      trinco = {
        invoiceId: inv.id,
        orgId,
        marca,
        anterior: eMarcaAnulacao(inv.erro_msg) ? null : (inv.erro_msg ?? null),
      };

      const nd = await adapter.voidDocument(
        {
          doctype: documento.provider_doctype,
          docnum: documento.provider_docnum,
          docseries: documento.serie ?? undefined,
          motivo,
        },
        cfg
      );

      // A ND existe: daqui em diante a NC fica anulada, aconteça o que acontecer.
      const anulacao = {
        nota_debito: {
          doctype: nd.doctype,
          serie: nd.serie,
          docnum: nd.docnum,
          numero: nd.numero,
          total: nd.total,
          ja_existia: nd.jaExistia,
        },
        total_nc: nd.totalOriginal,
        motivo,
        em: new Date().toISOString(),
      };
      const rawAnterior =
        inv.raw_response && typeof inv.raw_response === 'object' && !Array.isArray(inv.raw_response)
          ? (inv.raw_response as Record<string, unknown>)
          : { original: inv.raw_response ?? null };
      const nota = `Anulada pela Nota de Débito ${nd.numero}: ${motivo}`;
      const { error: updErr } = await serviceClient()
        .from('invoices')
        .update({
          status: 'anulada',
          erro_msg: null,
          raw_response: { ...rawAnterior, anulacao },
          observacoes: inv.observacoes ? `${inv.observacoes} | ${nota}` : nota,
        })
        .eq('id', inv.id)
        .eq('org_id', orgId);
      trinco = null;
      if (updErr) {
        // Fica a marca "em curso": ao repetir, o WeGest encontra esta ND e termina.
        console.error(
          '[faturacao-emitir] Nota de Débito emitida mas invoices não atualizada:',
          updErr.message,
          { invoice_id: inv.id, nota_debito: nd.numero }
        );
      }
      return json({
        success: true,
        nota_debito: nd.numero,
        total: nd.total,
        total_original: nd.totalOriginal,
        ja_existia: nd.jaExistia,
        ...(totalNotaDebitoBate(nd.totalOriginal, nd.total)
          ? {}
          : {
              aviso:
                `A Nota de Débito ${nd.numero} saiu com ${nd.total} € e a nota de crédito tinha ` +
                `${nd.totalOriginal} €. Confirme na KeyInvoice.`,
            }),
      });
    } catch (e) {
      const ambiguo = e instanceof EmissaoAmbiguaError;
      if (trinco) {
        // Duvidoso: espera antes de deixar repetir (a ND pode estar a ser criada).
        // Recusa clara: nada foi criado, liberta já.
        const { error: relErr } = await serviceClient()
          .from('invoices')
          .update({
            erro_msg: ambiguo ? marcaAnulacao('por_confirmar', new Date()) : trinco.anterior,
          })
          .eq('id', trinco.invoiceId)
          .eq('org_id', trinco.orgId)
          .eq('erro_msg', trinco.marca);
        if (relErr) {
          console.error('[faturacao-emitir] falha a libertar a anulação:', relErr.message, {
            invoice_id: trinco.invoiceId,
          });
        }
      }
      console.error('[faturacao-emitir] void_document falhou:', (e as Error).message, {
        invoice_id: payload.invoice_id ?? null,
        ambiguo,
      });
      return json({
        success: false,
        error: ambiguo
          ? 'A KeyInvoice não confirmou se a Nota de Débito ficou criada. Tente de novo daqui a ' +
            '2 minutos: o WeGest verifica primeiro e não cria uma segunda.'
          : (e as Error).message,
      });
    }
  }

  // ── void_invoice (anula uma fatura FT/FR já emitida no provider, sem NC) ──
  // O "Anular faturação" só anulava dentro do WeGest e a fatura continuava válida na
  // KeyInvoice e na AT (23/12/2026). Primeiro anula-se lá; se recusar, nada muda no
  // WeGest. O documento vem sempre da tabela invoices, filtrada pela org do chamador.
  // A KeyInvoice só anula faturas do próprio dia: as outras respondem so_nota_credito
  // sem nada ser pedido lá, e o ecrã segue por nota de crédito.
  if (payload.action === 'void_invoice') {
    try {
      const motivo = (payload.motivo ?? '').trim();
      if (!payload.invoice_id && !payload.cobranca_id) {
        return json({ success: false, error: 'void_invoice: invoice_id ou cobranca_id obrigatório' });
      }
      if (motivo.length < 3) {
        return json({ success: false, error: 'Indique o motivo da anulação.' });
      }
      const orgId = await resolverOrgId(req, payload.org_id);
      if (!orgId) return json({ success: false, error: 'Organização não identificada.' });

      const colunas = 'id, tipo, status, numero, cobranca_id, observacoes, raw_response';
      let inv: {
        id: string;
        tipo: string;
        status: string;
        numero: string | null;
        cobranca_id: string | null;
        observacoes: string | null;
        raw_response: unknown;
      } | null = null;
      if (payload.invoice_id) {
        const { data, error } = await serviceClient()
          .from('invoices')
          .select(colunas)
          .eq('id', payload.invoice_id)
          .eq('org_id', orgId)
          .maybeSingle();
        if (error) throw new Error(`Falha a ler a fatura: ${error.message}`);
        if (data && data.tipo !== 'FT' && data.tipo !== 'FR') {
          return json({ success: false, error: 'Só é possível anular faturas por aqui.' });
        }
        inv = data;
      } else {
        const { data: cob, error: cobErr } = await serviceClient()
          .from('contrato_cobrancas')
          .select('id, documento_externo_ref')
          .eq('id', payload.cobranca_id!)
          .eq('org_id', orgId)
          .maybeSingle();
        if (cobErr) throw new Error(`Falha a ler a cobrança: ${cobErr.message}`);
        if (!cob) return json({ success: false, error: 'Cobrança não encontrada nesta organização.' });
        const { data: faturas, error: ftErr } = await serviceClient()
          .from('invoices')
          .select(colunas)
          .eq('org_id', orgId)
          .eq('cobranca_id', cob.id)
          .in('tipo', ['FT', 'FR']);
        if (ftErr) throw new Error(`Falha a ler as faturas: ${ftErr.message}`);
        const escolha = escolherFaturaDaCobranca(faturas ?? [], cob.documento_externo_ref);
        if (escolha.tipo === 'varias') {
          return json({
            success: false,
            error:
              `Esta cobrança tem mais de uma fatura emitida (${escolha.numeros.join(', ')}). ` +
              'Anule-as na KeyInvoice.',
          });
        }
        inv = escolha.tipo === 'nenhuma' ? null : escolha.fatura;
      }
      if (!inv) {
        return json({ success: false, sem_fatura: true, error: 'Fatura não encontrada no WeGest.' });
      }
      const numero = inv.numero ?? 'sem número';
      if (inv.status === 'anulada') return json({ success: true, ja_anulada: true, numero });
      if (inv.status !== 'emitida') {
        return json({
          success: false,
          error: `A fatura ${numero} não está emitida no programa de faturação.`,
        });
      }

      // A KeyInvoice anula uma fatura com NC parcial e deixa a NC órfã: recusa-se aqui.
      const porCobranca = inv.cobranca_id
        ? `,and(documento_referencia_id.is.null,cobranca_id.eq.${inv.cobranca_id})`
        : '';
      const { data: ncs, error: ncErr } = await serviceClient()
        .from('invoices')
        .select('numero, status, documento_referencia_id, cobranca_id')
        .eq('org_id', orgId)
        .eq('tipo', 'NC')
        .in('status', ['emitida', 'anulada'])
        .or(`documento_referencia_id.eq.${inv.id}${porCobranca}`);
      if (ncErr) throw new Error(`Falha a ler as notas de crédito: ${ncErr.message}`);
      const ligadas = notasCreditoDaFatura(inv, ncs ?? []);
      if (ligadas.length > 0) {
        return json({
          success: false,
          com_notas_credito: true,
          numero,
          error: mensagemFaturaComNotaCredito(numero, ligadas),
        });
      }

      const { provider, cfg, documento } = await getConfigDoDocumento(
        req,
        { ...payload, invoice_id: inv.id },
        {}
      );
      if (!documento.provider_doctype || !documento.provider_docnum) {
        return json({
          success: false,
          error: `A fatura ${numero} não tem número no programa de faturação.`,
        });
      }
      const adapter = pickAdapter(provider);
      if (!adapter.voidInvoice) {
        return json({
          success: false,
          error: 'Este programa de faturação não permite anular por aqui. Anule o documento lá.',
        });
      }

      const rawAnterior =
        inv.raw_response && typeof inv.raw_response === 'object' && !Array.isArray(inv.raw_response)
          ? (inv.raw_response as Record<string, unknown>)
          : { original: inv.raw_response ?? null };
      const ncAnterior = (rawAnterior.anulacao as { nota_credito_keyinvoice?: string } | undefined)
        ?.nota_credito_keyinvoice;
      if (ncAnterior) {
        return json({
          success: false,
          nota_credito_keyinvoice: ncAnterior,
          numero,
          error: mensagemNotaCreditoEmVezDeAnular(numero, ncAnterior),
        });
      }

      let resultado: { jaAnulada: boolean; notaCredito?: string };
      try {
        resultado = await adapter.voidInvoice(
          {
            doctype: documento.provider_doctype,
            docnum: documento.provider_docnum,
            docseries: documento.serie ?? undefined,
            motivo,
          },
          cfg
        );
      } catch (e) {
        if (e instanceof FaturaSoPorNotaCreditoError) {
          return json({ success: false, so_nota_credito: true, numero, error: e.message });
        }
        throw e;
      }
      const { jaAnulada, notaCredito } = resultado;

      if (notaCredito) {
        // A KeyInvoice emitiu uma NC pelo total em vez de anular: a fatura continua
        // emitida. Fica registada aqui para não se pedir outra anulação nem outra NC.
        const notaNc = `A KeyInvoice emitiu a nota de crédito ${notaCredito} em vez de anular: ${motivo}`;
        const { error: ncUpdErr } = await serviceClient()
          .from('invoices')
          .update({
            raw_response: {
              ...rawAnterior,
              anulacao: { motivo, em: new Date().toISOString(), nota_credito_keyinvoice: notaCredito },
            },
            observacoes: inv.observacoes ? `${inv.observacoes} | ${notaNc}` : notaNc,
          })
          .eq('id', inv.id)
          .eq('org_id', orgId)
          .eq('status', 'emitida');
        console.error('[faturacao-emitir] void_invoice: KeyInvoice emitiu NC em vez de anular', {
          invoice_id: inv.id,
          nota_credito: notaCredito,
          registo: ncUpdErr?.message ?? 'ok',
        });
        return json({
          success: false,
          nota_credito_keyinvoice: notaCredito,
          numero,
          error: mensagemNotaCreditoEmVezDeAnular(numero, notaCredito),
        });
      }

      const nota = `Anulada no programa de faturação: ${motivo}`;
      const { error: updErr } = await serviceClient()
        .from('invoices')
        .update({
          status: 'anulada',
          raw_response: {
            ...rawAnterior,
            anulacao: { motivo, em: new Date().toISOString(), ja_estava_anulada: jaAnulada },
          },
          observacoes: inv.observacoes ? `${inv.observacoes} | ${nota}` : nota,
        })
        .eq('id', inv.id)
        .eq('org_id', orgId)
        .eq('status', 'emitida');
      if (updErr) {
        console.error('[faturacao-emitir] fatura anulada mas invoices não atualizada:', updErr.message, {
          invoice_id: inv.id,
        });
        return json({
          success: false,
          anulada_no_provider: true,
          numero,
          error:
            `A fatura ${numero} foi anulada na KeyInvoice, mas o WeGest não conseguiu registar. ` +
            'Tente de novo: não volta a anular.',
        });
      }
      return json({ success: true, numero, ja_anulada: jaAnulada });
    } catch (e) {
      const ambiguo = e instanceof EmissaoAmbiguaError;
      console.error('[faturacao-emitir] void_invoice falhou:', (e as Error).message, {
        invoice_id: payload.invoice_id ?? null,
        cobranca_id: payload.cobranca_id ?? null,
        ambiguo,
      });
      return json({
        success: false,
        error: ambiguo
          ? 'A KeyInvoice não confirmou se a fatura ficou anulada. Tente de novo: o WeGest ' +
            'verifica primeiro e não anula duas vezes.'
          : (e as Error).message,
      });
    }
  }

  // ── consultar_documento (só leitura: total na KeyInvoice e NC já emitidas) ──
  // Não grava em failed_jobs: é uma pergunta do ecrã, não uma emissão.
  if (payload.action === 'consultar_documento') {
    try {
      if (!payload.documento_referencia) {
        return json({
          success: false,
          error: 'consultar_documento: documento_referencia obrigatório',
        });
      }
      const emissorId = await resolverEmissorId(payload);
      const { provider, cfg, orgId, original } = await configParaEmitir(
        req,
        { ...payload, tipo: 'NC' },
        emissorId
      );
      if (!original) {
        return json({
          success: false,
          error: `Documento "${payload.documento_referencia}" não encontrado nesta organização.`,
        });
      }
      const r = await saldoNoProvider(pickAdapter(provider), cfg, orgId, original);
      if (!r) return json({ success: true, suportado: false });
      return json({
        success: true,
        totalProvider: r.doc.grossTotal,
        totalWegest: original.total,
        ncsEmitidas: r.ncsEmitidas,
        saldoCreditavel: r.saldo,
        voided: r.doc.voided,
      });
    } catch (e) {
      console.error('[faturacao-emitir] consultar_documento falhou:', (e as Error).message, {
        documento_referencia: payload.documento_referencia ?? null,
      });
      return json({ success: false, error: (e as Error).message });
    }
  }

  // ── pdf (base64 on-demand) ──
  if (payload.action === 'pdf') {
    try {
      if (!payload.invoice_id && (!payload.provider_doctype || !payload.provider_docnum)) {
        return json({
          success: false,
          error: 'pdf: invoice_id, ou provider_doctype e provider_docnum, obrigatórios',
        });
      }
      const { provider, cfg, documento } = await getConfigDoDocumento(req, payload, {
        provider_doctype: payload.provider_doctype,
        provider_docnum: payload.provider_docnum,
        serie: payload.serie,
        anulacao: payload.anulacao === true,
      });
      if (!documento.provider_doctype || !documento.provider_docnum) {
        return json({ success: false, error: 'pdf: o documento não tem número no fornecedor.' });
      }
      const base64 = await pickAdapter(provider).pdf(
        {
          doctype: documento.provider_doctype,
          docnum: documento.provider_docnum,
          serie: documento.serie ?? undefined,
          signed: payload.signed ?? undefined,
        },
        cfg
      );
      return json({ success: true, base64, anulacao: payload.anulacao === true });
    } catch (e) {
      console.error('[faturacao-emitir] pdf falhou:', (e as Error).message, {
        provider_doctype: payload.provider_doctype ?? null,
        provider_docnum: payload.provider_docnum ?? null,
        invoice_id: payload.invoice_id ?? null,
      });
      return json({ success: false, error: (e as Error).message });
    }
  }

  // ── emit ──
  if (!payload?.tipo || !['FT', 'FR', 'NC', 'RC'].includes(payload.tipo)) {
    return json({ success: false, error: 'tipo inválido (FT|FR|NC|RC)', classe: 'known_failed' });
  }
  if (!payload.itens?.length) {
    return json({ success: false, error: 'Sem itens para faturar', classe: 'known_failed' });
  }
  if ((payload.tipo === 'NC' || payload.tipo === 'RC') && !payload.documento_referencia) {
    return json({
      success: false,
      error: `${payload.tipo === 'RC' ? 'Recibo' : 'Nota de Crédito'} exige documento_referencia`,
      classe: 'known_failed',
    });
  }

  // Recusa sem registo em failed_jobs: nada foi tentado, e o alerta original já lá está.
  if (verificarEmissaoIncerta(payload.tipo, payload.cobranca_id)) {
    const recusa = await recusaPorFalhaIncerta(req, payload);
    if (recusa) return json({ success: false, error: recusa, classe: 'known_failed' });
  }

  let docEmitido = false;
  // O que já se sabia quando a emissão falhou — vai para o registo da falha.
  const contexto: { provider?: string; integracaoId?: string | null; emissorId?: string | null } =
    {};
  try {
    const emissorId = await resolverEmissorId(payload);
    contexto.emissorId = emissorId;
    const { provider, cfg, orgId, integracaoId, original } = await configParaEmitir(
      req,
      payload,
      emissorId
    );
    contexto.provider = provider;
    contexto.integracaoId = integracaoId;
    const adapter = pickAdapter(provider);

    // Worker (service role) grava com service role e org_id explícito — o trigger
    // set_invoice_org_id não consegue resolver a org sem sessão de utilizador.
    // Resolvido AQUI (não só mais abaixo) porque o Recibo precisa do mesmo
    // cliente já para a consulta a `invoices` antes de sequer chamar o adapter.
    const isServiceRole = isServiceRoleRequest(req);
    const supabase = isServiceRole
      ? createClient(env('SUPABASE_URL') ?? '', env('SUPABASE_SERVICE_ROLE_KEY') ?? '')
      : callerClient(req);

    // NC: nunca acima do que o documento vale na KeyInvoice, e nunca sem se saber qual é a fatura.
    // O diálogo reconsulta no clique, antes de gravar; isso reduz (não elimina) a janela de corrida.
    if (payload.tipo === 'NC') {
      if (!original) {
        return json({
          success: false,
          error:
            'Não foi possível identificar a fatura de origem desta nota de crédito; nada foi emitido.',
          classe: 'known_failed',
        });
      }
      let recusa = '';
      try {
        const r = await saldoNoProvider(adapter, cfg, orgId, original);
        if (r?.doc.voided) {
          recusa = 'A fatura está anulada na KeyInvoice; nada foi emitido.';
        } else if (r) {
          recusa = recusaNotaCredito({ pedido: totalComIva(payload.itens), saldo: r.saldo }) ?? '';
        }
      } catch (e) {
        console.error('[faturacao-emitir] teto da NC: consulta falhou:', (e as Error).message);
        recusa =
          'Não foi possível confirmar o total da fatura na KeyInvoice; nada foi emitido. Tente de novo.';
      }
      if (recusa) return json({ success: false, error: recusa, classe: 'known_failed' });
    }

    // Recibo (RC): a KeyInvoice não usa "tipo de documento" próprio para
    // insertReceipt — referencia o documento ORIGINAL (FT/FR) por
    // DocType+DocSeries+DocNum. O chamador só manda `documento_referencia`
    // (o nº legal, ex. "4 4/90"); resolvemos aqui os 3 campos a partir do
    // nosso próprio espelho local (`invoices`), para nenhum chamador (cliente
    // web, worker) ter de conhecer o formato interno do provider.
    let documentoOriginal: EmitInput['documentoOriginal'];
    if (payload.tipo === 'RC') {
      const { data: original, error: originalErr } = await supabase
        .from('invoices')
        .select('provider_doctype, serie, provider_docnum')
        .eq('numero', payload.documento_referencia)
        .eq('cobranca_id', payload.cobranca_id ?? '')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (originalErr) throw originalErr;
      if (!original?.provider_doctype || !original?.provider_docnum) {
        return json({
          success: false,
          error: `Documento original "${payload.documento_referencia}" não encontrado — não é possível emitir o Recibo.`,
          classe: 'known_failed',
        });
      }
      documentoOriginal = {
        doctype: original.provider_doctype,
        serie: original.serie ?? '',
        docnum: original.provider_docnum,
      };
    }

    const emitInput: EmitInput = {
      tipo: payload.tipo,
      cliente: payload.cliente ?? ({} as Cliente),
      itens: payload.itens,
      observacoes: payload.observacoes,
      referencia_externa: payload.referencia_externa,
      documento_referencia: payload.documento_referencia,
      documentoOriginal,
      cobrancaId: payload.cobranca_id,
    };
    const doc = await adapter.emit(emitInput, cfg);
    // A partir daqui o documento fiscal JÁ EXISTE no provider — qualquer falha
    // seguinte (gravar o espelho local, etc.) nunca pode ser 'known_failed'.
    docEmitido = true;

    // Grava-se o total que o provider emitiu, quando o devolve: é esse o do documento fiscal.
    const total = doc.total ?? totalComIva(payload.itens);
    // Compara com o que o fornecedor emite por linha (arredondado), não com a soma exata:
    // a 4 67/171 (31 portagens, 25-11-2026) saiu certa e avisava 6 cêntimos de diferença.
    // Só o adapter da KeyInvoice aplica precos_com_iva; os outros mandam sempre sem IVA.
    const precosComIva =
      provider === 'keyinvoice' &&
      (cfg.settings as Record<string, unknown> | null)?.precos_com_iva === true;
    const avisoTotal = avisoTotalDivergente(
      totalEsperado(payload.itens, precosComIva),
      doc.total,
      doc.numero || doc.docnum
    );
    if (avisoTotal) {
      console.error('[faturacao-emitir] total emitido diverge do pedido:', avisoTotal, {
        contrato_id: payload.contrato_id ?? null,
        cobranca_id: payload.cobranca_id ?? null,
        integracao_id: integracaoId,
      });
    }

    const cliente = payload.cliente ?? ({} as Cliente);

    const { data: invoice, error: dbErr } = await supabase
      .from('invoices')
      .insert({
        ...(isServiceRole && orgId ? { org_id: orgId } : {}),
        contrato_id: payload.contrato_id ?? null,
        cobranca_id: payload.cobranca_id ?? null,
        tipo: payload.tipo,
        provider,
        integracao_id: integracaoId,
        ...(payload.tipo === 'NC' && original ? { documento_referencia_id: original.id } : {}),
        provider_doctype: doc.doctype,
        provider_docnum: doc.docnum || null,
        serie: doc.serie || null,
        numero: doc.numero || doc.docnum || null,
        data_emissao: new Date().toISOString().slice(0, 10),
        total: round2(total),
        cliente_nif: (cliente.nif || '').trim() || null,
        referencia_externa: payload.referencia_externa ?? null,
        observacoes: payload.observacoes ?? null,
        status: 'emitida',
        raw_response: doc.raw,
      })
      .select()
      .single();

    const providerMeta = {
      DocType: doc.doctype,
      DocSeries: doc.serie,
      DocNum: doc.docnum,
      FullDocNumber: doc.numero,
      total,
    };

    if (dbErr) {
      const avisoDb = `Documento emitido (${doc.numero || doc.docnum}) mas falhou gravar localmente: ${dbErr.message}`;
      return json({
        success: true,
        warning: [avisoDb, avisoTotal].filter(Boolean).join(' '),
        // O documento existe no provider mas não no espelho local: o chamador tem de o dizer alto.
        localGravado: false,
        provider: providerMeta,
      });
    }

    return json({
      success: true,
      invoice,
      localGravado: true,
      provider: providerMeta,
      ...(avisoTotal ? { warning: avisoTotal } : {}),
    });
  } catch (e) {
    // known_failed = provado que nada foi criado (o provider respondeu e
    //   recusou, ou a falha ocorreu antes de sequer tentar criar) — seguro
    //   reagendar.
    // unknown = não se sabe se foi criado (falha de transporte durante a
    //   criação, OU falha DEPOIS de o adapter confirmar sucesso) — nunca
    //   reemitir sem reconciliar primeiro; o risco é um SEGUNDO documento
    //   fiscal legal sobre o mesmo pagamento.
    const ambiguo = docEmitido || e instanceof EmissaoAmbiguaError;
    const classe = ambiguo ? 'unknown' : 'known_failed';
    const erro = (e as Error).message;
    // O provider responde 200 com o erro no corpo e nós também. Sem log nem
    // registo, 25 emissões da Dasp Rent Sul falharam em 09/2026 sem ninguém saber porquê.
    console.error(`[faturacao-emitir] emit ${payload.tipo} falhou (${classe}):`, erro, {
      contrato_id: payload.contrato_id ?? null,
      cobranca_id: payload.cobranca_id ?? null,
      provider: contexto.provider ?? null,
      emissor_id: contexto.emissorId ?? null,
    });
    // Escolha inválida do utilizador não é falha do fornecedor: não alerta os admins.
    if (!(e instanceof EscolhaFornecedorError)) {
      await registarFalhaEmissao(
        linhaDeFalhaEmissao({
          orgId: await resolverOrgId(req, payload.org_id),
          pedido: payload,
          erro,
          classe,
          ...contexto,
        })
      );
    }
    return json({ success: false, error: erro, classe });
  }
});
