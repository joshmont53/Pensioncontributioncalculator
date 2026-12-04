import type { LoanPlan } from '@calc/core';

// Plan 2 / Plan 5 pill toggle, styled like the Student Loan calculator's plan picker.
export function StudentLoanPlanPicker({
  value, onChange,
}: {
  value: LoanPlan;
  onChange: (plan: LoanPlan) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      {([2, 5] as const).map(plan => (
        <button
          key={plan}
          type="button"
          onClick={() => onChange(plan)}
          className={`text-xs px-3 py-1 rounded-full border font-medium transition-colors whitespace-nowrap ${
            value === plan
              ? 'bg-[#1d4e3a] text-white border-[#1d4e3a]'
              : 'bg-white text-[#4a4a46] border-black/15 hover:border-[#1d4e3a] hover:text-[#1d4e3a]'
          }`}
        >
          Plan {plan}
        </button>
      ))}
    </div>
  );
}
