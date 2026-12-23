import { describe, it, expect } from 'vitest';
import { faturaAnuladaNoFornecedor, temDocumentoFiscalCertificado } from './cobrancaFiscal';

describe('temDocumentoFiscalCertificado', () => {
  it('cobrança com referência do documento externo tem documento', () => {
    expect(
      temDocumentoFiscalCertificado({ id: 'c1', documento_externo_ref: 'FT 2026/12' }, [])
    ).toBe(true);
  });

  it('cobrança sem referência mas com fatura emitida ligada tem documento', () => {
    const invoices = [{ cobranca_id: 'c1', status: 'emitida', tipo: 'FT' }];
    expect(temDocumentoFiscalCertificado({ id: 'c1', documento_externo_ref: null }, invoices)).toBe(
      true
    );
    expect(
      temDocumentoFiscalCertificado({ id: 'c1', documento_externo_ref: null }, [
        { cobranca_id: 'c1', status: 'emitida', tipo: 'FR' },
      ])
    ).toBe(true);
  });

  it('emissão que falhou (sem referência e sem fatura) não tem nada a creditar', () => {
    expect(temDocumentoFiscalCertificado({ id: 'c1', documento_externo_ref: null }, [])).toBe(
      false
    );
  });

  it('fatura de outra cobrança, falhada ou que é uma nota de crédito não conta', () => {
    const c = { id: 'c1', documento_externo_ref: null };
    expect(
      temDocumentoFiscalCertificado(c, [{ cobranca_id: 'c2', status: 'emitida', tipo: 'FT' }])
    ).toBe(false);
    expect(
      temDocumentoFiscalCertificado(c, [{ cobranca_id: 'c1', status: 'erro', tipo: 'FT' }])
    ).toBe(false);
    expect(
      temDocumentoFiscalCertificado(c, [{ cobranca_id: 'c1', status: 'emitida', tipo: 'NC' }])
    ).toBe(false);
  });
});

describe('faturaAnuladaNoFornecedor', () => {
  const c = { id: 'c1', documento_externo_ref: '4 67/10' };

  it('fatura anulada na KeyInvoice já não está por creditar', () => {
    expect(
      faturaAnuladaNoFornecedor(c, [{ cobranca_id: 'c1', status: 'anulada', tipo: 'FT' }])
    ).toBe(true);
    expect(
      faturaAnuladaNoFornecedor(c, [
        { cobranca_id: null, status: 'anulada', tipo: 'FR', numero: '4 67/10' },
      ])
    ).toBe(true);
  });

  it('fatura ainda emitida, só a NC anulada, ou outra cobrança: continua por creditar', () => {
    expect(
      faturaAnuladaNoFornecedor(c, [{ cobranca_id: 'c1', status: 'emitida', tipo: 'FT' }])
    ).toBe(false);
    expect(
      faturaAnuladaNoFornecedor(c, [
        { cobranca_id: 'c1', status: 'anulada', tipo: 'FT' },
        { cobranca_id: 'c1', status: 'emitida', tipo: 'FT' },
      ])
    ).toBe(false);
    expect(
      faturaAnuladaNoFornecedor(c, [{ cobranca_id: 'c1', status: 'anulada', tipo: 'NC' }])
    ).toBe(false);
    expect(
      faturaAnuladaNoFornecedor(c, [{ cobranca_id: 'c2', status: 'anulada', tipo: 'FT' }])
    ).toBe(false);
  });
});
