import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { DOC_TIPO_CLASS, DOC_TIPO_LABEL, type DocTipo } from '../faturacao';

interface DocTipoBadgeProps {
  docTipo: DocTipo;
  /** Substitui o nome do tipo (ex.: "Fatura 4 67/212" no bloco dos anulamentos). */
  texto?: string;
  className?: string;
}

export function DocTipoBadge({ docTipo, texto, className }: DocTipoBadgeProps) {
  return (
    <Badge
      variant="secondary"
      className={cn('whitespace-nowrap border-0', DOC_TIPO_CLASS[docTipo], className)}
    >
      {texto ?? DOC_TIPO_LABEL[docTipo]}
    </Badge>
  );
}
