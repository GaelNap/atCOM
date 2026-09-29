/**
 * Centered placeholder shown by every tab while it has nothing to display,
 * with the icon, title and hint layout card-trace uses for its empty viewers.
 */
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  hint: string;
}

export function EmptyState({ icon: Icon, title, hint }: EmptyStateProps) {
  return (
    <div className="flex-1 flex items-center justify-center">
      <div className="text-center">
        <Icon className="w-16 h-16 mx-auto mb-4 text-[#252a3a]" strokeWidth={1.5} />
        <p className="text-[#5a6078] text-lg font-medium">{title}</p>
        <p className="text-[#3a4058] text-sm mt-2">{hint}</p>
      </div>
    </div>
  );
}
