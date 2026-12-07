import type { LucideIcon } from 'lucide-react';
import { InterfaceIcon } from '@/components/ui/interface-icon';
import { cn } from '@/components/ui';

export function ArtifactShell({
  icon,
  label,
  tone,
  children,
}: {
  icon: LucideIcon;
  label: string;
  tone: 'plain' | 'pink' | 'yellow' | 'lavender';
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        'rounded-[20px] border border-foreground/8 p-4 shadow-[0_12px_34px_rgb(18_15_11/0.05)]',
        tone === 'plain' && 'bg-panel',
        tone === 'pink' && 'bg-accent-pink-soft',
        tone === 'yellow' && 'bg-tone-yellow',
        tone === 'lavender' && 'bg-tone-lavender',
      )}
    >
      <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
        <InterfaceIcon icon={icon} size={13} strokeWidth={1.5} />
        {label}
      </div>
      {children}
    </section>
  );
}

export function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[14px] bg-panel/70 p-3">
      <p className="text-muted">{label}</p>
      <p className="mt-1 font-mono font-semibold text-foreground">{value}</p>
    </div>
  );
}
