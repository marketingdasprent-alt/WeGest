import { describe, it, expect } from 'vitest';
import { calcularCombustivelEmFalta } from './combustivelFecho';

describe('calcularCombustivelEmFalta', () => {
  it('cobra os oitavos que faltam ao preço da organização', () => {
    expect(
      calcularCombustivelEmFalta({ saida: 'Cheio', entrada: '5/8', precoOitavo: 12.5 })
    ).toEqual({ oitavos: 3, valor: 37.5 });
  });

  it('lê Reserva como zero', () => {
    expect(
      calcularCombustivelEmFalta({ saida: '1/4', entrada: 'Reserva', precoOitavo: 10.01 })
    ).toEqual({ oitavos: 2, valor: 20.02 });
  });

  it.each([
    ['sem preço', 'Cheio', '1/2', null],
    ['nível igual', '1/2', '1/2', 10],
    ['voltou com mais', '1/2', 'Cheio', 10],
    ['nível por preencher', 'Cheio', '', 10],
    ['nível ilegível', 'Cheio', 'uns dois dedos', 10],
    ['sem nível de saída', null, '1/2', 10],
  ])('não cobra: %s', (_, saida, entrada, precoOitavo) => {
    expect(calcularCombustivelEmFalta({ saida, entrada, precoOitavo })).toBeNull();
  });
});
