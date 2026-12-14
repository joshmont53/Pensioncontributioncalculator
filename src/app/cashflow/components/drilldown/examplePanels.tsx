import { exampleBox, Line, PanelHead, Track } from './PensionsPanel';

// The DrillAssets board's dashed example panels (FAT-110): shown in a section for a type the household doesn't have,
// so the adviser sees what would appear. The figures are the board's illustrations, not the client's.

const big = 'mt-2 text-lg font-semibold tabular-nums';

export function ExampleBond() {
  return (
    <div className={exampleBox}>
      <PanelHead title="Investment bond" badge="Example · Onshore" />
      <p className={big}>£118,800</p>
      <Line k="Premiums paid" v="£100,000" />
      <Line k="Segments left" v="88 of 100" />
      <Line k="5% tax-deferred withdrawals" v="£22,000 used of £83,600 built up" last />
    </div>
  );
}

export function ExampleLisa() {
  return (
    <div className={exampleBox}>
      <PanelHead title="Lifetime ISA" badge="Example" />
      <p className={big}>£24,600</p>
      <Line k="Paid in this year" v="£4,000 of £4,000" />
      <Line k="Government bonus" v="+£1,000" />
      <Line k="Payments allowed until" v="50, in 2031" />
      <Line k="Free to take from" v="60; 25% charge before" last />
    </div>
  );
}

const LOTS = [
  { k: 'VCT, 2039', n: '5 of 5 years: relief kept', w: 1, c: '#1D4E3A' },
  { k: 'EIS, 2042', n: '2 of 3 years', w: 2 / 3, c: '#F2A600' },
  { k: 'AIM shares (BPR), 2043', n: '1 of 2 years for IHT', w: 1 / 2, c: '#F2A600' },
];

export function ExampleVenture({ className = '' }: { className?: string }) {
  return (
    <div className={`${exampleBox} ${className}`}>
      <PanelHead title="VCT, EIS, SEIS and business relief shares" badge="Example · 3 lots" />
      <p className="mb-1.5 mt-2 text-xs text-[#6B7280]">Holding period, each lot: income tax relief is kept, and business relief applies for inheritance tax, once the bar is full</p>
      {LOTS.map((l) => (
        <div key={l.k} className="mb-1.5 text-xs">
          <div className="flex justify-between gap-2"><span>{l.k}</span><span className="tabular-nums text-[#6B7280]">{l.n}</span></div>
          <div className="mt-[3px]"><Track share={l.w} fill={l.c} height="h-1.5" /></div>
        </div>
      ))}
      <p className="mt-1.5 text-xs text-[#6B7280]">Nothing can be transferred out of these; a sale before the end of the period claws the relief back.</p>
    </div>
  );
}

export function ExampleCash() {
  return (
    <div className={exampleBox}>
      <PanelHead title="Cash ISA and fixed-term deposit" badge="Example" />
      <div className="mt-2" />
      <Line k="Cash ISA" v="£15,400 · 3.2% tax-free" />
      <Line k="Fixed term" v="£40,000 · 4.1% · ends May 2046" />
      <Line k="Drawn in a shortfall" v="Only after it ends" last />
    </div>
  );
}

export function ExampleBuyToLet() {
  return (
    <div className={exampleBox}>
      <PanelHead title="Buy-to-let" badge="Example" />
      <div className="mt-2 flex justify-between text-[13px] tabular-nums"><span>Flat in Leeds · £245,000</span><span>Equity 61%</span></div>
      <div className="mt-1.5"><Track share={0.61} fill="#257DE0" /></div>
      <div className="mt-1.5" />
      <Line k="Rent this year (on Income)" v="£13,200 · yield 5.4%" />
      <Line k="Mortgage interest (20% credit)" v="£4,100" />
      <Line k="Gain if sold now" v="£85,000 · CGT about £20,400" last />
    </div>
  );
}

export function ExampleBusiness() {
  return (
    <div className={exampleBox}>
      <PanelHead title="Business shares" badge="Example" />
      <p className={big}>£164,000</p>
      <Line k="Growth this year" v="+£4,800, 3%" />
      <Line k="Business relief" v="100% to £1m, then 50%" />
      <Line k="Drawn in a shortfall" v="No: only a planned sale" last />
    </div>
  );
}

export function ExampleArt() {
  return (
    <div className={exampleBox}>
      <PanelHead title="Art and collectables" badge="Example" />
      <div className="mt-2" />
      <Line k="Value" v="£12,000 · held at value" />
      <Line k="On a sale" v="Chattels rules for CGT" last />
    </div>
  );
}

export function ExampleMortgage() {
  return (
    <div className={exampleBox}>
      <PanelHead title="Repayment mortgage" badge="Example · fix ends 2028" tone="amber" />
      <p className={big}>£96,600 owed</p>
      <div className="mt-2"><Track share={0.16} fill="#1D4E3A" /></div>
      <p className="mb-1.5 mt-[5px] text-xs tabular-nums text-[#6B7280]">16% of £115,000 repaid · ends 2036</p>
      <Line k="Interest this year" v="£3,920" />
      <Line k="Capital repaid" v="£10,000" last />
    </div>
  );
}

export function ExampleStudentLoan() {
  return (
    <div className={exampleBox}>
      <PanelHead title="Student loan" badge="Example · Plan 2" />
      <p className={big}>£38,200 owed</p>
      <div className="mt-2"><Track share={0.78} fill="#F2A600" /></div>
      <p className="mb-1.5 mt-[5px] text-xs tabular-nums text-[#6B7280]">78% of the original £49,000 · written off 2052</p>
      <Line k="Repaid this year" v="£1,710" />
      <Line k="Threshold and rate" v="£28,470 · 9%" last />
    </div>
  );
}

export function ExampleInterestOnly() {
  return (
    <div className={exampleBox}>
      <PanelHead title="Interest-only or equity release" badge="Example" />
      <p className={big}>£62,400 owed</p>
      <div className="mt-1.5" />
      <Line k="Interest" v="Rolled up at 6.1%" />
      <Line k="Repaid" v="From the estate on the second death" last />
    </div>
  );
}

export function ExampleLoan() {
  return (
    <div className={exampleBox}>
      <PanelHead title="Personal loan or car finance" badge="Example" />
      <p className={big}>£8,300 owed</p>
      <div className="mt-2"><Track share={0.45} fill="#1D4E3A" /></div>
      <p className="mt-[5px] text-xs tabular-nums text-[#6B7280]">45% repaid · £310 a month · ends 2047</p>
    </div>
  );
}
