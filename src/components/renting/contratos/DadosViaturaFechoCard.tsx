import type React from 'react';
import { BatteryCharging, Fuel, Gauge } from 'lucide-react';

import { precisaCombustivel, precisaEletrico } from '@/utils/combustivel';
import { formatCurrency, formatNumber } from '@/utils/formatters';
import { calcularKmExcedente } from '@/utils/kmExcedente';

import {
  deveMostrarDadosViaturaFecho,
  diferencaNivelEnergia,
  type ContratoDadosViatura,
} from './dadosViaturaFecho';

export interface DadosViaturaFechoCardProps {
  contrato: ContratoDadosViatura;
  tipoCombustivel?: string | null;
}

const fmtKm = (km: number | null | undefined): string =>
  km != null ? `${formatNumber(km)} km` : 'Não registado';

const fmtNivel = (valor: string | null | undefined): string =>
  valor?.trim() ? valor.trim() : 'Não registado';

export const DadosViaturaFechoCard: React.FC<DadosViaturaFechoCardProps> = ({
  contrato,
  tipoCombustivel,
}) => {
  if (!deveMostrarDadosViaturaFecho(contrato)) return null;

  const kmPercorridos =
    contrato.km_saida != null &&
    contrato.km_entrada != null &&
    contrato.km_entrada >= contrato.km_saida
      ? contrato.km_entrada - contrato.km_saida
      : null;

  const excedente = calcularKmExcedente({
    kmSaida: contrato.km_saida,
    kmEntrada: contrato.km_entrada,
    kmsIncluidos: contrato.kms_incluidos,
    kmAdicionalValor: contrato.km_adicional_valor,
  });

  const mostraCombustivel =
    Boolean(contrato.combustivel_saida?.trim()) ||
    Boolean(contrato.combustivel_entrada?.trim()) ||
    precisaCombustivel(tipoCombustivel);

  const mostraEletrico =
    Boolean(contrato.eletricidade_saida?.trim()) ||
    Boolean(contrato.eletricidade_entrada?.trim()) ||
    precisaEletrico(tipoCombustivel);

  const diffCombustivel = mostraCombustivel
    ? diferencaNivelEnergia(contrato.combustivel_saida, contrato.combustivel_entrada)
    : null;
  const diffEletrico = mostraEletrico
    ? diferencaNivelEnergia(contrato.eletricidade_saida, contrato.eletricidade_entrada)
    : null;

  return (
    <section
      aria-label="Dados da viatura no fecho"
      className="mb-4 rounded-xl border border-border bg-muted/30 p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <Gauge className="h-4 w-4 text-primary" />
          Dados da viatura (saída e entrada)
        </h3>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div className="rounded-lg border border-border bg-background p-3 space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
            <Gauge className="h-3.5 w-3.5" />
            Quilómetros
          </p>
          <dl className="grid grid-cols-2 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Saída</dt>
            <dd className="text-right font-medium">{fmtKm(contrato.km_saida)}</dd>
            <dt className="text-muted-foreground">Entrada</dt>
            <dd className="text-right font-medium">{fmtKm(contrato.km_entrada)}</dd>
          </dl>
          {kmPercorridos != null && (
            <p className="text-xs text-muted-foreground pt-1 border-t border-border/60">
              Percorridos:{' '}
              <strong className="text-foreground">{formatNumber(kmPercorridos)} km</strong>
            </p>
          )}
          {excedente && contrato.kms_incluidos != null && (
            <p
              className={
                excedente.kmExcedente > 0
                  ? 'text-xs font-medium text-amber-700 dark:text-amber-300'
                  : 'text-xs text-muted-foreground'
              }
            >
              {excedente.kmExcedente > 0
                ? `+${formatNumber(excedente.kmExcedente)} km extra (limite ${formatNumber(contrato.kms_incluidos)} km${excedente.valor > 0 ? ` · ${formatCurrency(excedente.valor)}` : ''})`
                : `Dentro dos ${formatNumber(contrato.kms_incluidos)} km incluídos`}
            </p>
          )}
        </div>

        {mostraCombustivel && (
          <div className="rounded-lg border border-border bg-background p-3 space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
              <Fuel className="h-3.5 w-3.5" />
              Combustível
            </p>
            <dl className="grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Saída</dt>
              <dd className="text-right font-medium">{fmtNivel(contrato.combustivel_saida)}</dd>
              <dt className="text-muted-foreground">Entrada</dt>
              <dd className="text-right font-medium">{fmtNivel(contrato.combustivel_entrada)}</dd>
            </dl>
            {diffCombustivel && (
              <p
                className={
                  diffCombustivel.delta < 0
                    ? 'text-xs font-medium text-amber-700 dark:text-amber-300 pt-1 border-t border-border/60'
                    : 'text-xs text-muted-foreground pt-1 border-t border-border/60'
                }
              >
                Diferença: {diffCombustivel.texto}
              </p>
            )}
          </div>
        )}

        {mostraEletrico && (
          <div className="rounded-lg border border-border bg-background p-3 space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
              <BatteryCharging className="h-3.5 w-3.5" />
              Bateria
            </p>
            <dl className="grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Saída</dt>
              <dd className="text-right font-medium">{fmtNivel(contrato.eletricidade_saida)}</dd>
              <dt className="text-muted-foreground">Entrada</dt>
              <dd className="text-right font-medium">{fmtNivel(contrato.eletricidade_entrada)}</dd>
            </dl>
            {diffEletrico && (
              <p
                className={
                  diffEletrico.delta < 0
                    ? 'text-xs font-medium text-amber-700 dark:text-amber-300 pt-1 border-t border-border/60'
                    : 'text-xs text-muted-foreground pt-1 border-t border-border/60'
                }
              >
                Diferença: {diffEletrico.texto}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
