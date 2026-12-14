import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from '../../src/app/cashflow/auth/AuthProvider';
import { CashFlowRoutes } from '../../src/app/cashflow/CashFlowApp';
import { RepositoryProvider } from '../../src/app/cashflow/data/RepositoryProvider';
import { AccountBar } from '../../src/app/cashflow/shell/AccountBar';
import { signedIn } from '../../tests/cashflow/renderCashFlow';
import {
  fakeRepository, makeCase, makeClient, makeIncome, makePerson, makeProfile, makeRelationship, makeScenario, makeStatePension, makeDbPension, makeAnnuity, makeDcPension, makeCashAccount, makeProperty, makeInvestment, makeScenarioEvent, makeContribution, makeStudentLoan, makeOutgoing, makeLiability, makePolicy, OWNER,
} from '../../tests/cashflow/fakeRepository';
import '../../src/styles/index.css';
import { KitGallery } from './KitGallery';
import { HomeDashboard } from '../../src/app/cashflow/home/HomeDashboard';

// A sample household with fixed ids, so screens have stable addresses:
// / (Home), /cash-flow (clients) and onwards; /kit shows every shared component.
const id = (n: number) => `00000000-0000-4000-8000-1000000000${String(n).padStart(2, '0')}`;
const smith = makeClient({ id: id(1), name: 'Smith household', adviserReference: 'SMI-001' });
const ann = makePerson(smith.id, { id: id(2), firstName: 'Ann', lastName: 'Smith', dateOfBirth: '1981-03-14', sex: 'female', isClient: true });
const bob = makePerson(smith.id, { id: id(3), firstName: 'Bob', lastName: 'Smith', dateOfBirth: '1978-09-02', sex: 'male', isClient: true });
const model = makeCase(smith.id, { id: id(4), name: 'Model 2026', status: 'active' });
const base = makeScenario(model.id, { id: id(5) });
const retireEarly = makeScenario(model.id, { id: id(6), name: 'Retire at 60', isBase: false, sortOrder: 1 });

const patel = makeClient({ id: id(7), name: 'Patel household', adviserReference: 'PAT-002' });
const ravi = makePerson(patel.id, { id: id(8), firstName: 'Ravi', lastName: 'Patel', dateOfBirth: '1963-06-21', sex: 'male', isClient: true });
const patelCase = makeCase(patel.id, { id: id(9), name: 'Review 2026', status: 'draft' });

const data = {
  clients: [smith, patel, makeClient({ name: 'Okafor household', adviserReference: 'OKA-003' })],
  people: [ann, bob, ravi],
  relationships: [makeRelationship(smith.id, ann.id, bob.id)],
  cases: [model, patelCase],
  scenarios: [base, retireEarly, makeScenario(patelCase.id, { id: id(10) })],
  clientOpens: [
    { clientId: smith.id, ownerId: OWNER, lastOpenedAt: '2026-12-05T17:30:00Z' },
    { clientId: patel.id, ownerId: OWNER, lastOpenedAt: '2026-11-24T15:00:00Z' },
  ],
  profiles: [makeProfile(model, ann.id, { ageAtDeath: 95, pensionProtection: 'fp2016', lsaUsed: 25_000, lsdbaUsed: 25_000 }), makeProfile(model, bob.id, { ageAtDeath: 92, unusedAa1: 20_000, unusedAa2: 15_000, unusedAa3: null })],
  incomes: [
    makeIncome(model, ann.id, { id: id(20), description: 'Acme Ltd salary', amount: 60_000, endTaxYear: 2045, employment: {} }),
    makeIncome(model, bob.id, {
      incomeType: 'self_employment', description: 'Consultancy', amount: 20_000, escalationType: 'cpi', endTaxYear: 2042, selfEmployment: {},
    }),
    // Ravi is an owner-director (FAT-76): salary to the allowance, the rest as dividends
    makeIncome(patelCase, ravi.id, { description: 'Patel Ltd salary', amount: 12_570, escalationType: 'none', employment: { isDirector: true } }),
    makeIncome(patelCase, ravi.id, { incomeType: 'company_dividend', description: 'Patel Ltd', amount: 50_000, escalationType: 'none' }),
    // this rent has no property in the case, so the engine leaves it out with a warning: Home's "Needs attention"
    makeIncome(patelCase, null, { incomeType: 'rental', description: 'Flat', amount: 9_000, escalationType: 'cpi' }),
    // the Smiths let a flat they own 70/30 (FAT-78): £1,100 a month, one void month, £2,400 expenses
    makeIncome(model, null, {
      incomeType: 'rental', description: 'Flat 3 rent', amount: 1_100, frequency: 'monthly', escalationType: 'rental',
      rental: { propertyAssetId: id(13), voidMonths: 1, annualExpenses: 2_400 },
    }),
    // and a lodger in their home (FAT-79): £600 a month, £3,600 each, inside each one's halved rent-a-room limit
    makeIncome(model, null, {
      incomeType: 'rental', description: 'Lodger', amount: 600, frequency: 'monthly', escalationType: 'rental',
      rental: { propertyAssetId: id(14), voidMonths: 0, annualExpenses: 0, rentARoom: true },
    }),
  ],
  // the home as joint tenants, and the buy-to-let as tenants in common
  properties: [
    makeProperty(model, ann.id, {
      id: id(14), name: '12 Elm Road', propertyUse: 'main_residence', value: 650_000, purchasePrice: 395_000, purchaseDate: '2012-07-20', purchaseCosts: 18_000,
      jointTenancy: true, owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }],
    }),
    makeProperty(model, ann.id, {
      id: id(13), name: 'Flat 3, Quay Street', value: 240_000, growthRate: 0.025, purchasePrice: 165_000, purchaseDate: '2017-03-01',
      // lived in for two years before it was let (FAT-90): partial private residence relief on a sale
      capitalImprovements: 12_000, residencePeriods: [{ fromDate: '2017-03-01', toDate: '2019-03-01' }],
      owners: [{ personId: ann.id, share: 0.7 }, { personId: bob.id, share: 0.3 }],
    }),
  ],
  statePensions: [
    makeStatePension(model, ann.id, { forecastWeekly: 221.2, weeklyAsAt: '2026-06-01' }),
    makeStatePension(model, bob.id, { qualifyingYears: 24, qualifyingYearsAsAt: '2026-06-01', deferralYears: 1 }),
  ],
  dbPensions: [
    makeDbPension(model, ann.id, { id: id(11),
      schemeName: 'NHS Pension Scheme', annualPension: 14_000, startAgeYears: 62, revaluationCap: 0.025, increaseCap: 0.025,
      earlyRetirementFactor: 0.04, commutationFactor: 12, taxFreeCash: 'maximum',
    }),
  ],
  // "Retire at 60" takes Ann's NHS pension at 60 (the scheme's default: 62), with the most tax-free cash
  scenarioEvents: [
    makeScenarioEvent(retireEarly, {
      eventType: 'take_db_pension', personId: ann.id, dbPensionId: id(11),
      params: { startAgeYears: 60, startAgeMonths: 0, taxFreeCash: 'maximum', taxFreeCashAmount: null },
    }),
    // Ann's SIPP: in the base scenario, drawdown from 60 (the whole pot, then £15,000 a year rising with CPI);
    // retiring at 60, UFPLS of £20,000 a year from 57 instead
    makeScenarioEvent(base, {
      eventType: 'dc_drawdown', personId: ann.id, dcPensionId: id(12), triggerKind: 'age', triggerValue: 60,
      params: { crystallise: 'all', crystalliseAmount: null, annualIncome: 15_000, endAge: null, increase: 'cpi', increaseRate: null },
    }),
    makeScenarioEvent(retireEarly, {
      eventType: 'dc_ufpls', personId: ann.id, dcPensionId: id(12), triggerKind: 'age', triggerValue: 57,
      params: { annualAmount: 20_000, endAge: null, increase: 'none', increaseRate: null },
    }),
    // the joint share portfolio: £15,000 a year 2030/31 to 2033/34 rising with CPI in the base scenario;
    // retiring at 60, everything sold in 2030/31
    makeScenarioEvent(base, {
      eventType: 'investment_sale', investmentId: id(22), triggerKind: 'tax_year', triggerValue: 2030,
      params: { sell: 'amount', amount: 15_000, endTaxYear: 2033, increase: 'cpi', increaseRate: null },
    }),
    makeScenarioEvent(retireEarly, {
      eventType: 'investment_sale', investmentId: id(22), triggerKind: 'tax_year', triggerValue: 2030,
      params: { sell: 'all', amount: null, endTaxYear: null, increase: 'none', increaseRate: null },
    }),
    // retiring at 60, the buy-to-let flat is sold in 2032/33 at its projected value (FAT-90)
    // FAT-103: Ann pays £15,000 a year into her ISA from cash, rising with CPI; the household saves £200 a month into
    // the joint easy saver from surplus income
    makeScenarioEvent(base, {
      eventType: 'account_payment', personId: ann.id, targetAssetId: id(24), triggerKind: 'tax_year', triggerValue: 2026,
      params: { amount: 15_000, frequency: 'annual', endTaxYear: 2040, increase: 'cpi', increaseRate: null, paidFrom: 'cash' },
    }),
    makeScenarioEvent(base, {
      eventType: 'account_payment', personId: null, targetAssetId: id(25), triggerKind: 'tax_year', triggerValue: 2026,
      params: { amount: 200, frequency: 'monthly', endTaxYear: null, increase: 'none', increaseRate: null, paidFrom: 'surplus' },
    }),
    makeScenarioEvent(retireEarly, {
      eventType: 'property_sale', propertyId: id(13), triggerKind: 'tax_year', triggerValue: 2032,
      params: { price: null, saleCostsRate: null },
    }),
  ],
  // Ann's SIPP, part crystallised, with its own growth and a charge; Bob's workplace pot on the settings
  dcPensions: [
    makeDcPension(model, ann.id, { id: id(12), provider: 'Acme SIPP', pensionType: 'sipp', fundValue: 250_000, crystallisedValue: 40_000, growthRate: 0.06, annualCharge: 0.0075 }),
    makeDcPension(model, bob.id, { id: id(21), provider: 'Bright Workplace Pension', pensionType: 'workplace', fundValue: 85_000 }),
  ],
  // FAT-82: Ann sacrifices 5% of salary into her SIPP with 3% from Acme; Bob (self-employed) pays £200 a month net. FAT-83: Ann gives £50 a month to Oxfam with Gift Aid
  contributions: [
    makeContribution(model, { personId: ann.id, assetId: id(12), method: 'salary_sacrifice', employmentIncomeId: id(20), employeeBasis: 'percent', employeeValue: 0.05, employerBasis: 'percent', employerValue: 0.03 }),
    makeContribution(model, { personId: bob.id, assetId: id(21), method: 'relief_at_source', employeeBasis: 'amount', employeeValue: 200, employeeAmountIsNet: true, frequency: 'monthly' }),
    makeContribution(model, { personId: ann.id, method: 'gift_aid', charityName: 'Oxfam', employeeBasis: 'amount', employeeValue: 50, employeeAmountIsNet: true, frequency: 'monthly' }),
  ],
  // FAT-86: Ann repays a Plan 2 loan through PAYE; Bob (self-employed) a Postgraduate Loan through self-assessment
  studentLoans: [
    makeStudentLoan(model, { personId: ann.id, plan: 'plan_2', balance: 38_000, balanceAsAt: '2026-04-05', firstRepaymentTaxYear: 2016 }),
    makeStudentLoan(model, { personId: bob.id, plan: 'postgraduate', balance: 12_000, balanceAsAt: '2026-04-05', firstRepaymentTaxYear: 2020 }),
  ],
  // FAT-100: the Spending board's household spending
  // FAT-101: a joint mortgage on the home, fixed then the base rate, and a credit card cleared each month; FAT-102: an
  // interest-only buy-to-let mortgage on the flat (£4,800 of interest a year, Section 24 relief)
  liabilities: [
    makeLiability(model, ann.id, {
      id: id(26), category: 'mortgage', name: 'Example Building Society', balance: 115_000, balanceAsAt: '2026-04-01', interestRate: 0.039, securedOnAssetId: id(14),
      repaymentType: 'repayment', termEnd: '2036-03-01', fixedUntil: '2028-06-01', reversion: 'base', reversionMargin: 0.015, monthlyPayment: null, ercRate: 0.03,
      owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }],
    }),
    makeLiability(model, ann.id, {
      category: 'mortgage', name: 'Buy-to-let mortgage', balance: 120_000, balanceAsAt: '2026-04-01', interestRate: 0.04, securedOnAssetId: id(13),
      repaymentType: 'interest_only', termEnd: '2042-03-01', monthlyPayment: null, owners: [{ personId: ann.id, share: 0.7 }, { personId: bob.id, share: 0.3 }],
    }),
    makeLiability(model, ann.id, { category: 'credit_card', name: 'Credit card', balance: 2_400, interestRate: 0.239, monthlyPayment: null, clearedMonthly: true }),
  ],
  // FAT-104: the Protection board's policies: Bob's mortgage life cover, Ann's income protection, joint critical illness
  protectionPolicies: [
    makePolicy(model, bob.id, {
      lifeKind: 'decreasing_term', coverAmount: 140_000, coverFallsWith: 'mortgage', fallsWithLiabilityId: id(26), endDate: '2036-03-01', premiumAmount: 30, payoutTo: 'clear_mortgage',
    }),
    makePolicy(model, ann.id, {
      policyType: 'income_protection', lifeKind: null, coverAmount: null, endDate: null, benefitAmount: 2_500, waitingWeeks: 13, benefitPeriod: 'to_age', endAge: 60,
      benefitIncrease: 'level', ownOccupation: true, premiumAmount: 45, inTrust: null, payoutTo: null,
    }),
    makePolicy(model, ann.id, {
      policyType: 'critical_illness', lifeKind: null, basis: 'joint_first', lives: [ann.id, bob.id], coverAmount: 60_000, coverShape: 'level', endDate: '2041-04-01',
      childrenCover: false, premiumAmount: 20, inTrust: null, payoutTo: null,
    }),
  ],
  outgoings: [
    makeOutgoing(model, { description: 'Household bills', category: 'housing', amount: 6_000 }),
    makeOutgoing(model, { description: 'Food and groceries', amount: 9_600, survivorShare: 0.7 }),
    makeOutgoing(model, { description: 'Cars and transport', amount: 6_000, steps: [{ fromKind: 'retirement', fromTaxYear: null, fromAge: null, personId: null, amount: 3_000 }] }),
    makeOutgoing(model, { description: 'Replace the car', kind: 'repeating', category: 'asset_purchases', amount: 25_000, everyYears: 6, endKind: 'age', endAge: 75, endAgePersonId: ann.id }),
    makeOutgoing(model, { description: 'Financial advice fees', category: 'professional_fees', amount: 2_000, escalationType: 'rpi' }),
    makeOutgoing(model, { description: 'Holidays', isEssential: false, amount: 8_000, steps: [{ fromKind: 'retirement', fromTaxYear: null, fromAge: null, personId: null, amount: 9_000 }, { fromKind: 'age', fromTaxYear: null, fromAge: 75, personId: bob.id, amount: 4_000 }] }),
    makeOutgoing(model, { description: 'Eating out', isEssential: false, amount: 300, frequency: 'monthly' }),
    makeOutgoing(model, { description: 'Kitchen and bathroom', kind: 'one_off', category: 'housing', isEssential: false, amount: 20_000, frequency: 'once', startKind: 'tax_year', startTaxYear: 2029 }),
    makeOutgoing(model, { description: 'Help Amy buy a home', kind: 'gift', category: 'gifts_support', isEssential: false, amount: 50_000, frequency: 'once', startKind: 'tax_year', startTaxYear: 2032, escalationType: 'none', gift: { recipientPersonId: null, recipientName: 'Amy Smith', treatment: 'pet' } }),
  ],
  // a joint easy access account at 4.5%, Ann's cash ISA on the cash interest setting
  cashAccounts: [
    makeCashAccount(model, ann.id, { id: id(25), name: 'Nationwide Easy Saver', balance: 60_000, interestRate: 0.045, owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }] }),
    makeCashAccount(model, ann.id, { name: 'Marcus Cash ISA', balance: 20_000, isCashIsa: true }),
  ],
  // general investment accounts (FAT-89): a joint portfolio with a 2% yield reinvested and 0.45% charges; Bob's
  // income fund paying out 4%, at its own 5.5%
  investments: [
    makeInvestment(model, ann.id, {
      id: id(22), name: 'Hargreaves Lansdown share portfolio', value: 180_000, baseCost: 110_000, yieldRate: 0.02, annualCharge: 0.0045,
      owners: [{ personId: ann.id, share: 0.5 }, { personId: bob.id, share: 0.5 }],
    }),
    makeInvestment(model, ann.id, { id: id(24), name: 'Vanguard stocks and shares ISA', wrapper: 'isa', value: 45_000, baseCost: 0 }),
    makeInvestment(model, bob.id, { id: id(23), name: 'Vanguard income fund', value: 40_000, baseCost: 36_000, growthRate: 0.055, yieldRate: 0.04, incomeTreatment: 'distribute' }),
  ],
  // Ravi (born 1963) already has an RPI annuity capped at 5%
  annuities: [
    makeAnnuity(patelCase, ravi.id, { provider: 'Acme Life', annualAmount: 4_800, increaseType: 'rpi', increaseCap: 0.05, guaranteeYears: 5 }),
  ],
};

const fake = fakeRepository(data);

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <AuthProvider auth={signedIn()}>
      <RepositoryProvider repository={fake.repository}>
        <div className="flex h-full flex-col">
          <AccountBar />
          <div className="min-h-0 flex-1 overflow-auto">
            <Routes>
              <Route path="/cash-flow/*" element={<CashFlowRoutes />} />
              <Route path="/" element={<HomeDashboard />} />
              <Route path="/kit" element={<KitGallery />} />
              <Route path="*" element={<Navigate to="/cash-flow" replace />} />
            </Routes>
          </div>
        </div>
      </RepositoryProvider>
    </AuthProvider>
  </BrowserRouter>,
);
