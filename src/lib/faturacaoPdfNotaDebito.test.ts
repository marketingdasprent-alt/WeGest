import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InvoiceMetadata } from '@/types/faturacao';
import {
  documentoDaConsulta,
  DocumentoNaoEncontradoError,
  type FaturaDoDocumento,
} from '../../supabase/functions/_shared/faturacao/documento';
import { fetchDocumentoPdf } from './faturacao';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));

const doc = (tipo: InvoiceMetadata['tipo']) =>
  ({
    id: 'nc-1',
    org_id: 'org-1',
    tipo,
    provider_doctype: '8',
    provider_docnum: '3',
  }) as InvoiceMetadata;

describe('fetchDocumentoPdf de uma nota de débito', () => {
  beforeEach(() => invoke.mockReset());

  it('pede a anulação e devolve o PDF', async () => {
    invoke.mockResolvedValue({ data: { success: true, base64: 'QQ==', anulacao: true } });
    await expect(fetchDocumentoPdf(doc('ND'))).resolves.toBe('QQ==');
    expect(invoke.mock.calls[0][1].body).toMatchObject({ invoice_id: 'nc-1', anulacao: true });
  });

  it('se o servidor devolver a nota de crédito, recusa em vez de a mostrar trocada', async () => {
    invoke.mockResolvedValue({ data: { success: true, base64: 'QQ==' } });
    await expect(fetchDocumentoPdf(doc('ND'))).rejects.toThrow('Nota de débito ainda indisponível');
  });

  it('os outros documentos continuam como antes', async () => {
    invoke.mockResolvedValue({ data: { success: true, base64: 'QQ==' } });
    await expect(fetchDocumentoPdf(doc('NC'))).resolves.toBe('QQ==');
    expect(invoke.mock.calls[0][1].body).not.toHaveProperty('anulacao');
  });
});

describe('documentoDaConsulta com anulação', () => {
  const nc = (nota_debito: unknown): FaturaDoDocumento => ({
    integracao_id: 'i1',
    contrato_id: null,
    cobranca_id: 'c1',
    provider_doctype: '7',
    provider_docnum: '7',
    serie: '1',
    raw_response: { anulacao: { nota_debito } },
  });

  it('usa os números gravados na NC e ignora os do pedido', () => {
    expect(
      documentoDaConsulta(nc({ doctype: 8, docnum: 3, serie: '2' }), {
        anulacao: true,
        provider_doctype: '4',
        provider_docnum: '999',
      })
    ).toEqual({ provider_doctype: '8', provider_docnum: '3', serie: '2' });
  });

  it('sem nota de débito gravada, ou sem fatura, recusa', () => {
    const pedido = { anulacao: true, provider_doctype: '4', provider_docnum: '999' };
    expect(() => documentoDaConsulta(nc(null), pedido)).toThrow(DocumentoNaoEncontradoError);
    expect(() => documentoDaConsulta(null, pedido)).toThrow(DocumentoNaoEncontradoError);
  });
});
