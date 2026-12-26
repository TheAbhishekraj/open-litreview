import { ShieldAlert } from "lucide-react";

export default function RetractionBadge() {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-md border border-rose-300 bg-rose-100 px-2.5 py-1 text-[10px] font-extrabold tracking-wide text-rose-800"
      role="alert"
    >
      <ShieldAlert size={13} /> RETRACTED PAPER
    </span>
  );
}
