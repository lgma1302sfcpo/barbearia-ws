type ServicePayment = {
  payment: string;
  amount_cents: number;
  distribution?: string;
};

// 'split' = 60% profissional / 40% barbearia; 'shop' = 100% barbearia;
// 'professional' = 100% profissional.
export function professionalRate(distribution?: string) {
  if (distribution === 'shop') return 0;
  if (distribution === 'professional') return 1;
  return 0.6;
}

export function professionalShare(item: ServicePayment) {
  return item.amount_cents * professionalRate(item.distribution);
}

export function distributionAdjustment(items: readonly ServicePayment[]) {
  return items.reduce((sum, item) => item.payment === 'Não pagou'
    ? sum - unpaidShopShare(item)
    : sum + professionalShare(item) - item.amount_cents * 0.6, 0);
}

export function unpaidShopShare(item: ServicePayment) {
  return Math.round(item.amount_cents - professionalShare(item));
}

export function pixFlavioPaidShare(items: readonly ServicePayment[]) {
  return items.reduce(
    (sum, item) => item.payment === 'PIX FLAVIO'
      ? sum + professionalShare(item)
      : sum,
    0,
  );
}

export function professionalBalance(total: number, expenses = 0, paidShare = 0, adjustment = 0, tips = 0) {
  return (total - tips) * 0.6 + tips + adjustment - expenses - paidShare;
}

export function shopServiceShare(total: number, adjustment = 0) {
  // The adjustment already transfers unpaid shop shares from the professional.
  return total * 0.4 - adjustment;
}

type DailyService = ServicePayment & {
  id: number;
  professional: string;
  client: string;
  time: string;
  tip_cents?: number;
};

type DailySummaryInput = {
  appointments: readonly DailyService[];
  monthlyCuts: readonly DailyService[];
  expenses: readonly { professional: string | null; amount_cents: number }[];
  sales: readonly { quantity: number; unit_price_cents: number }[];
};

type DailySummaryEntry = {
  key: string;
  tone: 'note' | 'tip' | 'warning';
  text: string;
};

const summaryMoney = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});
const summaryAmount = (cents: number) => summaryMoney.format(cents / 100);

export function buildDailySummary({ appointments, monthlyCuts, expenses, sales }: DailySummaryInput) {
  const entries: DailySummaryEntry[] = [];
  const services = [
    ...appointments.map((item) => ({ ...item, kind: 'appointment' })),
    ...monthlyCuts.map((item) => ({ ...item, kind: 'monthly' })),
  ].sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id || a.kind.localeCompare(b.kind));

  if (services.length > 0) {
    const unpaid = services.filter((item) => item.payment === 'Não pagou').length;
    entries.push({
      key: 'appointments',
      tone: 'note',
      text: `${services.length} atendimento${services.length === 1 ? '' : 's'} no dia: ${services.length - unpaid} pago${services.length - unpaid === 1 ? '' : 's'} e ${unpaid} não pago${unpaid === 1 ? '' : 's'}.`,
    });
  }

  for (const professional of new Set(appointments.map((item) => item.professional))) {
    const tips = appointments
      .filter((item) => item.professional === professional)
      .reduce((sum, item) => sum + (item.tip_cents || 0), 0);
    if (tips > 0) entries.push({
      key: `tips-${professional}`,
      tone: 'tip',
      text: `${professional} recebeu ${summaryAmount(tips)} de caixinha, já somados integralmente ao repasse dele.`,
    });
  }

  services.forEach((item, index) => {
    const client = item.client.trim();
    const label = item.kind === 'monthly'
      ? `Plano mensal${client && client !== 'Cliente' ? ` de ${client}` : ''}`
      : `${index + 1}º cliente do dia${client && client !== 'Cliente' ? ` (${client})` : ''}`;
    if (item.payment === 'Não pagou') {
      const deduction = unpaidShopShare(item);
      entries.push({
        key: `unpaid-${item.kind}-${item.id}`,
        tone: 'warning',
        text: deduction > 0
          ? `${label} não pagou. ${summaryAmount(deduction)} descontados do repasse de ${item.professional}, como parte da barbearia a compensar.`
          : item.amount_cents > 0
            ? `${label} não pagou. O serviço é 100% de ${item.professional}, então não há desconto no repasse.`
            : `${label} não pagou e está sem valor. Informe o preço para calcular o desconto no repasse de ${item.professional}.`,
      });
    } else if (item.payment === 'Misto') {
      entries.push({
        key: `mixed-${item.kind}-${item.id}`,
        tone: 'note',
        text: `${label}, atendido por ${item.professional}, pagou ${summaryAmount(item.amount_cents)} com pagamento misto, já incluídos nos valores do dia.`,
      });
    }
  });

  const pixPaid = pixFlavioPaidShare(services);
  if (pixPaid > 0) entries.push({
    key: 'pix-flavio',
    tone: 'note',
    text: `${summaryAmount(pixPaid)} do repasse de Flávio já foram pagos via PIX FLAVIO e descontados do valor a repassar.`,
  });

  for (const professional of new Set(expenses.map((item) => item.professional))) {
    const amount = expenses
      .filter((item) => item.professional === professional)
      .reduce((sum, item) => sum + item.amount_cents, 0);
    if (amount > 0) entries.push({
      key: `expenses-${professional ?? 'shop'}`,
      tone: professional ? 'warning' : 'note',
      text: professional
        ? `${professional} teve ${summaryAmount(amount)} em gastos, já descontados do repasse dele.`
        : `A barbearia teve ${summaryAmount(amount)} em gastos registrados no dia.`,
    });
  }

  const drinks = sales.reduce((sum, item) => sum + item.quantity, 0);
  if (drinks > 0) entries.push({
    key: 'beverages',
    tone: 'note',
    text: `${drinks} bebida${drinks === 1 ? '' : 's'} vendida${drinks === 1 ? '' : 's'} no dia, totalizando ${summaryAmount(sales.reduce((sum, item) => sum + item.quantity * item.unit_price_cents, 0))}.`,
  });

  return entries;
}

type MonthlyService = ServicePayment & {
  professional: string;
  tip_cents?: number;
};

type MonthlySummaryInput = {
  appointments: readonly (MonthlyService & { date: string })[];
  monthlyCuts: readonly (MonthlyService & { start_date: string })[];
  expenses: readonly { date: string; professional: string | null; amount_cents: number }[];
  beverageSales: readonly { date: string; quantity: number; unit_price_cents: number }[];
};

const sumBy = <T>(items: readonly T[], value: (item: T) => number) =>
  items.reduce((sum, item) => sum + value(item), 0);

// Rounded per service, so professional + shop always equals the service price.
const paidProfessionalShare = (item: ServicePayment) =>
  Math.round(professionalShare(item));

function summarizePeriod({ appointments, monthlyCuts, expenses, beverageSales }: MonthlySummaryInput) {
  const services: MonthlyService[] = [...appointments, ...monthlyCuts];
  const expensesOf = (professional: string | null) =>
    sumBy(expenses.filter((item) => item.professional === professional), (item) => item.amount_cents);

  const person = (name: string) => {
    const own = services.filter((item) => item.professional === name);
    const paid = own.filter((item) => item.payment !== 'Não pagou');
    const unpaidItems = own.filter((item) => item.payment === 'Não pagou');
    const gross = sumBy(paid, (item) => item.amount_cents);
    const share = sumBy(paid, paidProfessionalShare);
    const tips = sumBy(own, (item) => item.tip_cents || 0);
    const unpaid = sumBy(unpaidItems, unpaidShopShare);
    const ownExpenses = expensesOf(name);
    // All PIX FLAVIO payments land with Flávio, whoever did the service.
    const pixPaid = name === 'Flávio'
      ? sumBy(services.filter((item) => item.payment === 'PIX FLAVIO'), paidProfessionalShare)
      : 0;
    return {
      count: own.length,
      unpaidCount: unpaidItems.length,
      gross,
      share,
      shopShare: gross - share,
      shopOnly: sumBy(paid.filter((item) => item.distribution === 'shop'), (item) => item.amount_cents),
      professionalOnly: sumBy(paid.filter((item) => item.distribution === 'professional'), (item) => item.amount_cents),
      tips,
      unpaid,
      expenses: ownExpenses,
      pixPaid,
      final: share + tips - unpaid - ownExpenses - pixPaid,
    };
  };

  const flavio = person('Flávio');
  const fernando = person('Fernando');
  const drinks = sumBy(beverageSales, (item) => item.quantity * item.unit_price_cents);
  const shopShare = flavio.shopShare + fernando.shopShare;
  const shopUnpaid = flavio.unpaid + fernando.unpaid;
  // Professionals' own expenses are already deducted from their payouts.
  const shopExpenses = expensesOf(null);
  return {
    flavio,
    fernando,
    shop: {
      share: shopShare,
      unpaid: shopUnpaid,
      drinks,
      expenses: shopExpenses,
      final: shopShare + shopUnpaid + drinks - shopExpenses,
    },
    services: flavio.gross + fernando.gross,
    count: flavio.count + fernando.count,
    unpaidCount: flavio.unpaidCount + fernando.unpaidCount,
    tips: flavio.tips + fernando.tips,
    drinks,
    expenses: sumBy(expenses, (item) => item.amount_cents),
  };
}

export type PeriodSummary = ReturnType<typeof summarizePeriod>;

export function buildMonthlySummary(data: MonthlySummaryInput) {
  const dates = new Set([
    ...data.appointments.map((item) => item.date),
    ...data.monthlyCuts.map((item) => item.start_date),
    ...data.expenses.map((item) => item.date),
    ...data.beverageSales.map((item) => item.date),
  ]);
  return {
    total: summarizePeriod(data),
    days: Array.from(dates).sort().reverse().map((date) => ({
      date,
      ...summarizePeriod({
        appointments: data.appointments.filter((item) => item.date === date),
        monthlyCuts: data.monthlyCuts.filter((item) => item.start_date === date),
        expenses: data.expenses.filter((item) => item.date === date),
        beverageSales: data.beverageSales.filter((item) => item.date === date),
      }),
    })),
  };
}

type CreatedEntry = { id: number; created_at: string };

// Appointments and monthly plans have separate id sequences, so the order in
// which they were added can only be compared through created_at.
export function orderByCreation<A extends CreatedEntry, M extends CreatedEntry>(
  appointments: readonly A[],
  monthlyCuts: readonly M[],
) {
  return [
    ...appointments.map((item) => ({ kind: 'appointment' as const, key: `appointment-${item.id}`, item })),
    ...monthlyCuts.map((item) => ({ kind: 'monthly' as const, key: `monthly-${item.id}`, item })),
  ].sort((a, b) => a.item.created_at.localeCompare(b.item.created_at) || a.item.id - b.item.id);
}
