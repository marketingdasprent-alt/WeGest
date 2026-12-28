import { Fuel } from 'lucide-react';

import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import type { CombustivelEmFalta } from '@/utils/combustivelFecho';
import { formatCurrency } from '@/utils/formatters';
import { destinoKmExtra } from '@/utils/kmExcedente';

interface CombustivelEmFaltaResumoProps {
  /** null = nada em falta, ou a organização não definiu preço. */
  falta: CombustivelEmFalta | null;
  saida: string | null;
  entrada: string;
  precoOitavo: number | null;
  regime: string | null;
  faturado: boolean;
  temMotorista: boolean;
  cobrar: boolean;
  onCobrarChange: (cobrar: boolean) => void;
}

export function CombustivelEmFaltaResumo({
  falta,
  saida,
  entrada,
  precoOitavo,
  regime,
  faturado,
  temMotorista,
  cobrar,
  onCobrarChange,
}: CombustivelEmFaltaResumoProps) {
  if (!falta) return null;
  // O combustível segue o mesmo canal dos km extra.
  const destino = destinoKmExtra({ regime, temMotorista, faturado });

  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-3 dark:border-amber-900/50 dark:bg-amber-950/20">
      <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-2">
        <Fuel className="h-4 w-4" />
        Combustível em falta
      </h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Saiu com</dt>
        <dd className="text-right">{saida}</dd>
        <dt className="text-muted-foreground">Entrou com</dt>
        <dd className="text-right">{entrada}</dd>
        <dt className="text-muted-foreground">Em falta</dt>
        <dd className="text-right">
          {falta.oitavos}/8 × {formatCurrency(precoOitavo ?? 0)}
        </dd>
        <dt className="font-semibold">A cobrar</dt>
        <dd className="text-right font-semibold">{formatCurrency(falta.valor)}</dd>
      </dl>
      <div className="flex items-start gap-2">
        <Checkbox
          id="cobrar-combustivel"
          checked={cobrar}
          onCheckedChange={(c) => onCobrarChange(!!c)}
          className="mt-0.5"
        />
        <Label htmlFor="cobrar-combustivel" className="cursor-pointer font-normal leading-snug">
          Cobrar combustível em falta
          <span
            className={cn(
              'block text-xs',
              destino.faturarAParte
                ? 'font-medium text-amber-800 dark:text-amber-300'
                : 'text-muted-foreground'
            )}
          >
            {destino.texto}
          </span>
        </Label>
      </div>
    </section>
  );
}
