export function Avatar({ initials }: { initials: string }) {
  return (
    <span className="w-8 h-8 rounded-full bg-on-surface text-surface flex items-center justify-center text-[11px] tracking-wider shrink-0">
      {initials}
    </span>
  );
}
