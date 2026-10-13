/**
 * The card-trace design vocabulary shared by atCOM's components: class
 * strings for buttons, inputs and selects, and a few tiny building blocks
 * (field label, checkbox, filter box, ghost button), so every screen uses the
 * exact same shapes and colors.
 */
import type { LucideIcon } from 'lucide-react';
import { Search } from 'lucide-react';
import type { ReactNode } from 'react';

const BUTTON_BASE =
  'flex items-center justify-center gap-2.5 w-full py-2 px-4 font-medium rounded-xl transition-all duration-200 active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100';

export const BTN_PRIMARY = `${BUTTON_BASE} bg-[#3b82f6] hover:bg-[#2563eb] disabled:hover:bg-[#3b82f6] text-white shadow-lg shadow-[#3b82f6]/20`;
export const BTN_PURPLE = `${BUTTON_BASE} bg-[#8b5cf6] hover:bg-[#7c3aed] disabled:hover:bg-[#8b5cf6] text-white shadow-lg shadow-[#8b5cf6]/20`;
export const BTN_RED = `${BUTTON_BASE} bg-[#dc2626] hover:bg-[#b91c1c] text-white shadow-lg shadow-[#dc2626]/20`;
export const BTN_SECONDARY = `${BUTTON_BASE} bg-[#1a1f2e] hover:bg-[#222838] disabled:hover:bg-[#1a1f2e] text-[#c0c4d4] border border-[#252a3a]`;

export const SELECT_CLASS =
  'w-full px-3 py-2 bg-[#161a26] border border-[#252a3a] rounded-lg text-xs text-[#c8ccd8] font-mono focus:outline-hidden focus:border-[#3b82f6] transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

export const INPUT_CLASS =
  'bg-[#161a26] border border-[#252a3a] rounded-lg text-sm text-[#c8ccd8] placeholder-[#3a4058] focus:outline-hidden focus:border-[#3b82f6] focus:ring-1 focus:ring-[#3b82f6]/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

export const HEADER_CELL = 'px-4 py-2 text-xs font-semibold text-[#6b7290] uppercase tracking-wider';

export function FieldLabel({ children }: { children: ReactNode }) {
  return <p className="text-[11px] text-[#6b7290] uppercase tracking-wider font-semibold mb-1.5">{children}</p>;
}

export function Checkbox({
  checked,
  onChange,
  label,
  disabled,
  title,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <label
      title={title}
      className={`flex items-center gap-1.5 text-[11px] text-[#8b92a8] select-none ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'hover:text-[#c8ccd8] cursor-pointer'
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={e => onChange(e.target.checked)}
        className="accent-[#3b82f6] shrink-0"
      />
      {label}
    </label>
  );
}

export function GhostButton({
  icon: Icon,
  children,
  onClick,
  disabled,
  title,
}: {
  icon: LucideIcon;
  children?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="flex items-center gap-1.5 text-[11px] px-2.5 py-1.5 rounded-lg border bg-[#161a26] border-[#252a3a] text-[#6b7290] hover:text-[#c0c4d4] transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:text-[#6b7290] shrink-0"
    >
      <Icon className="w-3 h-3" />
      {children}
    </button>
  );
}

export function FilterInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative flex-1 min-w-[200px]">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#4a5068]" />
      <input
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={e => onChange(e.target.value)}
        className={`w-full pl-10 pr-4 py-2 ${INPUT_CLASS}`}
      />
    </div>
  );
}
