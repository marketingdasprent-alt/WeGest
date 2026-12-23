import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { anularFaturaNoProvider } from '@/lib/faturacao';
import {
  MOTIVOS_ANULACAO,
  textoMotivoAnulacao,
  viaDoMotivo,
  type MotivoAnulacao,
} from '@/lib/anulacaoFaturacao';

/** Escolha do motivo: decide se a fatura se anula no programa de faturação ou se
 *  corrige por nota de crédito (regra da AT). */
export function MotivoAnulacaoFatura({
  motivo,
  onMotivo,
  detalhe,
  onDetalhe,
  disabled,
  apenasAnular = false,
  mesAnterior = false,
}: {
  motivo: MotivoAnulacao | null;
  onMotivo: (m: MotivoAnulacao) => void;
  detalhe: string;
  onDetalhe: (d: string) => void;
  disabled?: boolean;
  /** Só os motivos que anulam (a fatura já está anulada no WeGest). */
  apenasAnular?: boolean;
  /** Há fatura de um mês anterior: avisa da declaração de IVA. */
  mesAnterior?: boolean;
}) {
  const opcoes = MOTIVOS_ANULACAO.filter((m) => !apenasAnular || m.via === 'anular');
  const via = motivo ? viaDoMotivo(motivo) : null;
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Motivo da anulação</p>
      <RadioGroup
        value={motivo ?? ''}
        onValueChange={(v) => onMotivo(v as MotivoAnulacao)}
        disabled={disabled}
        className="gap-1.5"
      >
        {opcoes.map((m) => (
          <label
            key={m.id}
            className="flex items-start gap-2 rounded px-1.5 py-1 text-sm cursor-pointer hover:bg-muted/50"
          >
            <RadioGroupItem value={m.id} className="mt-0.5" aria-label={m.label} />
            <span>{m.label}</span>
          </label>
        ))}
      </RadioGroup>
      <div className="space-y-1">
        <Label htmlFor="anulacao-detalhe" className="text-xs text-muted-foreground">
          Detalhe (opcional)
        </Label>
        <Input
          id="anulacao-detalhe"
          value={detalhe}
          maxLength={120}
          disabled={disabled}
          onChange={(e) => onDetalhe(e.target.value)}
          placeholder="Ex.: NIF trocado"
        />
      </div>
      {via === 'anular' && (
        <p className="text-xs text-muted-foreground">
          A fatura é anulada no programa de faturação e no WeGest. Se já tiver nota de crédito ou
          recibo, o programa não deixa e nada muda.
        </p>
      )}
      {via === 'nota_credito' && (
        <p className="text-xs text-muted-foreground">
          Pela regra da AT, este caso corrige-se com nota de crédito: a faturação é anulada no
          WeGest e abre logo a nota de crédito, já preenchida com o valor por creditar.
        </p>
      )}
      {via === 'anular' && mesAnterior && (
        <p className="flex gap-1.5 text-xs text-amber-700 dark:text-amber-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          Fatura de um mês anterior: se o IVA desse mês já foi declarado, anular obriga a uma
          declaração de substituição. Fale com a contabilidade.
        </p>
      )}
    </div>
  );
}

/** Anula no programa de faturação uma fatura que já está anulada no WeGest
 *  ("Faturas anuladas por creditar"), quando o caso é de anular e não de creditar. */
export function AnularFaturaFornecedorDialog({
  alvo,
  onOpenChange,
  onAnulada,
}: {
  alvo: { cobrancaId: string; ref: string | null; mesAnterior: boolean } | null;
  onOpenChange: (open: boolean) => void;
  onAnulada: () => void;
}) {
  const [motivo, setMotivo] = useState<MotivoAnulacao | null>(null);
  const [detalhe, setDetalhe] = useState('');
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (alvo) {
      setMotivo(null);
      setDetalhe('');
      setErro(null);
    }
  }, [alvo?.cobrancaId]);

  async function anular() {
    if (!alvo || !motivo) return;
    setBusy(true);
    setErro(null);
    const r = await anularFaturaNoProvider(alvo.cobrancaId, textoMotivoAnulacao(motivo, detalhe));
    setBusy(false);
    if (!r.ok) {
      setErro(r.error ?? 'O programa de faturação recusou.');
      return;
    }
    const numero = r.numero ?? alvo.ref ?? '';
    toast.success(
      r.jaAnulada
        ? `A fatura ${numero} já estava anulada no programa de faturação.`
        : `Fatura ${numero} anulada no programa de faturação.`
    );
    onAnulada();
    onOpenChange(false);
  }

  return (
    <Dialog
      open={!!alvo}
      onOpenChange={(o) => {
        if (!busy) onOpenChange(o);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Anular a fatura {alvo?.ref ?? ''}</DialogTitle>
          <DialogDescription>
            Já está anulada no WeGest. Isto anula-a também no programa de faturação, sem nota de
            crédito. Se o caso for valor errado, duplicado ou aluguer cancelado depois, use “Emitir
            Nota de Crédito”.
          </DialogDescription>
        </DialogHeader>
        <MotivoAnulacaoFatura
          motivo={motivo}
          onMotivo={setMotivo}
          detalhe={detalhe}
          onDetalhe={setDetalhe}
          disabled={busy}
          apenasAnular
          mesAnterior={!!alvo?.mesAnterior}
        />
        {erro && (
          <p
            role="alert"
            className="rounded-md border border-rose-300 bg-rose-50 p-2 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {erro}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Voltar
          </Button>
          <Button
            onClick={anular}
            disabled={busy || !motivo}
            className="bg-rose-600 hover:bg-rose-700 text-white"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {busy ? 'A anular…' : 'Anular fatura'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
