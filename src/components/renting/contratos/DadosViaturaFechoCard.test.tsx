import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DadosViaturaFechoCard } from './DadosViaturaFechoCard';
import {
  deveMostrarDadosViaturaFecho,
  diferencaNivelEnergia,
  type ContratoDadosViatura,
} from './dadosViaturaFecho';

const base = (over: Partial<ContratoDadosViatura> = {}): ContratoDadosViatura => ({
  estado_operacional: 'fechado',
  km_saida: 42000,
  km_entrada: 43250,
  kms_incluidos: 1000,
  km_adicional_valor: 0.25,
  combustivel_saida: 'Cheio',
  combustivel_entrada: '1/2',
  eletricidade_saida: null,
  eletricidade_entrada: null,
  ...over,
});

describe('diferencaNivelEnergia', () => {
  it('calcula diferença em oitavos entre saída e entrada', () => {
    expect(diferencaNivelEnergia('Cheio', '1/2')).toEqual({ delta: -4, texto: '-4/8' });
    expect(diferencaNivelEnergia('1/4', '3/4')).toEqual({ delta: 4, texto: '+4/8' });
    expect(diferencaNivelEnergia('1/2', '1/2')).toEqual({ delta: 0, texto: 'Igual à saída' });
  });

  it('calcula diferença em percentagem para bateria', () => {
    expect(diferencaNivelEnergia('80%', '50%')).toEqual({ delta: -30, texto: '-30%' });
    expect(diferencaNivelEnergia('50%', '50%')).toEqual({ delta: 0, texto: 'Igual à saída' });
  });

  it('devolve null quando falta um dos lados ou formato desconhecido', () => {
    expect(diferencaNivelEnergia('Cheio', null)).toBeNull();
    expect(diferencaNivelEnergia('desconhecido', '1/2')).toBeNull();
  });
});

describe('deveMostrarDadosViaturaFecho', () => {
  it('esconde em contrato em curso sem dados de entrada', () => {
    expect(
      deveMostrarDadosViaturaFecho(
        base({
          estado_operacional: 'em_curso',
          km_entrada: null,
          combustivel_entrada: null,
          eletricidade_entrada: null,
        })
      )
    ).toBe(false);
  });

  it('mostra em contrato fechado mesmo sem dados de entrada registados', () => {
    expect(
      deveMostrarDadosViaturaFecho(
        base({
          estado_operacional: 'fechado',
          km_entrada: null,
          combustivel_entrada: null,
          eletricidade_entrada: null,
        })
      )
    ).toBe(true);
  });
});

describe('DadosViaturaFechoCard', () => {
  it('mostra km e combustível de saída e entrada com diferenças no contrato fechado', () => {
    render(<DadosViaturaFechoCard contrato={base()} tipoCombustivel="Gasolina" />);

    expect(screen.getByText('Dados da viatura (saída e entrada)')).toBeInTheDocument();
    expect(screen.getByText(/42[\s.]000 km/)).toBeInTheDocument();
    expect(screen.getByText(/43[\s.]250 km/)).toBeInTheDocument();
    expect(screen.getByText(/1[\s.]?250 km/)).toBeInTheDocument();
    expect(screen.getByText(/\+250 km extra/)).toBeInTheDocument();
    expect(screen.getByText('Cheio')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getByText('Diferença: -4/8')).toBeInTheDocument();
  });

  it('mostra bateria em viaturas elétricas', () => {
    render(
      <DadosViaturaFechoCard
        contrato={base({
          combustivel_saida: null,
          combustivel_entrada: null,
          eletricidade_saida: '90%',
          eletricidade_entrada: '40%',
        })}
        tipoCombustivel="Elétrico"
      />
    );

    expect(screen.getByText('Bateria')).toBeInTheDocument();
    expect(screen.getByText('90%')).toBeInTheDocument();
    expect(screen.getByText('40%')).toBeInTheDocument();
    expect(screen.getByText('Diferença: -50%')).toBeInTheDocument();
  });

  it('mostra "Não registado" quando o contrato fechou sem dados de entrada', () => {
    render(
      <DadosViaturaFechoCard
        contrato={base({
          km_saida: null,
          km_entrada: null,
          combustivel_saida: null,
          combustivel_entrada: null,
        })}
        tipoCombustivel="Diesel"
      />
    );

    expect(screen.getAllByText('Não registado').length).toBeGreaterThanOrEqual(4);
  });
});
