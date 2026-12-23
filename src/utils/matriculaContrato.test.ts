import { describe, expect, it } from 'vitest';

import { comMatriculaDaFicha, type ContratoComFicha } from './matriculaContrato';

const contrato = (over: Partial<ContratoComFicha>) =>
  ({ id: 'c1', codigo: 804, matricula: 'AM-00-AA', ...over }) as ContratoComFicha;

describe('comMatriculaDaFicha', () => {
  it('mostra a matrícula da ficha quando a cópia do contrato está errada', () => {
    const c = comMatriculaDaFicha(contrato({ viaturas: { matricula: 'AN-00-AA' } }));
    expect(c.matricula).toBe('AN-00-AA');
    // A ficha embebida não pode seguir para um update do contrato.
    expect(c).not.toHaveProperty('viaturas');
  });

  it.each([null, undefined, { matricula: null }])('sem ficha (%o) fica a cópia', (viaturas) => {
    expect(comMatriculaDaFicha(contrato({ viaturas })).matricula).toBe('AM-00-AA');
  });

  it('contrato sem viatura nem cópia fica sem matrícula', () => {
    expect(comMatriculaDaFicha(contrato({ matricula: null, viaturas: null })).matricula).toBeNull();
  });
});
