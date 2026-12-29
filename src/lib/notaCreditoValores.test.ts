import { describe, it, expect } from 'vitest';
import { baseParaTotal, creditoContaCorrente, tetoNotaCredito } from './notaCreditoValores';

describe('tetoNotaCredito', () => {
  it('documento uns cêntimos acima da cobrança: vale o documento', () => {
    expect(tetoNotaCredito(138.25, 138.26)).toBe(138.26);
    expect(tetoNotaCredito(100, 100.05)).toBe(100.05);
  });

  it('documento acima da tolerância: vale a cobrança', () => {
    expect(tetoNotaCredito(100, 100.06)).toBe(100);
    expect(tetoNotaCredito(100, 725.7)).toBe(100);
  });

  it('documento abaixo da cobrança: vale o documento', () => {
    expect(tetoNotaCredito(725.7, 590)).toBe(590);
    expect(tetoNotaCredito(138.26, 138.25)).toBe(138.25);
    expect(tetoNotaCredito(100, 0)).toBe(0);
  });

  it('cobrança já toda creditada: nada a creditar, mesmo que sobre um cêntimo no documento', () => {
    expect(tetoNotaCredito(0, 0.01)).toBe(0);
  });

  it('sem consulta ao fornecedor: vale a cobrança', () => {
    expect(tetoNotaCredito(138.25, null)).toBe(138.25);
  });
});

describe('creditoContaCorrente', () => {
  it('nunca passa do saldo da cobrança', () => {
    expect(creditoContaCorrente(138.26, 138.25)).toBe(138.25);
    expect(creditoContaCorrente(50, 138.25)).toBe(50);
  });
});

describe('baseParaTotal', () => {
  it('mantém dois decimais quando chegam', () => {
    expect(baseParaTotal(138.26, 23)).toBe(112.41);
    expect(baseParaTotal(50, 0)).toBe(50);
  });

  it.each([23, 22, 16, 13, 6, 0])(
    'com IVA %i% o preço com IVA arredonda ao total pedido',
    (taxa) => {
      const falhas: number[] = [];
      for (let c = 1; c <= 50000; c++) {
        const total = c / 100;
        const comIva = Math.round(baseParaTotal(total, taxa) * (1 + taxa / 100) * 100) / 100;
        if (comIva !== total) falhas.push(total);
      }
      expect(falhas).toEqual([]);
    }
  );
});
