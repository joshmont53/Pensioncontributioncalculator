import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Person, ProjectionYear } from '@calc/core/cashflow';
import { taxBandPicture, type BandExtensionZone, type BandZone, type DividendPart, type IncomeSourceRow, type PropertyPart, type SavingsPart, type TaxBandPicture, type ZoneKind } from '../drilldown';
import { formatPounds, formatRate } from '../../format';
import { color } from '../../kit';

// The income-and-tax-bands visual (FAT-61), after the prototype's drill-down
// canvas: one horizontal bar per person, with the zones, threshold ticks, the
// total income and taxable income markers, and hover tooltips. Drawn in SVG
// from the engine's band breakdown. Property income (FAT-79) sits after the
// other non-savings income, as it is taxed after it: any allowance set
// against it, then the property rates (the main rates before 2027/28).
// Savings interest (FAT-73) comes next, as it is taxed after both: its 0% parts (any allowance left,
// the starting rate for savings, the personal savings allowance) then the
// savings rates. Dividends (FAT-76) come after savings in the same way: any
// allowance set against them and the dividend allowance at 0%, then the
// dividend rates. Pension contributions and Gift Aid (FAT-84): net pay
// contributions are hatched after taxable income (pay, but not taxed), pay
// given up by salary sacrifice after the total (not income at all), and the
// parts of the bands there only because relief at source contributions and
// Gift Aid extended them are hatched over the bands, with an arrow from
// adjusted net income to taxable income. Student loan zones join in Phase 3g.
//
// The allowance taper isn't a band: it's shown hatched over the bands, as the
// effective rate it causes (1.5 × the higher rate, where only non-savings
// income is in it).

const ZONE_FILL: Record<ZoneKind, string> = {
  nil: '#e8e7e0', basic: '#b8d4c8', higher: '#6aaa8e', additional: '#c0392b', propertyNil: '#f6e4dc', property: '#e4a98f',
  savingsNil: '#f5edd6', savings: '#e3c77f',
  dividendsNil: '#ece7f4', dividends: '#c4b3e0', taxFree: '#b8d9e3', netPay: '#efe3cf', salarySacrifice: '#efe3cf',
};
/** Pension contributions from pay (salary sacrifice, net pay), and the band extensions (FAT-84). */
const PAY = '#8a6d3b';
const EXTENSION: Record<BandExtensionZone['kind'], string> = { reliefAtSource: '#1f5c44', giftAid: '#b03a6e' };
const EXTENSION_NAME: Record<BandExtensionZone['kind'], string> = { reliefAtSource: 'relief at source pension contributions', giftAid: 'Gift Aid' };
/** The property rates get darker as they rise, like the bands. */
const PROPERTY_FILL: Partial<Record<PropertyPart, string>> = { basic: '#e4a98f', higher: '#c46a4a', additional: '#8a3a22' };
const PROPERTY = '#8a3a22';
/** The savings rates get darker as they rise, like the bands. */
const SAVINGS_FILL: Partial<Record<SavingsPart, string>> = { basic: '#e3c77f', higher: '#c99a3a', additional: '#9a5a22' };
const SAVINGS = '#8a6514';
/** So do the dividend rates. */
const DIVIDEND_FILL: Partial<Record<DividendPart, string>> = { ordinary: '#c4b3e0', upper: '#9474c4', additional: '#5e3d8f' };
const DIVIDENDS = '#5e3d8f';
const zoneFill = (z: BandZone) =>
  z.kind === 'property' ? PROPERTY_FILL[z.part as PropertyPart] ?? ZONE_FILL.property
    : z.kind === 'savings' ? SAVINGS_FILL[z.part as SavingsPart] ?? ZONE_FILL.savings
    : z.kind === 'dividends' ? DIVIDEND_FILL[z.part as DividendPart] ?? ZONE_FILL.dividends
      : ZONE_FILL[z.kind];
const zoneKey = (z: BandZone) => `${z.kind}-${z.part ?? ''}`;
const GREEN = color.brand;
const TAXABLE = '#2a6e52';
const HINT = color.inkMuted;
const TAPER = '#c0752a';

// Geometry (px), as in the prototype. Every bar runs the same length, from
// PL to the width less PR: £0 at the left, the person's total at the right.
const PL = 24;
const PR = 24;
const BY = 82;
const BH = 22;
const BAR_TOP = BY - BH / 2;
const BAR_BOT = BY + BH / 2;
const GROSS_Y1 = BAR_TOP - 53;
const GROSS_Y2 = BAR_TOP - 40;
const A_PCT = BAR_TOP - 27;
const A_NM = BAR_TOP - 14;
const B_TICK = BAR_BOT + 5;
const B_THRESH = BAR_BOT + 16;
const TAXABLE_Y = BAR_BOT + 40;
/** Room below the bar: the threshold and taper labels, and the taxable income marker when there is one. */
const HEIGHT = BAR_BOT + 36;
const HEIGHT_WITH_TAXABLE = TAXABLE_Y + 20;
/** Zones thinner than this still get a hover target this wide. */
const MIN_HIT = 8;
const MIN_THRESH_GAP = 52;

/** Rough text width, for keeping labels apart (system-ui averages ~0.56em a character). */
const textWidth = (text: string, size: number) => text.length * size * 0.56;

function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => el.clientWidth > 200 && setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

interface Tip { x: number; lines: string[] }

function zoneTip(z: BandZone, pic: TaxBandPicture, money: (v: number) => string): string[] {
  switch (z.kind) {
    case 'nil': return ['0% — Personal allowance', `Allowance: ${money(z.to - z.from)}`, 'No income tax on this portion'];
    case 'basic':
    case 'higher':
    case 'additional': {
      const lines = [`${formatRate(z.rate!)} — ${z.name}`, `${money(z.to - z.from)} of income, ${money(z.from)} to ${money(z.to)}`, `Tax: ${money((z.to - z.from) * z.rate!)}`];
      if (z.kind === 'higher' && pic.taper && pic.taper.to > z.from) lines.push(`${money(pic.taper.from)} to ${money(pic.taper.to)}: ${taperRate(pic.taper)}, as the allowance tapers by £1 for every £2`);
      return lines;
    }
    case 'propertyNil':
    case 'property': return propertyTip(z, pic, money);
    case 'savingsNil':
    case 'savings': return savingsTip(z, pic, money);
    case 'dividendsNil':
    case 'dividends': return dividendTip(z, pic, money);
    case 'taxFree': return ['Tax-free income', ...pic.taxFreeParts.map((p) => `  ${p.label}: ${money(p.amount)}`)];
    case 'netPay': return ['Net pay pension contributions', `${money(z.to - z.from)} taken off pay before income tax`, 'Relieved at the highest rate paid; NI is still due on it'];
    case 'salarySacrifice': return ['Salary sacrifice', `${money(z.to - z.from)} of pay given up`, 'Paid into the pension by the employer', 'No income tax or NI on it'];
  }
}

function extensionTip(e: BandExtensionZone, pic: TaxBandPicture, money: (v: number) => string): string[] {
  const [rate, instead] = e.edge === 'basic' ? [pic.rates.basic, pic.rates.higher] : [pic.rates.higher, pic.rates.additional];
  return [
    `Band extended for ${EXTENSION_NAME[e.kind]}`,
    `${money(e.to - e.from)} of income taxed at ${formatRate(rate)}, not ${formatRate(instead)}`,
    `${money((e.to - e.from) * (instead - rate))} less tax: claimed through self-assessment`,
  ];
}

const taperRate = (t: NonNullable<TaxBandPicture['taper']>) => (t.effective != null ? `${formatRate(t.effective)} effective` : 'a higher effective rate');

const PSA_TIER = { basic: 'no income in the higher rate band', higher: 'some income in the higher rate band', additional: 'some income in the additional rate band' } as const;

function savingsTip(z: BandZone, pic: TaxBandPicture, money: (v: number) => string): string[] {
  const st = pic.savings!;
  const amount = `${money(z.to - z.from)} of savings interest`;
  switch (z.part!) {
    case 'allowance': return ['0% — Personal allowance', amount, 'The allowance left after other income'];
    case 'starting': return [`${formatRate(z.rate!)} — Starting rate for savings`, amount, `${money(st.startingRate.available)} of the band left after other income`];
    case 'psa': return ['0% — Personal savings allowance', amount, `Allowance ${money(st.personalSavingsAllowance.allowance)}: ${PSA_TIER[st.personalSavingsAllowance.tier]}`];
    default: return [`${formatRate(z.rate!)} — ${z.name}`, `${amount}, ${money(z.from)} to ${money(z.to)}`, `Tax: ${money((z.to - z.from) * z.rate!)}`];
  }
}

function propertyTip(z: BandZone, pic: TaxBandPicture, money: (v: number) => string): string[] {
  const amount = `${money(z.to - z.from)} of property income`;
  if (z.part === 'allowance') return ['0% — Personal allowance', amount, 'The allowance left after other income'];
  return [
    `${formatRate(z.rate!)} — ${z.name}`, `${amount}, ${money(z.from)} to ${money(z.to)}`, `Tax: ${money((z.to - z.from) * z.rate!)}`,
    pic.propertyRates ? 'Property rates from 2027/28 (ITA 2007 s11CA)' : 'At the main rates, after other income',
  ];
}

function dividendTip(z: BandZone, pic: TaxBandPicture, money: (v: number) => string): string[] {
  const dt = pic.dividends!;
  const amount = `${money(z.to - z.from)} of dividends`;
  switch (z.part as DividendPart) {
    case 'allowance': return ['0% — Personal allowance', amount, 'Part of the allowance set against dividends'];
    case 'dividendAllowance': return ['0% — Dividend allowance', amount, `Allowance ${money(dt.dividendAllowance.allowance)}: taxed at 0%, but it still uses up band`];
    default: return [`${formatRate(z.rate!)} — ${z.name}`, `${amount}, ${money(z.from)} to ${money(z.to)}`, `Tax: ${money((z.to - z.from) * z.rate!)}`];
  }
}

/** Short names above the bar. */
const SAVINGS_SHORT: Record<SavingsPart, string> = { allowance: 'Allowance', starting: 'Starting rate', psa: 'Savings allowance', basic: 'Savings', higher: 'Savings', additional: 'Savings' };
const PROPERTY_SHORT: Record<PropertyPart, string> = { allowance: 'Allowance', basic: 'Property', higher: 'Property', additional: 'Property' };
const DIVIDEND_SHORT: Record<DividendPart, string> = { allowance: 'Allowance', dividendAllowance: 'Dividend allowance', ordinary: 'Dividends', upper: 'Dividends', additional: 'Dividends' };

function PersonBar({ pic, money }: { pic: TaxBandPicture; money: (v: number) => string }) {
  const [ref, W] = useWidth(900);
  const [tip, setTip] = useState<Tip | null>(null);
  const id = useId().replace(/:/g, '');
  const TW = W - PL - PR;
  const px = (v: number) => PL + Math.min(1, Math.max(0, v / pic.end)) * TW;
  /** A centred label's x, moved in so it stays within the bar's ends. */
  const inside = (cx: number, w: number) => Math.max(PL + w / 2, Math.min(W - PR - w / 2, cx));

  // labels above the bar: skip any that would overlap the one before
  const used: Record<string, number> = {};
  const label = (row: string, text: string, mid: number, y: number, size: number, weight: number, fill: string, gap = 4): ReactNode => {
    const w = textWidth(text, size);
    const cx = inside(mid, w);
    const left = cx - w / 2;
    if (left - (used[row] ?? -Infinity) < gap) return null;
    used[row] = left + w;
    return <text key={`${row}-${text}-${cx}`} x={cx} y={y} textAnchor="middle" fontSize={size} fontWeight={weight} fill={fill}>{text}</text>;
  };

  const zoneLabels = pic.zones.flatMap((z) => {
    const x1 = px(z.from);
    const x2 = px(z.to);
    const w = x2 - x1;
    const mid = (x1 + x2) / 2;
    const dividend = z.kind === 'dividendsNil' || z.kind === 'dividends';
    const property = z.kind === 'propertyNil' || z.kind === 'property';
    const col = z.kind === 'netPay' || z.kind === 'salarySacrifice' ? PAY : z.kind === 'nil' ? HINT : dividend ? DIVIDENDS : property ? PROPERTY : z.kind === 'taxFree' ? '#0f6e56' : z.kind === 'savingsNil' || z.kind === 'savings' ? SAVINGS : '#2a2a26';
    const relief = z.kind === 'netPay' || z.kind === 'salarySacrifice';
    const pct = relief ? (z.kind === 'netPay' ? 'Net pay' : 'Sacrificed') : z.rate == null ? 'Tax-free' : formatRate(z.rate);
    const name = z.kind === 'taxFree' || relief ? '' : dividend ? DIVIDEND_SHORT[z.part as DividendPart] : property ? PROPERTY_SHORT[z.part as PropertyPart]
      : z.part ? SAVINGS_SHORT[z.part as SavingsPart] : z.name;
    return [
      w > 26 ? label('pct', pct, mid, A_PCT, 11, 600, col, 5) : null,
      w > 52 && name ? label('nm', name, mid, A_NM, 9, 400, col) : null,
    ];
  });
  const TAPER_TEXT = pic.taper?.effective != null ? `${formatRate(pic.taper.effective)} effective: allowance taper` : 'Allowance taper';
  const taperLabel = pic.taper && px(pic.taper.to) - px(pic.taper.from) > 40
    ? <text x={inside((px(pic.taper.from) + px(pic.taper.to)) / 2, textWidth(TAPER_TEXT, 9))} y={BAR_BOT + 28} textAnchor="middle" fontSize={9} fontWeight={500} fill={TAPER}>{TAPER_TEXT}</text>
    : null;

  // threshold ticks under the bar, thinned where they'd collide
  const xTot = px(pic.gross);
  let lastX = -Infinity;
  const ticks = pic.thresholds.flatMap((v) => {
    const x = px(v);
    if (v > 0 && Math.abs(x - xTot) < MIN_THRESH_GAP) return [];
    const showText = x - lastX >= MIN_THRESH_GAP - 10;
    if (showText) lastX = x;
    return [
      <line key={`t${v}`} x1={x} x2={x} y1={BAR_BOT} y2={B_TICK} stroke="rgba(74,74,70,0.3)" />,
      showText ? <text key={`l${v}`} x={v === 0 ? x : inside(x, textWidth(money(v), 9))} y={B_THRESH} textAnchor={v === 0 ? 'start' : 'middle'} fontSize={9} fontWeight={300} fill={HINT}>{money(v)}</text> : null,
    ];
  });

  const hasTaxable = pic.taxedTo < pic.gross - 0.005;
  const ani = pic.adjustedNetIncome;
  const ANI_Y = (hasTaxable ? TAXABLE_Y + 30 : TAXABLE_Y);
  const xa = ani ? px(ani.at) : 0;
  const aniText = ani ? [ani.reliefAtSource > 0 ? `${money(ani.reliefAtSource)} pension` : '', ani.giftAid > 0 ? `${money(ani.giftAid)} Gift Aid` : ''].filter(Boolean).join(' + ') + ' (gross)' : '';
  const height = ani ? ANI_Y + 34 : hasTaxable ? HEIGHT_WITH_TAXABLE : HEIGHT;
  const xt = px(pic.taxedTo);
  const xtLabel = inside(xt, textWidth('Income liable to tax', 9.5));
  const diamond = (x: number, r: number, fill: string) => <path d={`M${x},${BY - r} L${x + r},${BY} L${x},${BY + r} L${x - r},${BY} Z`} fill={fill} />;

  return (
    <div ref={ref} className="relative w-full" onMouseLeave={() => setTip(null)}>
      <svg width={W} height={height} role="img" aria-label={`Income ${money(pic.gross)} across the tax bands`} className="block">
        <defs>
          <pattern id={`${id}-taper`} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={5} height={5} fill="#f5ddc8" /><line x1={0} y1={0} x2={0} y2={5} stroke={TAPER} strokeWidth={1.5} strokeOpacity={0.6} />
          </pattern>
          <pattern id={`${id}-free`} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={5} height={5} fill="rgba(184,217,227,0.4)" /><line x1={0} y1={0} x2={0} y2={5} stroke="#4a90a4" strokeWidth={1.5} strokeOpacity={0.55} />
          </pattern>
          <pattern id={`${id}-pay`} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={5} height={5} fill={ZONE_FILL.netPay} /><line x1={0} y1={0} x2={0} y2={5} stroke={PAY} strokeWidth={1.5} strokeOpacity={0.6} />
          </pattern>
          {(['reliefAtSource', 'giftAid'] as const).map((k) => (
            <pattern key={k} id={`${id}-${k}`} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
              <line x1={0} y1={0} x2={0} y2={5} stroke={EXTENSION[k]} strokeWidth={2} strokeOpacity={0.9} />
            </pattern>
          ))}
          <marker id={`${id}-arrow`} viewBox="0 0 6 6" refX={5} refY={3} markerWidth={6} markerHeight={6} orient="auto-start-reverse">
            <path d="M0,0 L6,3 L0,6 Z" fill={EXTENSION.reliefAtSource} />
          </marker>
        </defs>

        {pic.zones.map((z) => (
          <rect
            key={zoneKey(z)} data-zone={z.kind} data-part={z.part} x={px(z.from)} y={BAR_TOP} width={Math.max(0, px(z.to) - px(z.from))} height={BH}
            fill={z.kind === 'taxFree' ? `url(#${id}-free)` : z.kind === 'netPay' || z.kind === 'salarySacrifice' ? `url(#${id}-pay)` : zoneFill(z)}
            onMouseMove={(e) => setTip({ x: e.nativeEvent.offsetX, lines: zoneTip(z, pic, money) })}
          />
        ))}
        {/* a wider, invisible hover target for slivers, e.g. £360 at the additional rate on £125,500 */}
        {pic.zones.filter((z) => px(z.to) - px(z.from) < MIN_HIT).map((z) => {
          const x = Math.max(PL, Math.min(W - PR - MIN_HIT, (px(z.from) + px(z.to)) / 2 - MIN_HIT / 2));
          return (
            <rect
              key={`hit-${zoneKey(z)}`} data-hit={z.kind} x={x} y={BAR_TOP - 4} width={MIN_HIT} height={BH + 8} fill="transparent"
              onMouseMove={(e) => setTip({ x: e.nativeEvent.offsetX, lines: zoneTip(z, pic, money) })}
            />
          );
        })}
        {/* the parts of the bands there because relief at source and Gift Aid extended them (FAT-84) */}
        {pic.extensions.map((e) => (
          <rect
            key={`ext-${e.kind}-${e.edge}`} data-extension={e.kind} x={px(e.from)} y={BAR_TOP} width={Math.max(2, px(e.to) - px(e.from))} height={BH}
            fill={`url(#${id}-${e.kind})`} stroke={EXTENSION[e.kind]} strokeOpacity={0.9} strokeWidth={1}
            onMouseMove={(ev) => setTip({ x: ev.nativeEvent.offsetX, lines: extensionTip(e, pic, money) })}
          />
        ))}
        {pic.taper && (
          <rect data-zone="taper" x={px(pic.taper.from)} y={BAR_TOP} width={Math.max(0, px(pic.taper.to) - px(pic.taper.from))} height={BH} fill={`url(#${id}-taper)`} pointerEvents="none" />
        )}
        {pic.zones.filter((z) => z.kind === 'taxFree').map((z) => (
          <line key={`edge-${z.kind}`} x1={px(z.from)} x2={px(z.from)} y1={BAR_TOP - 4} y2={BAR_BOT + 4} stroke="#4a90a4" strokeWidth={1.5} />
        ))}
        {/* where dividends start: they are taxed after all other income */}
        {pic.dividends && (
          <line data-edge="dividends" x1={px(pic.savingsTo)} x2={px(pic.savingsTo)} y1={BAR_TOP - 4} y2={BAR_BOT + 4} stroke={DIVIDENDS} strokeOpacity={0.6} strokeWidth={1.5} />
        )}
        {/* where savings interest starts: it is taxed after the other income */}
        {pic.savings && pic.savings.savingsIncome > 0 && (
          <line data-edge="savings" x1={px(pic.propertyTo)} x2={px(pic.propertyTo)} y1={BAR_TOP - 4} y2={BAR_BOT + 4} stroke={SAVINGS} strokeOpacity={0.6} strokeWidth={1.5} />
        )}

        {/* where property income starts: it is taxed after other non-savings income */}
        {pic.property && pic.property.propertyIncome > 0 && (
          <line data-edge="property" x1={px(pic.nonSavingsTo)} x2={px(pic.nonSavingsTo)} y1={BAR_TOP - 4} y2={BAR_BOT + 4} stroke={PROPERTY} strokeOpacity={0.6} strokeWidth={1.5} />
        )}

        {zoneLabels}
        {taperLabel}

        {/* total income marker */}
        <line data-marker="total" x1={xTot} x2={xTot} y1={BAR_TOP - 8} y2={BAR_BOT + 8} stroke={GREEN} strokeWidth={2} />
        {diamond(xTot, 5, GREEN)}
        <text x={W - PR} y={GROSS_Y1} textAnchor="end" fontSize={10.5} fontWeight={500} fill={GREEN}>{money(pic.gross)}</text>
        <text x={W - PR} y={GROSS_Y2} textAnchor="end" fontSize={9} fontWeight={300} fill={HINT}>Total income</text>

        {/* where income liable to tax ends (before the personal allowance: not "taxable income" in the tax sense), and tax-free or untaxed income follows */}
        {hasTaxable && (
          <>
            <line x1={xt} x2={xt} y1={BAR_TOP - 6} y2={BAR_BOT + 6} stroke={TAXABLE} strokeWidth={1.5} strokeDasharray="4 3" />
            {diamond(xt, 4, TAXABLE)}
            <text x={xtLabel} y={TAXABLE_Y} textAnchor="middle" fontSize={9.5} fontWeight={600} fill={TAXABLE}>{money(pic.taxedTo)}</text>
            <text x={xtLabel} y={TAXABLE_Y + 12} textAnchor="middle" fontSize={8.5} fontWeight={300} fill={HINT}>Income liable to tax</text>
          </>
        )}

        {/* adjusted net income: taxable income less the gross relief at source contributions and Gift Aid (ITA 2007 s58) */}
        {ani && (
          <g data-marker="adjusted-net-income">
            {/* end ticks, not a line up to the bar: the taxable income label sits between */}
            <line x1={xa} x2={xa} y1={ANI_Y - 5} y2={ANI_Y + 5} stroke={EXTENSION.reliefAtSource} strokeWidth={1.25} />
            <line x1={px(pic.taxedTo)} x2={px(pic.taxedTo)} y1={ANI_Y - 5} y2={ANI_Y + 5} stroke={EXTENSION.reliefAtSource} strokeWidth={1.25} />
            {px(pic.taxedTo) - xa > 8 && (
              <line x1={xa + 1} x2={px(pic.taxedTo) - 1} y1={ANI_Y} y2={ANI_Y} stroke={EXTENSION.reliefAtSource} strokeWidth={1.25} markerStart={`url(#${id}-arrow)`} markerEnd={`url(#${id}-arrow)`} />
            )}
            <text x={inside((xa + px(pic.taxedTo)) / 2, textWidth(aniText, 9))} y={ANI_Y - 4} textAnchor="middle" fontSize={9} fontWeight={500} fill={EXTENSION.reliefAtSource}>{aniText}</text>
            <text x={inside(xa, textWidth(`${money(ani.at)} adjusted net income`, 9))} y={ANI_Y + 16} textAnchor="middle" fontSize={9} fontWeight={600} fill={EXTENSION.reliefAtSource}>{money(ani.at)} adjusted net income</text>
            <text x={inside(xa, textWidth('for the personal allowance taper', 8.5))} y={ANI_Y + 27} textAnchor="middle" fontSize={8.5} fontWeight={300} fill={HINT}>for the personal allowance taper</text>
          </g>
        )}

        {ticks}
      </svg>
      {tip && (
        <div
          role="tooltip" className="pointer-events-none absolute z-20 w-[230px] -translate-y-full rounded-md bg-ink px-3 py-2 text-[11px] leading-[1.6] text-white shadow-[0_4px_16px_rgba(0,0,0,.3)]"
          style={{ left: Math.max(0, Math.min(W - 230, tip.x - 115)), top: BAR_TOP - 10 }}
        >
          {tip.lines.map((l, i) => <div key={i} className="whitespace-pre">{l}</div>)}
        </div>
      )}
    </div>
  );
}

function Legend({ taper, taxable, property, savings, dividends, free, pay, reliefAtSource, giftAid }: {
  taper: number | null | false; taxable: boolean; property: boolean; savings: boolean; dividends: boolean; free: boolean;
  pay: boolean; reliefAtSource: boolean; giftAid: boolean;
}) {
  const hatch = (line: string, fill: string) => ({ background: `repeating-linear-gradient(45deg, ${line} 0, ${line} 1.5px, transparent 0, transparent 4px), ${fill}` });
  return (
    <div className="mb-3.5 flex flex-wrap gap-4 text-[11px] text-ink-2">
      <span className="flex items-center gap-1.5"><span className="h-0.5 w-[18px]" style={{ background: GREEN }} />Total income</span>
      {taxable && <span className="flex items-center gap-1.5"><span className="w-[18px] border-t-2 border-dashed" style={{ borderColor: TAXABLE }} />Income liable to tax, before the personal allowance (dashed line)</span>}
      {property && <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-3.5 rounded-sm" style={{ background: `linear-gradient(90deg, ${ZONE_FILL.propertyNil} 50%, ${ZONE_FILL.property} 50%)` }} />Property income (taxed after other income)</span>}
      {savings && <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-3.5 rounded-sm" style={{ background: `linear-gradient(90deg, ${ZONE_FILL.savingsNil} 50%, ${ZONE_FILL.savings} 50%)` }} />Savings interest (taxed after other income)</span>}
      {dividends && <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-3.5 rounded-sm" style={{ background: `linear-gradient(90deg, ${ZONE_FILL.dividendsNil} 50%, ${ZONE_FILL.dividends} 50%)` }} />Dividends (taxed after all other income)</span>}
      {free && <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-3.5 rounded-sm" style={hatch('#4a90a4', '#b8d9e3')} />Tax-free income</span>}
      {pay && <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-3.5 rounded-sm" style={hatch(PAY, ZONE_FILL.netPay)} />Pension contributions from pay (salary sacrifice, net pay)</span>}
      {reliefAtSource && <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-3.5 rounded-sm border" style={{ ...hatch(EXTENSION.reliefAtSource, 'transparent'), borderColor: EXTENSION.reliefAtSource }} />Pension relief (band extension)</span>}
      {giftAid && <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-3.5 rounded-sm border" style={{ ...hatch(EXTENSION.giftAid, 'transparent'), borderColor: EXTENSION.giftAid }} />Gift Aid relief (band extension)</span>}
      {taper !== false && <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-3.5 rounded-sm" style={hatch(TAPER, '#f5ddc8')} />Allowance taper{taper != null ? ` (${formatRate(taper)} effective rate)` : ''}</span>}
    </div>
  );
}

/** The taper's effective rate for the legend: false if no bar has it, null if the bars don't share one. */
function legendTaper(pics: TaxBandPicture[]): number | null | false {
  const rates = [...new Set(pics.filter((p) => p.taper).map((p) => p.taper!.effective))];
  return rates.length === 0 ? false : rates.length === 1 ? rates[0] : null;
}

/** Each client's income across the tax bands for the year. */
export function TaxBandChart({ year, rows, clients, k, avatar }: {
  year: ProjectionYear; rows: IncomeSourceRow[]; clients: Person[]; k: number; avatar: (personId: string) => ReactNode;
}) {
  const money = (v: number) => formatPounds(v / k);
  const pictures = clients.map((c) => ({ c, pic: taxBandPicture(year, rows, c.id) })).filter((x) => x.pic) as { c: Person; pic: TaxBandPicture }[];
  if (pictures.length === 0) return <p className="py-1 text-[13px] text-ink-muted">No income this year.</p>;
  return (
    <div>
      <Legend
        taper={legendTaper(pictures.map((x) => x.pic))}
        property={pictures.some((x) => x.pic.property != null)}
        savings={pictures.some((x) => x.pic.zones.some((z) => z.kind === 'savingsNil' || z.kind === 'savings'))}
        dividends={pictures.some((x) => x.pic.dividends != null)}
        taxable={pictures.some((x) => x.pic.taxedTo < x.pic.gross - 0.005)}
        free={pictures.some((x) => x.pic.zones.some((z) => z.kind === 'taxFree'))}
        pay={pictures.some((x) => x.pic.zones.some((z) => z.kind === 'netPay' || z.kind === 'salarySacrifice'))}
        reliefAtSource={pictures.some((x) => x.pic.extensions.some((e) => e.kind === 'reliefAtSource'))}
        giftAid={pictures.some((x) => x.pic.extensions.some((e) => e.kind === 'giftAid'))}
      />
      {pictures.map(({ c, pic }, i) => (
        <div key={c.id} aria-label={`${c.firstName}’s income and tax bands`} role="group" className={i > 0 ? 'mt-5 border-t-[0.5px] border-line pt-5' : 'mb-5'}>
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-ink-3">{avatar(c.id)}{c.firstName} — gross income {money(pic.gross)}</div>
          <PersonBar pic={pic} money={money} />
        </div>
      ))}
      <p className="mt-1 text-[10px] text-ink-muted">
        Hover over a bar for each band’s figures. Every bar runs from £0 to that person’s total income, so the bars show how each income splits across the bands, not who earns more. Salary sacrifice is pay given up, so it sits past the total; net pay contributions are pay that isn’t taxed. The bands hatched over are there because relief at source contributions and Gift Aid extended them: income there is taxed at the lower rate.
      </p>
    </div>
  );
}
