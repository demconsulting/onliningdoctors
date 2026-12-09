import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getSouthAfricanBank, SOUTH_AFRICAN_BANKS, universalBranchCode } from "@/lib/southAfricanBanks";

type Props = { id?: string; value: string; onChange: (name: string, branchCode: string) => void; disabled?: boolean };

export default function BankSelect({ id, value, onChange, disabled }: Props) {
  const selected = getSouthAfricanBank(value);
  return <div className="space-y-1">
    <Select value={selected?.name || ""} disabled={disabled} onValueChange={name => onChange(name, universalBranchCode(name))}>
      <SelectTrigger id={id} aria-label="Bank name"><SelectValue placeholder="Select a South African bank" /></SelectTrigger>
      <SelectContent>{SOUTH_AFRICAN_BANKS.map(bank => <SelectItem key={bank.name} value={bank.name}>{bank.name}</SelectItem>)}</SelectContent>
    </Select>
    {selected ? <p className="text-xs text-muted-foreground">Universal branch code: {selected.branchCode}</p> : value ? <p className="text-xs font-medium text-destructive">Saved bank “{value}” is not recognised. Select the correct bank.</p> : null}
  </div>;
}