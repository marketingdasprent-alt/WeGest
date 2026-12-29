// Dados de exemplo para os testes da Faturação. Nomes e números inventados.
import type { MovimentoRaw } from '../faturacao';
import type { NotaCreditoResumo } from './consolidarAnulamentos';
import type { DocumentoFiscal } from './documentosFiscais';

export function movimento(over: Partial<MovimentoRaw> = {}): MovimentoRaw {
  return {
    id: 'm1',
    data_movimento: '2026-12-10',
    created_at: '2026-12-10T10:00:00Z',
    tipo: 'debito',
    valor: 100,
    origem: 'cobranca',
    descricao: 'Factura de aluguer',
    primavera_ref: null,
    sincronizado_primavera: null,
    contrato_id: 'k1',
    cobranca_id: 'c1',
    recibo_id: null,
    nota_credito_id: null,
    entidade_id: 'e1',
    created_by: 'u1',
    entidade: { id: 'e1', nome: 'Cliente Exemplo', codigo: 1 },
    cobranca: { id: 'c1', documento_externo_ref: 'FT 1/10', estado: 'emitida', valor_total: 100 },
    recibo: null,
    contrato: { id: 'k1', codigo: 12, regime: null, estacao_entrega_id: null },
    notaCredito: null,
    ...over,
  };
}

/** Movimento de uma nota de crédito: emissão ou, com `estorno`, a anulação dela. */
export function movimentoNota(over: Partial<MovimentoRaw> = {}, estorno = false): MovimentoRaw {
  return movimento({
    id: estorno ? 'm3' : 'm2',
    created_at: estorno ? '2026-12-12T10:00:00Z' : '2026-12-11T10:00:00Z',
    tipo: estorno ? 'debito' : 'credito',
    origem: 'nota_credito',
    descricao: estorno ? 'Estorno de nota de crédito anulada' : 'Nota de crédito Nº 7',
    nota_credito_id: 'n1',
    notaCredito: {
      id: 'n1',
      codigo: 7,
      documento_externo_ref: 'NC 1/7',
      estado: estorno ? 'anulado' : 'ativo',
    },
    ...over,
  });
}

export function nota(over: Partial<NotaCreditoResumo> = {}): NotaCreditoResumo {
  return {
    id: 'n1',
    codigo: 7,
    cobranca_id: 'c1',
    valor: 100,
    motivo: 'Valor errado',
    estado: 'ativo',
    documento_externo_ref: 'NC 1/7',
    created_at: '2026-12-11T10:00:00Z',
    ...over,
  };
}

export function documento(over: Partial<DocumentoFiscal> = {}): DocumentoFiscal {
  return {
    id: 'd-ft',
    org_id: 'org-1',
    contrato_id: 'k1',
    cobranca_id: 'c1',
    tipo: 'FT',
    provider: 'keyinvoice',
    provider_doctype: '4',
    provider_docnum: '10',
    serie: '1',
    numero: 'FT 1/10',
    data_emissao: '2026-12-10',
    total: 100,
    cliente_nif: null,
    referencia_externa: null,
    observacoes: null,
    status: 'emitida',
    erro_msg: null,
    created_at: '2026-12-10T10:00:00Z',
    updated_at: '2026-12-10T10:00:00Z',
    ...over,
  } as DocumentoFiscal;
}

export const documentoNota = (over: Partial<DocumentoFiscal> = {}) =>
  documento({
    id: 'd-nc',
    tipo: 'NC',
    provider_doctype: '7',
    provider_docnum: '7',
    numero: 'NC 1/7',
    created_at: '2026-12-11T10:00:00Z',
    ...over,
  });

/** NC anulada com a Nota de Débito que a KeyInvoice emitiu. */
export const documentoNotaAnulada = () =>
  documentoNota({
    status: 'anulada',
    anulacao: {
      motivo: 'Cliente ficou com o carro',
      em: '2026-12-12T10:00:00Z',
      nota_debito: { doctype: '8', serie: '1', docnum: '3', numero: 'ND 1/3', total: 100 },
    },
  });
