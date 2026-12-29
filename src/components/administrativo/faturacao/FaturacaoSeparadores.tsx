import { cn } from '@/lib/utils';
import { SEPARADORES, type SeparadorFaturacao } from './separadores';

interface FaturacaoSeparadoresProps {
  valor: SeparadorFaturacao;
  contagens: Record<SeparadorFaturacao, number>;
  onChange: (v: SeparadorFaturacao) => void;
}

export function FaturacaoSeparadores({ valor, contagens, onChange }: FaturacaoSeparadoresProps) {
  return (
    <div
      role="group"
      aria-label="Tipo de documento"
      className="flex gap-6 overflow-x-auto border-b [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {SEPARADORES.map((s) => {
        const ativo = s.value === valor;
        return (
          <button
            key={s.value}
            type="button"
            aria-pressed={ativo}
            onClick={() => onChange(s.value)}
            className={cn(
              'flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-1 py-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              ativo
                ? 'border-primary font-semibold text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            {s.label}
            <span className="font-normal tabular-nums text-muted-foreground">
              {contagens[s.value]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
