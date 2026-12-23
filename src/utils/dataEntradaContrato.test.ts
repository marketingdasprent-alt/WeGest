import { describe, it, expect } from 'vitest';
import { erroDataEntrada } from './dataEntradaContrato';

const rentACar = { regime: 'rent_a_car', data_inicio: '2026-12-10T10:00:30Z' };
const tvde = { regime: 'tvde', data_inicio: '2026-12-10T10:00:00Z' };

describe('erroDataEntrada', () => {
  it('recusa a entrada antes da saída e diz quando o contrato começou', () => {
    const erro = erroDataEntrada(rentACar, '2026-12-09T10:00:00Z');
    expect(erro).toContain('A viatura não pode entrar antes de sair');
    expect(erro).toContain('10/12/2026');
  });

  it('recusa um minuto antes', () => {
    expect(erroDataEntrada(rentACar, '2026-12-10T09:59:00Z')).not.toBeNull();
  });

  it('aceita a entrada depois da saída', () => {
    expect(erroDataEntrada(rentACar, '2026-12-10T10:01:00Z')).toBeNull();
    expect(erroDataEntrada(tvde, '2026-12-10T10:01:00Z')).toBeNull();
  });

  it('rent-a-car: aceita o mesmo minuto, porque o campo não tem segundos', () => {
    expect(erroDataEntrada(rentACar, '2026-12-10T10:00:00Z')).toBeNull();
  });

  it('TVDE: recusa a mesma hora, que a base também não aceita como fim', () => {
    expect(erroDataEntrada(tvde, '2026-12-10T10:00:00Z')).toContain('tem de ser depois da saída');
  });

  it('sem início conhecido ou com data inválida não inventa um erro', () => {
    expect(erroDataEntrada(null, '2026-12-10T10:00:00Z')).toBeNull();
    expect(erroDataEntrada({ regime: 'tvde' }, '2026-12-10T10:00:00Z')).toBeNull();
    expect(erroDataEntrada(rentACar, '')).toBeNull();
  });
});
