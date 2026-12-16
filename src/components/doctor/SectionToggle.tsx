import { cn } from "@/lib/utils";

interface Option { value: string; label: string }
interface Props { label: string; options: Option[]; value: string; onChange: (value: string) => void }

/** A small switcher between the views inside one dashboard tab. */
const SectionToggle = ({ label, options, value, onChange }: Props) => (
  <div role="group" aria-label={label} className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1">
    {options.map(o => (
      <button
        key={o.value}
        type="button"
        aria-pressed={value === o.value}
        onClick={() => onChange(o.value)}
        className={cn(
          "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
          value === o.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
        )}
      >
        {o.label}
      </button>
    ))}
  </div>
);

export default SectionToggle;
