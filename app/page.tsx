'use client';

import {
  FormEvent,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  Banknote,
  Beer,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Download,
  LoaderCircle,
  LogOut,
  Pencil,
  Plus,
  ReceiptText,
  Scissors,
  Trash2,
  Users,
  WalletCards,
  X,
} from 'lucide-react';
import { PinGate } from '@/components/pin-gate';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  distributionAdjustment,
  professionalRate,
  unpaidShopShare,
  pixFlavioPaidShare,
  professionalBalance,
  professionalShare,
  shopServiceShare,
  buildDailySummary,
  buildMonthlySummary,
  orderByCreation,
  type PeriodSummary,
} from '@/lib/payment-totals';

type Appointment = {
  id: number;
  date: string;
  professional: 'Flávio' | 'Fernando';
  payment: string;
  service: string;
  client: string;
  amount_cents: number;
  tip_cents: number;
  custom_amount: boolean;
  distribution?: 'split' | 'shop' | 'professional';
  time: string;
  created_at: string;
};
type Product = { id: number; name: string; price_cents: number; stock: number };
type BeverageSale = {
  id: number;
  date: string;
  product_id: number;
  product_name: string;
  client: string;
  quantity: number;
  unit_price_cents: number;
};
type Expense = {
  id: number;
  date: string;
  description: string;
  category: string;
  payment: string;
  amount_cents: number;
  professional: 'Flávio' | 'Fernando' | null;
};
type MonthlyCut = {
  id: number;
  month: string;
  professional: 'Flávio' | 'Fernando';
  payment: string;
  client: string;
  amount_cents: number;
  cuts_total: number;
  cuts_used: number;
  start_date: string;
  last_cut_date: string;
  time: string;
  created_at: string;
};
type DataSet = {
  appointments: Appointment[];
  products: Product[];
  beverageSales: BeverageSale[];
  expenses: Expense[];
  monthlyCuts: MonthlyCut[];
};
type Section = 'atendimentos' | 'mensais' | 'bebidas' | 'gastos' | 'resumo';

const SECTIONS: Section[] = [
  'atendimentos',
  'mensais',
  'bebidas',
  'gastos',
  'resumo',
];
const isSection = (value: string | null): value is Section =>
  value !== null && SECTIONS.includes(value as Section);
const sectionFromUrl = () => {
  if (typeof window === 'undefined') return 'atendimentos';
  const requestedSection = new URLSearchParams(window.location.search).get(
    'aba',
  );
  return isSection(requestedSection) ? requestedSection : 'atendimentos';
};

function currentTime() {
  return new Date().toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

const money = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});
const monthLabel = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const emptyData: DataSet = {
  appointments: [],
  products: [],
  beverageSales: [],
  expenses: [],
  monthlyCuts: [],
};
const today = new Date().toLocaleDateString('en-CA');
const distributionLabel = (distribution?: string) =>
  distribution === 'shop'
    ? '100% barbearia'
    : distribution === 'professional'
      ? '100% profissional'
      : '60% / 40%';
const SERVICE_OPTIONS = [
  { name: 'Corte', cents: 4000 },
  { name: 'Corte + barba', cents: 7000 },
  { name: 'Barba', cents: 4000 },
  { name: 'Luzes', cents: 5000 },
  { name: 'Corte + pigmentação', cents: 7000 },
  { name: 'Corte + alisante', cents: 8000 },
  { name: 'Corte + luzes', cents: 12000 },
  { name: 'Corte + platinado', cents: 18000 },
  { name: 'Corte + barba + pigmentação', cents: 10000 },
  { name: 'Corte + barba + alisante', cents: 9500 },
  { name: 'Corte + luzes + barba', cents: 12000 },
  { name: 'Pezinho + barba', cents: 5500 },
  { name: 'Pezinho', cents: 1500 },
  { name: 'Sobrancelha', cents: 700 },
] as const;
const toCents = (value: string) =>
  Math.round((Number(value.replace(',', '.')) || 0) * 100);
const displayDate = (date: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`));
// Preços especiais nas vésperas de Natal e Ano Novo (24/12 e 31/12).
const HOLIDAY_SERVICE_PRICES: Record<string, number> = {
  Corte: 5000,
  'Corte + barba': 8000,
};
const isHolidayPriceDate = (date: string) => /-12-(24|31)$/.test(date);
const servicePriceOn = (item: { name: string; cents: number }, date: string) =>
  (isHolidayPriceDate(date) ? HOLIDAY_SERVICE_PRICES[item.name] : undefined) ??
  item.cents;
const expectedServicePrice = (service: string, date: string) => {
  const item = SERVICE_OPTIONS.find(
    (option) =>
      option.name.toLocaleLowerCase('pt-BR') ===
      service.trim().toLocaleLowerCase('pt-BR'),
  );
  return item ? servicePriceOn(item, date) : null;
};
const hasPaymentOrPriceIssue = (item: Appointment) =>
  item.payment === 'Não pagou' ||
  (expectedServicePrice(item.service, item.date) !== null &&
    item.amount_cents !== expectedServicePrice(item.service, item.date));
const monthlyProgressTone = (cutsUsed: number) => {
  if (cutsUsed >= 4)
    return {
      badge: 'bg-red-100 text-red-800',
      bar: 'bg-red-600',
    };
  if (cutsUsed === 3)
    return {
      badge: 'bg-amber-100 text-amber-800',
      bar: 'bg-amber-500',
    };
  if (cutsUsed >= 1)
    return {
      badge: 'bg-emerald-100 text-emerald-800',
      bar: 'bg-emerald-600',
    };
  return {
    badge: 'bg-muted text-muted-foreground',
    bar: 'bg-muted-foreground',
  };
};

export default function Home() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [section, setSection] = useState<Section>(sectionFromUrl);
  const [selectedDate, setSelectedDate] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [data, setData] = useState<DataSet>(emptyData);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [recentlyAddedId, setRecentlyAddedId] = useState<number | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const syncSectionWithUrl = useCallback(() => {
    setSection(sectionFromUrl());
  }, []);

  const refresh = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError('');
      try {
        const response = await fetch(`/api/data?month=${month}`);
        if (response.status === 401) {
          setAuthenticated(false);
          return;
        }
        if (!response.ok)
          throw new Error('Não foi possível carregar os lançamentos.');
        const payload = (await response.json()) as DataSet;
        setData(payload);
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : 'Erro ao carregar os dados.',
        );
      } finally {
        setLoading(false);
      }
    },
    [month],
  );

  useEffect(() => {
    void fetch('/api/auth')
      .then(
        async (response) =>
          (await response.json()) as { authenticated?: boolean },
      )
      .then((result) => setAuthenticated(Boolean(result.authenticated)))
      .catch(() => setAuthenticated(false));
  }, []);
  useEffect(() => {
    window.addEventListener('popstate', syncSectionWithUrl);
    return () => window.removeEventListener('popstate', syncSectionWithUrl);
  }, [syncSectionWithUrl]);
  useEffect(() => {
    if (authenticated) void refresh(false);
  }, [authenticated, refresh]);
  useEffect(() => {
    if (authenticated) {
      void fetch('/api/accesses', { method: 'POST' }).catch(() => {});
    }
  }, [authenticated]);

  const navigateToSection = useCallback((nextSection: Section) => {
    setSection(nextSection);
    const url = new URL(window.location.href);
    if (url.searchParams.get('aba') === nextSection) return;
    url.searchParams.set('aba', nextSection);
    window.history.pushState({}, '', url);
  }, []);

  const dayAppointments = data.appointments.filter(
    (item) => item.date === selectedDate,
  );
  const dayMonthlyCuts = data.monthlyCuts.filter(
    (item) => item.start_date === selectedDate,
  );
  const daySales = data.beverageSales.filter(
    (item) => item.date === selectedDate,
  );
  const dayExpenses = data.expenses.filter(
    (item) => item.date === selectedDate,
  );
  const totals = useMemo(() => {
    const dailyServices = [...dayAppointments, ...dayMonthlyCuts];
    const flavioPixPaid = pixFlavioPaidShare(dailyServices);
    const flavioAdjustment = distributionAdjustment(dailyServices.filter((item) => item.professional === 'Flávio'));
    const fernandoAdjustment = distributionAdjustment(dailyServices.filter((item) => item.professional === 'Fernando'));
    const flavioServices = dailyServices
      .filter((item) => item.professional === 'Flávio' && item.payment !== 'Não pagou')
      .reduce((sum, item) => sum + item.amount_cents, 0);
    const flavioTips = dayAppointments
      .filter((item) => item.professional === 'Flávio')
      .reduce((sum, item) => sum + (item.tip_cents || 0), 0);
    const flavio = flavioServices + flavioTips;
    const fernandoServices = dailyServices
      .filter((item) => item.professional === 'Fernando' && item.payment !== 'Não pagou')
      .reduce((sum, item) => sum + item.amount_cents, 0);
    const fernandoTips = dayAppointments
      .filter((item) => item.professional === 'Fernando')
      .reduce((sum, item) => sum + (item.tip_cents || 0), 0);
    const fernando = fernandoServices + fernandoTips;
    const caixinha = dayAppointments.reduce((sum, item) => sum + (item.tip_cents || 0), 0);
    const naoPagou = dailyServices
      .filter((item) => item.payment === 'Não pagou')
      .reduce((sum, item) => sum + unpaidShopShare(item), 0);
    const drinks = daySales.reduce(
      (sum, item) => sum + item.quantity * item.unit_price_cents,
      0,
    );
    const expenses = dayExpenses.reduce(
      (sum, item) => sum + item.amount_cents,
      0,
    );
    const flavioExpenses = dayExpenses
      .filter((item) => item.professional === 'Flávio')
      .reduce((sum, item) => sum + item.amount_cents, 0);
    const fernandoExpenses = dayExpenses
      .filter((item) => item.professional === 'Fernando')
      .reduce((sum, item) => sum + item.amount_cents, 0);
    return {
      flavio,
      fernando,
      services: flavio + fernando,
      caixinha,
      naoPagou,
      drinks,
      expenses,
      flavioExpenses,
      fernandoExpenses,
      flavioPixPaid,
      flavioAdjustment,
      fernandoAdjustment,
      flavioTips,
      fernandoTips,
    };
  }, [dayAppointments, dayMonthlyCuts, daySales, dayExpenses]);

  const monthly = useMemo(() => buildMonthlySummary(data), [data]);

  function changeMonth(offset: number) {
    const value = new Date(`${month}-15T12:00:00Z`);
    value.setUTCMonth(value.getUTCMonth() + offset);
    const next = value.toISOString().slice(0, 7);
    setMonth(next);
    setSelectedDate(`${next}-01`);
  }

  function openEntryForm() {
    const scrollY = window.scrollY;
    const isMobile = window.matchMedia('(max-width: 639px)').matches;
    navigateToSection('atendimentos');
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        if (isMobile)
          document
            .getElementById('entry-form')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else window.scrollTo({ top: scrollY, behavior: 'auto' });
      }),
    );
  }

  async function save(
    payload: Record<string, unknown>,
    success: string,
    method: 'POST' | 'PATCH' = 'POST',
  ) {
    setError('');
    try {
      const scrollY = window.scrollY;
      const shouldRevealAppointment =
        method === 'POST' && payload.entity === 'appointment';
      const response = await fetch('/api/data', {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = (await response.json()) as { id?: number; error?: string };
      if (response.status === 401) {
        setAuthenticated(false);
        return false;
      }
      if (!response.ok) {
        setError(result.error || 'Não foi possível salvar.');
        return false;
      }
      if (method === 'POST' && payload.entity === 'appointment' && result.id) {
        setRecentlyAddedId(Number(result.id));
        window.setTimeout(() => setRecentlyAddedId(null), 3200);
      }
      setNotice(success);
      window.setTimeout(() => setNotice(''), 2600);
      await refresh(true);
      if (!shouldRevealAppointment)
        window.requestAnimationFrame(() =>
          window.requestAnimationFrame(() =>
            window.scrollTo({ top: scrollY, behavior: 'auto' }),
          ),
        );
      return true;
    } catch {
      setError(
        'Não foi possível salvar. Verifique a conexão e tente novamente.',
      );
      return false;
    }
  }

  async function remove(entity: string, id: number) {
    if (
      !window.confirm(
        'Excluir este lançamento? Esta ação não pode ser desfeita.',
      )
    )
      return;
    const response = await fetch(`/api/data?entity=${entity}&id=${id}`, {
      method: 'DELETE',
    });
    if (!response.ok) {
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(result.error || 'Não foi possível excluir o lançamento.');
      return;
    }
    await refresh(true);
  }

  async function logout() {
    setLoggingOut(true);
    try {
      await fetch('/api/auth', { method: 'DELETE' });
      setData(emptyData);
      setAuthenticated(false);
    } finally {
      setLoggingOut(false);
    }
  }

  function exportCsv() {
    const rows = [
      ['Data', 'Profissional', 'Pagamento', 'Serviço', 'Cliente', 'Valor', 'Distribuição'],
      ...data.appointments.map((item) => [
        item.date,
        item.professional,
        item.payment,
        item.service,
        item.client,
        (item.amount_cents / 100).toFixed(2).replace('.', ','),
        distributionLabel(item.distribution),
      ]),
    ];
    const csv =
      '\ufeff' +
      rows
        .map((row) =>
          row
            .map((cell) => `"${String(cell).replaceAll('"', '""')}"`)
            .join(';'),
        )
        .join('\n');
    const url = URL.createObjectURL(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `atendimentos-${month}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  useEffect(() => {
    const context = (
      document as Document & {
        modelContext?: {
          registerTool: (
            tool: unknown,
            options?: { signal?: AbortSignal },
          ) => void | Promise<void>;
        };
      }
    ).modelContext;
    if (!context?.registerTool) return;
    const lifecycle = new AbortController();
    void Promise.resolve(
      context.registerTool(
        {
          name: 'create_appointment',
          title: 'Adicionar atendimento',
          description:
            'Registra um atendimento de Flávio ou Fernando e atualiza os repasses de 60% e 40%.',
          inputSchema: {
            type: 'object',
            properties: {
              date: {
                type: 'string',
                description: 'Data no formato AAAA-MM-DD',
              },
              professional: { type: 'string', enum: ['Flávio', 'Fernando'] },
              payment: { type: 'string' },
              service: { type: 'string' },
              client: { type: 'string' },
              amount: { type: 'number', minimum: 0.01 },
              time: { type: 'string', description: 'Horário HH:MM' },
            },
            required: [
              'date',
              'professional',
              'payment',
              'service',
              'amount',
              'time',
            ],
            additionalProperties: false,
          },
          annotations: { readOnlyHint: false, untrustedContentHint: false },
          execute: async (input: unknown) => {
            const item = input as Record<string, unknown>;
            const response = await fetch('/api/data', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                entity: 'appointment',
                ...item,
                amountCents: Math.round(Number(item.amount) * 100),
              }),
            });
            const result = (await response.json()) as Record<string, unknown>;
            if (!response.ok)
              throw new Error(
                String(result.error || 'Não foi possível salvar.'),
              );
            setMonth(String(item.date).slice(0, 7));
            setSelectedDate(String(item.date));
            navigateToSection('atendimentos');
            await refresh();
            return {
              id: result.id,
              saved: true,
              professional: item.professional,
              amount: item.amount,
            };
          },
        },
        { signal: lifecycle.signal },
      ),
    ).catch(() => undefined);
    return () => lifecycle.abort();
  }, [navigateToSection, refresh]);

  if (authenticated !== true)
    return (
      <PinGate
        checking={authenticated === null}
        onUnlock={() => {
          setAuthenticated(true);
          setLoading(true);
        }}
      />
    );

  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="z-20 border-b border-white/10 bg-[#172b36] text-white shadow-sm sm:sticky sm:top-0">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-[#f2a24a] text-[#172b36]">
              <Scissors className="size-5" />
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[.18em] text-white/55">
                Controle da barbearia
              </p>
              <h1 className="text-lg font-bold tracking-tight">
                Resumo de repasses
              </h1>
            </div>
          </div>
          <nav
            className="order-3 flex w-full gap-1 overflow-x-auto sm:order-2 sm:w-auto"
            aria-label="Seções"
          >
            <Nav
              active={section === 'atendimentos'}
              onClick={() => navigateToSection('atendimentos')}
              icon={<Scissors />}
            >
              Atendimentos
            </Nav>
            <Nav
              active={section === 'mensais'}
              onClick={() => navigateToSection('mensais')}
              icon={<CalendarRange />}
            >
              Cortes mensais
            </Nav>
            <Nav
              active={section === 'bebidas'}
              onClick={() => navigateToSection('bebidas')}
              icon={<Beer />}
            >
              Bebidas
            </Nav>
            <Nav
              active={section === 'gastos'}
              onClick={() => navigateToSection('gastos')}
              icon={<ReceiptText />}
            >
              Gastos
            </Nav>
            <Nav
              active={section === 'resumo'}
              onClick={() => navigateToSection('resumo')}
              icon={<CircleDollarSign />}
            >
              Resumo mensal
            </Nav>
          </nav>
          <div className="order-2 flex gap-2 sm:order-3">
            <Button
              variant="ghost"
              className="h-9 text-white/70 hover:bg-white/10 hover:text-white"
              onClick={() => void logout()}
              disabled={loggingOut}
            >
              {loggingOut ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <LogOut />
              )}
              {loggingOut ? 'Bloqueando...' : 'Bloquear'}
            </Button>
            <Button
              className="h-9 bg-[#f2a24a] px-3 font-bold text-[#172b36] hover:bg-[#ffb65f]"
              onClick={openEntryForm}
            >
              <Plus /> Lançar
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1480px] px-4 py-6 sm:px-8">
        <section className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="mb-1 text-sm font-medium text-muted-foreground">
              Visão do mês
            </p>
            <h2 className="font-heading text-3xl font-bold tracking-tight capitalize">
              {monthLabel.format(new Date(`${month}-01T12:00:00Z`))}
            </h2>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button variant="outline" onClick={exportCsv}>
              <Download /> Exportar CSV
            </Button>
            <div className="flex w-full min-w-0 items-center gap-1 rounded-xl border bg-card p-1 shadow-sm sm:w-auto">
              <Button
                className="shrink-0"
                variant="ghost"
                size="icon"
                onClick={() => changeMonth(-1)}
                disabled={loading}
                aria-label="Mês anterior"
              >
                {loading ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <ChevronLeft />
                )}
              </Button>
              <Input
                className="mobile-date-input h-10 min-w-0 flex-1 basis-0 border-0 text-center text-base font-semibold shadow-none focus-visible:ring-0 sm:h-8 sm:w-[150px] sm:flex-none sm:text-sm"
                type="date"
                value={selectedDate}
                disabled={loading}
                onChange={(e) => {
                  setSelectedDate(e.target.value);
                  setMonth(e.target.value.slice(0, 7));
                }}
              />
              <Button
                className="shrink-0"
                variant="ghost"
                size="icon"
                onClick={() => changeMonth(1)}
                disabled={loading}
                aria-label="Próximo mês"
              >
                {loading ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <ChevronRight />
                )}
              </Button>
            </div>
          </div>
        </section>

        {notice && (
          <div className="fixed right-4 top-20 z-40 max-w-sm rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 shadow-lg sm:right-8">
            {notice}
          </div>
        )}
        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
            {error}
          </div>
        )}

        <section
          className={`relative mb-6 grid gap-3 sm:grid-cols-2 ${section === 'mensais' ? 'xl:grid-cols-3' : 'xl:grid-cols-4'}`}
          aria-busy={loading}
        >
          {loading && (
            <div
              className={`absolute inset-0 z-10 grid gap-3 bg-background sm:grid-cols-2 ${section === 'mensais' ? 'xl:grid-cols-3' : 'xl:grid-cols-4'}`}
            >
              {Array.from(
                { length: section === 'mensais' ? 3 : 4 },
                (_, index) => (
                  <div
                    key={index}
                    className="space-y-4 rounded-2xl border bg-card p-5 shadow-sm"
                  >
                    <Skeleton className="size-9 rounded-xl" />
                    <Skeleton className="h-4 w-3/5" />
                    <Skeleton className="h-8 w-2/3" />
                  </div>
                ),
              )}
            </div>
          )}
          {section === 'resumo' ? (
            <MonthlyShares total={monthly.total} />
          ) : (
            <>
              {section !== 'mensais' && (
                <Summary
                  icon={<CircleDollarSign />}
                  label="Faturamento bruto do dia"
                  value={money.format(totals.services / 100)}
                  highlight
                />
              )}
              <Summary
                icon={<Users />}
                label="Clientes atendidos"
                value={String(dayAppointments.length + dayMonthlyCuts.length)}
              />
              <ProfessionalSplitSummary
                flavio={totals.flavio}
                flavioAdjustment={totals.flavioAdjustment}
                fernandoAdjustment={totals.fernandoAdjustment}
                fernando={totals.fernando}
                flavioPixPaid={totals.flavioPixPaid}
                flavioExpenses={totals.flavioExpenses}
                fernandoExpenses={totals.fernandoExpenses}
                flavioTips={totals.flavioTips}
                fernandoTips={totals.fernandoTips}
              />
              <Summary
                icon={<Banknote />}
                label="Parte da barbearia"
                value={money.format(shopServiceShare(totals.services - totals.caixinha, totals.flavioAdjustment + totals.fernandoAdjustment) / 100)}
              />
              {totals.caixinha > 0 && (
                <TipsSummary
                  flavio={totals.flavioTips}
                  fernando={totals.fernandoTips}
                />
              )}
              {totals.naoPagou > 0 && (
                <Summary
                  icon={<Banknote />}
                  label="Não pagou · a compensar no repasse"
                  value={money.format(totals.naoPagou / 100)}
                  valueClassName="text-orange-600"
                />
              )}
            </>
          )}
        </section>

        {!loading && section !== 'resumo' && (
          <DailySummary
            date={selectedDate}
            appointments={dayAppointments}
            monthlyCuts={dayMonthlyCuts}
            expenses={dayExpenses}
            sales={daySales}
          />
        )}

        {loading ? (
          <DashboardSkeleton />
        ) : section === 'atendimentos' ? (
          <Appointments
            items={dayAppointments}
            monthlyCuts={dayMonthlyCuts}
            expenses={dayExpenses}
            totals={totals}
            selectedDate={selectedDate}
            save={save}
            remove={remove}
            monthly={monthly.total}
            recentlyAddedId={recentlyAddedId}
          />
        ) : section === 'mensais' ? (
          <MonthlyCuts
            items={data.monthlyCuts}
            month={month}
            selectedDate={selectedDate}
            save={save}
            remove={remove}
          />
        ) : section === 'bebidas' ? (
          <Beverages
            products={data.products}
            sales={daySales}
            selectedDate={selectedDate}
            save={save}
            remove={remove}
          />
        ) : section === 'gastos' ? (
          <Expenses
            items={dayExpenses}
            selectedDate={selectedDate}
            post={(payload, success) => save(payload, success)}
            remove={remove}
          />
        ) : (
          <Monthly summary={monthly} />
        )}
      </div>
    </main>
  );
}

function Appointments({
  items,
  monthlyCuts,
  expenses,
  totals,
  selectedDate,
  save,
  remove,
  monthly,
  recentlyAddedId,
}: {
  items: Appointment[];
  monthlyCuts: MonthlyCut[];
  expenses: Expense[];
  totals: ReturnType<typeof dayTotals>;
  selectedDate: string;
  save: (
    payload: Record<string, unknown>,
    success: string,
    method?: 'POST' | 'PATCH',
  ) => Promise<boolean>;
  remove: (entity: string, id: number) => Promise<void>;
  monthly: PeriodSummary;
  recentlyAddedId: number | null;
}) {
  const [professional, setProfessional] = useState<'' | 'Flávio' | 'Fernando'>(
      '',
    ),
    [payment, setPayment] = useState(''),
    [service, setService] = useState(''),
    [distribution, setDistribution] = useState('split'),
    [client, setClient] = useState('Cliente'),
    [amount, setAmount] = useState(''),
    [tip, setTip] = useState(''),
    [customAmount, setCustomAmount] = useState(false),
    [time, setTime] = useState(currentTime),
    [timeTouched, setTimeTouched] = useState(false),
    [editingId, setEditingId] = useState<number | null>(null),
    [submitting, setSubmitting] = useState(false);
  useEffect(() => {
    if (!recentlyAddedId) return;
    let innerFrame = 0;
    const outerFrame = window.requestAnimationFrame(() => {
      innerFrame = window.requestAnimationFrame(() => {
        document.querySelector<HTMLElement>('.recently-added')?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
          inline: 'center',
        });
      });
    });
    return () => {
      window.cancelAnimationFrame(outerFrame);
      window.cancelAnimationFrame(innerFrame);
    };
  }, [items, recentlyAddedId]);
  function resetForm() {
    setEditingId(null);
    setProfessional('');
    setPayment('');
    setService('');
    setDistribution('split');
    setClient('Cliente');
    setAmount('');
    setTip('');
    setCustomAmount(false);
    setTime(currentTime());
    setTimeTouched(false);
  }
  function edit(item: Appointment) {
    setEditingId(item.id);
    setProfessional(item.professional);
    setPayment(item.payment);
    setService(item.service);
    setDistribution(item.distribution ?? 'split');
    setClient(item.client);
    setAmount(String(item.amount_cents / 100).replace('.', ','));
    setTip(item.tip_cents ? String(item.tip_cents / 100).replace('.', ',') : '');
    setCustomAmount(Boolean(item.custom_amount));
    setTime(item.time);
    setTimeTouched(true);
  }
  function selectService(value: string) {
    setService(value);
    setDistribution('split');
    const selected = SERVICE_OPTIONS.find((item) => item.name === value);
    setAmount(
      selected
        ? String(servicePriceOn(selected, selectedDate) / 100).replace('.', ',')
        : '',
    );
    setCustomAmount(false);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    const payload = {
      entity: 'appointment',
      id: editingId ?? undefined,
      date: selectedDate,
      professional,
      payment,
      service,
      client,
      amountCents: toCents(amount),
      tipCents: toCents(tip),
      customAmount,
      distribution: service === 'Outro' ? distribution : 'split',
      time: timeTouched ? time : currentTime(),
    };
    try {
      const saved = await save(
        payload,
        editingId ? 'Atendimento atualizado.' : 'Atendimento adicionado.',
        editingId ? 'PATCH' : 'POST',
      );
      if (saved) resetForm();
    } finally {
      setSubmitting(false);
    }
  }
  const lastAddedKey = orderByCreation(items, monthlyCuts).at(-1)?.key;
  const flavioItems = items.filter((item) => item.professional === 'Flávio');
  const fernandoItems = items.filter(
    (item) => item.professional === 'Fernando',
  );
  const flavioMonthlyCuts = monthlyCuts.filter(
    (item) => item.professional === 'Flávio',
  );
  const fernandoMonthlyCuts = monthlyCuts.filter(
    (item) => item.professional === 'Fernando',
  );
  const flavioExpenses = expenses.filter(
    (item) => item.professional === 'Flávio',
  );
  const fernandoExpenses = expenses.filter(
    (item) => item.professional === 'Fernando',
  );
  return (
    <div className="space-y-4">
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="professional-carousel">
          <ProfessionalPanel
            name="Flávio"
            date={selectedDate}
            items={flavioItems}
            lastAddedKey={lastAddedKey}
            paidShare={totals.flavioPixPaid}
            monthlyCuts={flavioMonthlyCuts}
            expenses={flavioExpenses}
            total={totals.flavio}
            adjustment={totals.flavioAdjustment}
            tips={totals.flavioTips}
            remove={remove}
            edit={edit}
            recentlyAddedId={recentlyAddedId}
          />
          <ProfessionalPanel
            name="Fernando"
            date={selectedDate}
            items={fernandoItems}
            lastAddedKey={lastAddedKey}
            monthlyCuts={fernandoMonthlyCuts}
            expenses={fernandoExpenses}
            total={totals.fernando}
            adjustment={totals.fernandoAdjustment}
            tips={totals.fernandoTips}
            remove={remove}
            edit={edit}
            recentlyAddedId={recentlyAddedId}
          />
        </div>
        <form
          id="entry-form"
          onSubmit={submit}
          className="form-card entry-form !gap-2.5 !p-4"
        >
          <div className="flex items-start justify-between gap-3">
            <FormTitle
              title={editingId ? 'Editar atendimento' : 'Novo atendimento'}
              text={
                editingId
                  ? 'Altere os dados e salve.'
                  : 'O lançamento aparece no lado correto.'
              }
            />
            {editingId && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={resetForm}
                aria-label="Cancelar edição"
              >
                <X />
              </Button>
            )}
          </div>
          <fieldset className="min-w-0">
            <legend className="mb-1.5 text-sm font-medium">Profissional</legend>
            <div className="grid grid-cols-2 gap-2">
              {(['Flávio', 'Fernando'] as const).map((name) => (
                <label key={name} className="cursor-pointer">
                  <input
                    type="radio"
                    name="appointment-professional"
                    value={name}
                    checked={professional === name}
                    onChange={() => setProfessional(name)}
                    className="peer sr-only"
                    required
                  />
                  <span
                    className={`flex min-h-10 items-center justify-center rounded-lg border px-3 py-2 text-sm font-semibold transition-colors hover:bg-muted peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring ${
                      professional === name
                        ? name === 'Flávio'
                          ? 'border-[#397567] bg-[#e7f3ef] text-[#397567]'
                          : 'border-[#565b91] bg-[#eeeefa] text-[#565b91]'
                        : 'border-input bg-background text-muted-foreground'
                    }`}
                  >
                    {name}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
            <Field label="Serviço">
              <NativeSelect
                className="w-full"
                value={service}
                onChange={(e) => selectService(e.target.value)}
                required
              >
                <NativeSelectOption value="" disabled>
                  Selecione uma opção
                </NativeSelectOption>
                {service && service !== 'Outro' && expectedServicePrice(service, selectedDate) === null && (
                  <NativeSelectOption value={service}>
                    {service} (antigo)
                  </NativeSelectOption>
                )}
                {SERVICE_OPTIONS.map((item) => (
                  <NativeSelectOption key={item.name} value={item.name}>
                    {item.name} · {money.format(servicePriceOn(item, selectedDate) / 100)}
                  </NativeSelectOption>
                ))}
                <NativeSelectOption value="Outro">Outro</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field label="Cliente">
              <Input
                value={client}
                onChange={(e) => setClient(e.target.value)}
              />
            </Field>
          </div>
          {service === 'Outro' && (
            <Field label="Distribuição">
              <NativeSelect
                className="w-full"
                value={distribution}
                onChange={(event) => setDistribution(event.target.value)}
                required
              >
                <NativeSelectOption value="split">Com distribuição · 60% / 40%</NativeSelectOption>
                <NativeSelectOption value="shop">Sem distribuição · 100% barbearia</NativeSelectOption>
                <NativeSelectOption value="professional">Sem distribuição · 100% profissional</NativeSelectOption>
              </NativeSelect>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Pagamento">
              <Payment value={payment} onChange={setPayment} />
              {payment === 'Misto' && (
                <span className="font-normal text-muted-foreground">
                  Pagamento dividido entre dinheiro, PIX, débito ou crédito.
                </span>
              )}
            </Field>
            <Field label="Horário">
              <Input
                type="time"
                value={time}
                onChange={(e) => {
                  setTime(e.target.value);
                  setTimeTouched(true);
                }}
                required
              />
            </Field>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
            <Field label="Tipo de valor">
              <NativeSelect
                className="w-full"
                value={customAmount ? 'custom' : 'standard'}
                onChange={(e) => {
                  const isCustom = e.target.value === 'custom';
                  setCustomAmount(isCustom);
                  if (!isCustom) {
                    const selected = SERVICE_OPTIONS.find(
                      (item) => item.name === service,
                    );
                    if (selected)
                      setAmount(
                        String(
                          servicePriceOn(selected, selectedDate) / 100,
                        ).replace('.', ','),
                      );
                  }
                }}
              >
                <NativeSelectOption value="standard">
                  Valor padrão
                </NativeSelectOption>
                <NativeSelectOption value="custom">
                  Outro valor (desconto)
                </NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field label={customAmount ? 'Outro valor' : 'Valor'}>
              <Input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={customAmount ? 'border-red-500 text-red-600' : ''}
                required
              />
            </Field>
            <Field label="Caixinha">
              <Input
                inputMode="decimal"
                value={tip}
                onChange={(e) => setTip(e.target.value)}
                placeholder="0"
              />
            </Field>
          </div>
          <Split cents={toCents(amount)} tipCents={toCents(tip)} distribution={distribution} payment={payment} />
          {payment === 'Não pagou' &&
            !(service === 'Outro' && distribution === 'professional') && (
            <p className="text-xs text-orange-700">
              A parte da barbearia será descontada do repasse do profissional,
              mesmo que o saldo fique negativo.
            </p>
          )}
          {payment === 'PIX FLAVIO' && (
            <p className="text-xs text-muted-foreground">
              PIX FLAVIO: {money.format(toCents(amount) * professionalRate(distribution) / 100)} do profissional
              já pagos e descontados do repasse de Flávio.
            </p>
          )}
          <Submit loading={submitting}>
            {editingId ? 'Salvar alterações' : 'Adicionar atendimento'}
          </Submit>
        </form>
      </div>
      <ProfessionalCard daily={totals} monthly={monthly} />
    </div>
  );
}

function ProfessionalPanel({
  name,
  date,
  items,
  monthlyCuts,
  expenses,
  total,
  remove,
  edit,
  recentlyAddedId,
  lastAddedKey,
  paidShare = 0,
  adjustment = 0,
  tips = 0,
}: {
  name: 'Flávio' | 'Fernando';
  date: string;
  items: Appointment[];
  monthlyCuts: MonthlyCut[];
  expenses: Expense[];
  total: number;
  remove: (entity: string, id: number) => Promise<void>;
  edit: (item: Appointment) => void;
  recentlyAddedId: number | null;
  lastAddedKey?: string;
  paidShare?: number;
  adjustment?: number;
  tips?: number;
}) {
  const flavio = name === 'Flávio';
  const rows = orderByCreation(items, monthlyCuts);
  const expensesTotal = expenses.reduce(
    (sum, item) => sum + item.amount_cents,
    0,
  );
  return (
    <section
      className={`overflow-hidden rounded-2xl border bg-card shadow-sm ${flavio ? 'border-[#8fc8b9]' : 'border-[#b6b9dd]'}`}
    >
      <div
        className={`flex items-center justify-between gap-3 border-b px-4 py-3 ${flavio ? 'bg-[#e7f3ef]' : 'bg-[#eeeefa]'}`}
      >
        <div>
          <p
            className={`text-[11px] font-bold uppercase tracking-[.14em] ${flavio ? 'text-[#397567]' : 'text-[#565b91]'}`}
          >
            Lado {name}
          </p>
          <h3 className="text-lg font-black">{name}</h3>
          <p className="text-xs text-muted-foreground">
            {displayDate(date)} · {items.length + monthlyCuts.length}{' '}
            atendimentos
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs font-semibold text-muted-foreground">
            Total do dia
          </p>
          <p className="text-lg font-black tabular-nums">
            {money.format(total / 100)}
          </p>
        </div>
      </div>
      {items.length || monthlyCuts.length ? (
        <table className="professional-table">
          <thead>
            <tr>
              <th>Serviço / cliente</th>
              <th>Pgto. / hora</th>
              <th className="text-right">Valor</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              if (row.kind === 'monthly') {
                const { item } = row;
                return (
                  <tr
                    key={row.key}
                    className={`${item.payment === 'Dinheiro' ? 'cash-payment' : ''} ${item.payment === 'PIX WILLIAN' ? 'pix-willian' : ''} ${item.payment === 'Não pagou' || item.amount_cents === 0 ? 'payment-issue' : ''}`}
                  >
                    <td>
                      <strong>Corte mensal</strong>
                      <small>{item.client}</small>
                      {item.payment === 'Não pagou' && (
                        <small className="issue-note">
                          Desconto no repasse: -{money.format(unpaidShopShare(item) / 100)}
                        </small>
                      )}
                      {row.key === lastAddedKey && (
                        <small className="last-added-note">último adicionado*</small>
                      )}
                      <small>
                        Plano com {item.cuts_total}{' '}
                        {item.cuts_total === 1 ? 'corte' : 'cortes'}
                      </small>
                    </td>
                    <td>
                      <strong
                        className={`!font-medium ${item.payment === 'Não pagou' ? 'issue-note' : ''}`}
                      >
                        {item.payment}
                      </strong>
                      <small>{item.time}</small>
                    </td>
                    <td
                      className={`text-right font-bold ${item.payment === 'Não pagou' || item.amount_cents === 0 ? 'issue-note' : 'text-foreground'}`}
                    >
                      {money.format(item.amount_cents / 100)}
                    </td>
                    <td />
                  </tr>
                );
              }
              const { item } = row;
              return (
                <tr
                  key={row.key}
                  className={`${item.id === recentlyAddedId ? 'recently-added' : ''} ${item.payment === 'Dinheiro' ? 'cash-payment' : ''} ${item.payment === 'PIX WILLIAN' ? 'pix-willian' : ''} ${hasPaymentOrPriceIssue(item) || item.custom_amount ? 'payment-issue' : ''}`}
                >
                  <td>
                    <strong>{item.service}</strong>
                    {item.service === 'Outro' && <small>{item.distribution === 'split' || !item.distribution ? 'Com distribuição · 60% / 40%' : `Sem distribuição · ${distributionLabel(item.distribution)}`}</small>}
                    <small>{item.client}</small>
                    {item.payment === 'Não pagou' && (
                      <small className="issue-note">
                        Desconto no repasse: -{money.format(unpaidShopShare(item) / 100)}
                      </small>
                    )}
                    {item.tip_cents > 0 && (
                      <small className="tip-note">
                        Caixinha: {money.format(item.tip_cents / 100)}
                      </small>
                    )}
                    {row.key === lastAddedKey && (
                      <small className="last-added-note">último adicionado*</small>
                    )}
                    {expectedServicePrice(item.service, item.date) !== null &&
                      item.amount_cents !==
                        expectedServicePrice(item.service, item.date) && (
                        <small className="issue-note">
                          Esperado:{' '}
                          {money.format(
                            expectedServicePrice(item.service, item.date)! / 100,
                          )}
                        </small>
                      )}
                  </td>
                  <td>
                    <strong
                      className={`!font-medium ${item.payment === 'Não pagou' ? 'issue-note' : ''}`}
                    >
                      {item.payment}
                    </strong>
                    <small>{item.time}</small>
                  </td>
                  <td
                    className={`text-right font-bold ${item.custom_amount || (expectedServicePrice(item.service, item.date) !== null && item.amount_cents !== expectedServicePrice(item.service, item.date)) ? 'issue-note' : 'text-foreground'}`}
                  >
                    {money.format(item.amount_cents / 100)}
                  </td>
                  <td>
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="text-muted-foreground hover:text-[#b45f16]"
                        onClick={() => edit(item)}
                        aria-label="Editar atendimento"
                      >
                        <Pencil />
                      </Button>
                      <Delete onClick={() => remove('appointment', item.id)} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <Empty text={`Nenhum atendimento de ${name} neste dia.`} />
      )}
      {(expenses.length > 0 || paidShare > 0 || adjustment !== 0) && (
        <div className="border-t px-4 py-3">
          {expenses.length > 0 && <p className="text-xs font-bold uppercase tracking-[.14em] text-red-600">
            Gastos descontados de {name}
          </p>}
          <ul className="mt-2 space-y-1">
            {expenses.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between text-sm"
              >
                <span>{item.description}</span>
                <span className="font-bold text-red-600">
                  -{money.format(item.amount_cents / 100)}
                </span>
              </li>
            ))}
          </ul>
          {paidShare > 0 && (
            <p className="mt-2 flex justify-between gap-2 text-xs text-muted-foreground">
              <span>PIX FLAVIO · repasse já pago</span>
              <span>-{money.format(paidShare / 100)}</span>
            </p>
          )}
          <div className="mt-2 flex items-center justify-between border-t pt-2 text-xs font-bold">
            <span>Repasse líquido</span>
            <span>
              {money.format(professionalBalance(total, expensesTotal, paidShare, adjustment, tips) / 100)}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

function MonthlyCuts({
  items,
  month,
  selectedDate,
  save,
  remove,
}: {
  items: MonthlyCut[];
  month: string;
  selectedDate: string;
  save: (
    payload: Record<string, unknown>,
    success: string,
    method?: 'POST' | 'PATCH',
  ) => Promise<boolean>;
  remove: (entity: string, id: number) => Promise<void>;
}) {
  const [professional, setProfessional] = useState<'' | 'Flávio' | 'Fernando'>(
      '',
    ),
    [client, setClient] = useState(''),
    [payment, setPayment] = useState(''),
    [amount, setAmount] = useState(''),
    [cutsTotal, setCutsTotal] = useState('4'),
    [cutsUsed, setCutsUsed] = useState('1'),
    [startDate, setStartDate] = useState(selectedDate),
    [lastCutDate, setLastCutDate] = useState(selectedDate),
    [time, setTime] = useState(currentTime),
    [timeTouched, setTimeTouched] = useState(false),
    [editingId, setEditingId] = useState<number | null>(null),
    [submitting, setSubmitting] = useState(false);

  const received = items
    .filter((item) => item.payment !== 'Não pagou')
    .reduce((sum, item) => sum + item.amount_cents, 0);
  const flavioReceived = items
    .filter(
      (item) => item.professional === 'Flávio' && item.payment !== 'Não pagou',
    )
    .reduce((sum, item) => sum + item.amount_cents, 0);
  const fernandoReceived = items
    .filter(
      (item) =>
        item.professional === 'Fernando' && item.payment !== 'Não pagou',
    )
    .reduce((sum, item) => sum + item.amount_cents, 0);

  function resetForm() {
    setEditingId(null);
    setProfessional('');
    setClient('');
    setPayment('');
    setAmount('');
    setCutsTotal('4');
    setCutsUsed('1');
    setStartDate(selectedDate);
    setLastCutDate(selectedDate);
    setTime(currentTime());
    setTimeTouched(false);
  }

  function edit(item: MonthlyCut) {
    setEditingId(item.id);
    setProfessional(item.professional);
    setClient(item.client);
    setPayment(item.payment);
    setAmount(String(item.amount_cents / 100).replace('.', ','));
    setCutsTotal(String(item.cuts_total));
    setCutsUsed(String(item.cuts_used));
    setStartDate(item.start_date);
    setLastCutDate(item.last_cut_date);
    setTime(item.time);
    setTimeTouched(true);
    document.getElementById('monthly-cut-form')?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const form = new FormData(event.currentTarget as HTMLFormElement);
    const submittedProfessional = String(
      form.get('professional') || professional,
    ).trim();
    const submittedClient = String(form.get('client') || client).trim();
    const submittedPayment = String(form.get('payment') || payment).trim();
    const submittedStartDate = String(
      form.get('startDate') || startDate || selectedDate || `${month}-01`,
    );
    setSubmitting(true);
    try {
      const saved = await save(
        {
          entity: 'monthlyCut',
          id: editingId ?? undefined,
          month: /^\d{4}-\d{2}$/.test(month)
            ? month
            : submittedStartDate.slice(0, 7),
          professional: submittedProfessional,
          client: submittedClient,
          payment: submittedPayment,
          amountCents: toCents(String(form.get('amount') ?? amount)),
          cutsTotal: Number(form.get('cutsTotal') ?? cutsTotal),
          cutsUsed: Number(form.get('cutsUsed') ?? cutsUsed),
          startDate: submittedStartDate,
          lastCutDate,
          time: timeTouched ? String(form.get('time') || time) : currentTime(),
        },
        editingId ? 'Plano mensal atualizado.' : 'Plano mensal adicionado.',
        editingId ? 'PATCH' : 'POST',
      );
      if (saved) resetForm();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <MonthlyMetric label="Clientes mensais" value={String(items.length)} />
        <MonthlyMetric
          label="Valor recebido"
          value={money.format(received / 100)}
        />
        <MonthlyMetric
          label="Flávio · 60%"
          value={money.format(professionalBalance(flavioReceived, 0, pixFlavioPaidShare(items), distributionAdjustment(items.filter((item) => item.professional === 'Flávio'))) / 100)}
        />
        <MonthlyMetric
          label="Fernando · 60%"
          value={money.format(professionalBalance(fernandoReceived, 0, 0, distributionAdjustment(items.filter((item) => item.professional === 'Fernando'))) / 100)}
        />
        <MonthlyMetric
          label="Barbearia · 40%"
          value={money.format(shopServiceShare(received, distributionAdjustment(items)) / 100)}
        />
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="monthly-professional-carousel">
          <MonthlyCutProfessionalPanel
            name="Flávio"
            items={items.filter((item) => item.professional === 'Flávio')}
            selectedDate={selectedDate}
            save={save}
            remove={remove}
            edit={edit}
          />
          <MonthlyCutProfessionalPanel
            name="Fernando"
            items={items.filter((item) => item.professional === 'Fernando')}
            selectedDate={selectedDate}
            save={save}
            remove={remove}
            edit={edit}
          />
        </div>
        <div className="hidden">
          <DataCard
            title="Cortes mensais"
            subtitle="Acompanhamento dos planos e do uso de cada corte"
            count={items.length}
          >
            {items.length ? (
              <table className="data-table monthly-cuts-table">
                <thead>
                  <tr>
                    <th>Profissional / cliente</th>
                    <th>Plano / progresso</th>
                    <th>Pagamento</th>
                    <th>Valor</th>
                    <th>Último corte</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const complete = item.cuts_used >= item.cuts_total;
                    const progressTone = monthlyProgressTone(item.cuts_used);
                    const pending =
                      item.payment === 'Não pagou' || item.amount_cents === 0;
                    return (
                      <tr
                        key={item.id}
                        className={pending ? 'monthly-payment-pending' : ''}
                      >
                        <td>
                          <strong>{item.professional}</strong>
                          <small>{item.client}</small>
                        </td>
                        <td>
                          <strong>
                            Corte mensal {item.cuts_used}/{item.cuts_total}
                          </strong>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                            <div
                              className={`h-full rounded-full ${progressTone.bar}`}
                              style={{
                                width: `${Math.min(100, (item.cuts_used / item.cuts_total) * 100)}%`,
                              }}
                            />
                          </div>
                          <small>
                            {complete
                              ? 'Plano concluído'
                              : `${item.cuts_total - item.cuts_used} restantes`}
                          </small>
                        </td>
                        <td className={pending ? 'issue-note' : ''}>
                          {item.payment}
                        </td>
                        <td
                          className={`font-bold ${pending ? 'issue-note' : ''}`}
                        >
                          {money.format(item.amount_cents / 100)}
                        </td>
                        <td>
                          <strong>{displayDate(item.last_cut_date)}</strong>
                          <small>{item.time}</small>
                        </td>
                        <td>
                          <div className="flex items-center gap-1">
                            <MonthlyCutUseButton
                              item={item}
                              disabled={complete}
                              onUse={() =>
                                save(
                                  {
                                    entity: 'monthlyCutUse',
                                    id: item.id,
                                    date: selectedDate,
                                    time: new Date().toLocaleTimeString(
                                      'pt-BR',
                                      {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      },
                                    ),
                                  },
                                  `Corte ${item.cuts_used + 1}/${item.cuts_total} registrado para ${item.client}.`,
                                  'PATCH',
                                )
                              }
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => edit(item)}
                              aria-label={`Editar plano de ${item.client}`}
                            >
                              <Pencil />
                            </Button>
                            <Delete
                              onClick={() => remove('monthlyCut', item.id)}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <Empty text="Nenhum corte mensal cadastrado neste mês." />
            )}
          </DataCard>
        </div>

        <form
          id="monthly-cut-form"
          className="form-card entry-form"
          onSubmit={submit}
        >
          <div className="flex items-start justify-between gap-3">
            <FormTitle
              title={editingId ? 'Editar plano mensal' : 'Novo plano mensal'}
              text="Cadastre o pagamento e acompanhe os cortes usados."
            />
            {editingId && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={resetForm}
                aria-label="Cancelar edição"
              >
                <X />
              </Button>
            )}
          </div>
          <Field label="Profissional">
            <NativeSelect
              className="w-full"
              name="professional"
              value={professional}
              onChange={(event) =>
                setProfessional(
                  event.target.value as '' | 'Flávio' | 'Fernando',
                )
              }
              required
            >
              <NativeSelectOption value="" disabled>
                Selecione uma opção
              </NativeSelectOption>
              <NativeSelectOption>Flávio</NativeSelectOption>
              <NativeSelectOption>Fernando</NativeSelectOption>
            </NativeSelect>
          </Field>
          <Field label="Cliente">
            <Input
              name="client"
              value={client}
              onChange={(event) => setClient(event.target.value)}
              required
            />
          </Field>
          <Field label="Pagamento">
            <Payment name="payment" value={payment} onChange={setPayment} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Valor do plano">
              <Input
                name="amount"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0,00"
              />
            </Field>
            <Field label="Total de cortes">
              <Input
                name="cutsTotal"
                type="number"
                min="1"
                max="31"
                value={cutsTotal}
                onChange={(event) => setCutsTotal(event.target.value)}
                required
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cortes usados">
              <Input
                name="cutsUsed"
                type="number"
                min="0"
                max={Math.max(1, Number(cutsTotal) || 1)}
                value={cutsUsed}
                onChange={(event) => setCutsUsed(event.target.value)}
                required
              />
            </Field>
            <Field label="Horário">
              <Input
                name="time"
                type="time"
                value={time}
                onChange={(event) => {
                  setTime(event.target.value);
                  setTimeTouched(true);
                }}
                required
              />
            </Field>
          </div>
          <Field label="Data de início">
            <Input
              name="startDate"
              type="date"
              value={startDate}
              onChange={(event) => {
                setStartDate(event.target.value);
                if (!editingId) setLastCutDate(event.target.value);
              }}
              required
            />
          </Field>
          <Submit loading={submitting}>
            {editingId ? 'Salvar alterações' : 'Adicionar plano mensal'}
          </Submit>
        </form>
      </div>
    </div>
  );
}

function MonthlyCutProfessionalPanel({
  name,
  items,
  selectedDate,
  save,
  remove,
  edit,
}: {
  name: 'Flávio' | 'Fernando';
  items: MonthlyCut[];
  selectedDate: string;
  save: (
    payload: Record<string, unknown>,
    success: string,
    method?: 'POST' | 'PATCH',
  ) => Promise<boolean>;
  remove: (entity: string, id: number) => Promise<void>;
  edit: (item: MonthlyCut) => void;
}) {
  const flavio = name === 'Flávio';
  const received = items
    .filter((item) => item.payment !== 'Não pagou')
    .reduce((sum, item) => sum + item.amount_cents, 0);
  return (
    <section
      className={`overflow-hidden rounded-2xl border bg-card shadow-sm ${flavio ? 'border-[#8fc8b9]' : 'border-[#b6b9dd]'}`}
    >
      <div
        className={`flex items-center justify-between gap-3 border-b px-4 py-3 ${flavio ? 'bg-[#e7f3ef]' : 'bg-[#eeeefa]'}`}
      >
        <div>
          <p
            className={`text-[11px] font-bold uppercase tracking-[.14em] ${flavio ? 'text-[#397567]' : 'text-[#565b91]'}`}
          >
            Cortes mensais
          </p>
          <h3 className="text-lg font-black">{name}</h3>
          <p className="text-xs text-muted-foreground">
            {items.length} {items.length === 1 ? 'cliente' : 'clientes'}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs font-semibold text-muted-foreground">
            Recebido
          </p>
          <p className="text-lg font-black tabular-nums">
            {money.format(received / 100)}
          </p>
        </div>
      </div>
      {items.length ? (
        <div className="divide-y">
          {items.map((item) => {
            const complete = item.cuts_used >= item.cuts_total;
            const progressTone = monthlyProgressTone(item.cuts_used);
            const pending =
              item.payment === 'Não pagou' || item.amount_cents === 0;
            return (
              <article
                key={item.id}
                className={`p-4 ${pending ? 'monthly-payment-pending' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <strong className="block truncate text-base">
                      {item.client}
                    </strong>
                    <span
                      className={`mt-1 block text-xs font-bold ${pending ? 'text-red-700' : 'text-muted-foreground'}`}
                    >
                      {item.payment} · {money.format(item.amount_cents / 100)}
                    </span>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-black ${progressTone.badge}`}
                  >
                    {item.cuts_used}/{item.cuts_total}
                  </span>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full transition-all ${progressTone.bar}`}
                    style={{
                      width: `${Math.min(100, (item.cuts_used / item.cuts_total) * 100)}%`,
                    }}
                  />
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    Último corte: {displayDate(item.last_cut_date)} às{' '}
                    {item.time}
                  </p>
                  <div className="flex items-center gap-1">
                    <MonthlyCutUseButton
                      item={item}
                      disabled={complete}
                      onUse={() =>
                        save(
                          {
                            entity: 'monthlyCutUse',
                            id: item.id,
                            date: selectedDate,
                            time: new Date().toLocaleTimeString('pt-BR', {
                              hour: '2-digit',
                              minute: '2-digit',
                            }),
                          },
                          `Corte ${item.cuts_used + 1}/${item.cuts_total} registrado para ${item.client}.`,
                          'PATCH',
                        )
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => edit(item)}
                      aria-label={`Editar plano de ${item.client}`}
                    >
                      <Pencil />
                    </Button>
                    <Delete onClick={() => remove('monthlyCut', item.id)} />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <Empty text={`Nenhum plano mensal de ${name} neste mês.`} />
      )}
    </section>
  );
}

function MonthlyMetric({ label, value }: { label: string; value: string }) {
  return (
    <article className="rounded-2xl border bg-card p-4 shadow-sm">
      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-2 text-2xl font-black tabular-nums">{value}</p>
    </article>
  );
}

function MonthlyCutUseButton({
  item,
  disabled,
  onUse,
}: {
  item: MonthlyCut;
  disabled: boolean;
  onUse: () => Promise<boolean>;
}) {
  const [loading, setLoading] = useState(false);
  async function handleUseCut() {
    setLoading(true);
    try {
      await onUse();
    } finally {
      setLoading(false);
    }
  }
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={disabled || loading}
      onClick={() => void handleUseCut()}
      aria-label={
        disabled
          ? `Plano de ${item.client} concluído`
          : `Registrar próximo corte de ${item.client}`
      }
    >
      {loading ? <LoaderCircle className="animate-spin" /> : <Plus />}
      {disabled ? 'Concluído' : 'Corte'}
    </Button>
  );
}

function Beverages({
  products,
  sales,
  selectedDate,
  save,
  remove,
}: {
  products: Product[];
  sales: BeverageSale[];
  selectedDate: string;
  save: (
    payload: Record<string, unknown>,
    success: string,
    method?: 'POST' | 'PATCH',
  ) => Promise<boolean>;
  remove: (entity: string, id: number) => Promise<void>;
}) {
  const [productId, setProductId] = useState(''),
    [quantity, setQuantity] = useState('1'),
    [client, setClient] = useState('Cliente'),
    [name, setName] = useState(''),
    [price, setPrice] = useState('6'),
    [stock, setStock] = useState('0'),
    [editingProductId, setEditingProductId] = useState<number | null>(null),
    [editingSaleId, setEditingSaleId] = useState<number | null>(null),
    [selling, setSelling] = useState(false),
    [creatingProduct, setCreatingProduct] = useState(false);
  async function sale(event: FormEvent) {
    event.preventDefault();
    setSelling(true);
    try {
      if (
        await save(
          {
            entity: 'beverageSale',
            id: editingSaleId ?? undefined,
            date: selectedDate,
            productId: Number(productId),
            quantity: Number(quantity),
            client,
          },
          editingSaleId ? 'Venda atualizada.' : 'Venda de bebida adicionada.',
          editingSaleId ? 'PATCH' : 'POST',
        )
      ) {
        setProductId('');
        setQuantity('1');
        setClient('Cliente');
        setEditingSaleId(null);
      }
    } finally {
      setSelling(false);
    }
  }
  async function product(event: FormEvent) {
    event.preventDefault();
    setCreatingProduct(true);
    try {
      if (
        await save(
          {
            entity: 'product',
            id: editingProductId ?? undefined,
            name,
            priceCents: toCents(price),
            stock: Number(stock),
          },
          editingProductId ? 'Bebida atualizada.' : 'Bebida cadastrada.',
          editingProductId ? 'PATCH' : 'POST',
        )
      ) {
        setName('');
        setStock('0');
        setPrice('6');
        setEditingProductId(null);
      }
    } finally {
      setCreatingProduct(false);
    }
  }
  const total = sales.reduce(
    (sum, item) => sum + item.quantity * item.unit_price_cents,
    0,
  );
  function editSale(item: BeverageSale) {
    setEditingSaleId(item.id);
    setProductId(String(item.product_id));
    setQuantity(String(item.quantity));
    setClient(item.client);
  }
  function editProduct(item: Product) {
    setEditingProductId(item.id);
    setName(item.name);
    setPrice(String(item.price_cents / 100).replace('.', ','));
    setStock(String(item.stock));
  }
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-5">
        <DataCard
          title={`Bebidas de ${displayDate(selectedDate)}`}
          subtitle={`Total vendido: ${money.format(total / 100)}`}
          count={sales.reduce((sum, item) => sum + item.quantity, 0)}
        >
          {sales.length ? (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Bebida</th>
                  <th>Cliente</th>
                  <th>Quantidade</th>
                  <th className="text-right">Total</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sales.map((item) => (
                  <tr key={item.id}>
                    <td className="font-bold">{item.product_name}</td>
                    <td>{item.client}</td>
                    <td>{item.quantity}</td>
                    <td className="text-right font-bold">
                      {money.format(
                        (item.quantity * item.unit_price_cents) / 100,
                      )}
                    </td>
                    <td className="w-20">
                      <div className="flex justify-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => editSale(item)}
                          aria-label="Editar venda"
                        >
                          <Pencil />
                        </Button>
                        <Delete
                          onClick={() => remove('beverageSale', item.id)}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty text="Nenhuma bebida vendida neste dia." />
          )}
        </DataCard>
        <DataCard
          title="Estoque atual"
          subtitle="Preço e saldo disponíveis"
          count={products.length}
        >
          {products.length ? (
            <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
              {products.map((item) => (
                <article
                  key={item.id}
                  className="rounded-xl border bg-muted/25 p-4"
                >
                  <div className="flex justify-between gap-2">
                    <strong>{item.name}</strong>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-bold ${item.stock < 5 ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}
                    >
                      {item.stock} un.
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {money.format(item.price_cents / 100)}
                  </p>
                  <div className="mt-3 flex justify-end border-t pt-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => editProduct(item)}
                      aria-label="Editar bebida"
                    >
                      <Pencil />
                    </Button>
                    <Delete onClick={() => remove('product', item.id)} />
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <Empty text="Cadastre a primeira bebida ao lado." />
          )}
        </DataCard>
      </div>
      <aside className="space-y-5">
        <form id="entry-form" className="form-card" onSubmit={sale}>
          <FormTitle
            title={editingSaleId ? 'Editar venda' : 'Vender bebida'}
            text="O preço entra automaticamente."
          />
          <Field label="Bebida">
            <NativeSelect
              className="w-full"
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              required
            >
              <NativeSelectOption value="" disabled>
                Selecione uma opção
              </NativeSelectOption>
              {products.map((item) => (
                <NativeSelectOption key={item.id} value={String(item.id)}>
                  {item.name} · {item.stock} un.
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantidade">
              <Input
                type="number"
                min="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </Field>
            <Field label="Cliente">
              <Input
                value={client}
                onChange={(e) => setClient(e.target.value)}
              />
            </Field>
          </div>
          {editingSaleId && (
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={() => {
                setEditingSaleId(null);
                setProductId('');
                setQuantity('1');
                setClient('Cliente');
              }}
            >
              <X /> Cancelar edição
            </Button>
          )}
          <Submit disabled={!products.length} loading={selling}>
            {editingSaleId ? 'Salvar venda' : 'Registrar venda'}
          </Submit>
        </form>
        <form className="form-card" onSubmit={product}>
          <FormTitle
            title={editingProductId ? 'Editar bebida' : 'Cadastrar bebida'}
            text="Defina preço e estoque inicial."
          />
          <Field label="Nome">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Heineken"
              required
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Preço">
              <Input
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </Field>
            <Field label="Estoque">
              <Input
                type="number"
                min="0"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
              />
            </Field>
          </div>
          {editingProductId && (
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={() => {
                setEditingProductId(null);
                setName('');
                setPrice('6');
                setStock('0');
              }}
            >
              <X /> Cancelar edição
            </Button>
          )}
          <Submit loading={creatingProduct}>
            {editingProductId ? 'Salvar bebida' : 'Cadastrar bebida'}
          </Submit>
        </form>
      </aside>
    </div>
  );
}

function Expenses({
  items,
  selectedDate,
  post,
  remove,
}: {
  items: Expense[];
  selectedDate: string;
  post: (payload: Record<string, unknown>, success: string) => Promise<boolean>;
  remove: (entity: string, id: number) => Promise<void>;
}) {
  const [description, setDescription] = useState(''),
    [category, setCategory] = useState(''),
    [payment, setPayment] = useState(''),
    [amount, setAmount] = useState(''),
    [professional, setProfessional] = useState<'' | 'Flávio' | 'Fernando'>(
      '',
    ),
    [submitting, setSubmitting] = useState(false);
  const total = items.reduce((sum, item) => sum + item.amount_cents, 0);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    try {
      if (
        await post(
          {
            entity: 'expense',
            date: selectedDate,
            description,
            category,
            payment,
            amountCents: toCents(amount),
            professional: professional || undefined,
          },
          'Gasto adicionado.',
        )
      ) {
        setDescription('');
        setCategory('');
        setPayment('');
        setAmount('');
        setProfessional('');
      }
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <DataCard
        title={`Gastos de ${displayDate(selectedDate)}`}
        subtitle={`Total do dia: ${money.format(total / 100)}`}
        count={items.length}
      >
        {items.length ? (
          <table className="data-table">
            <thead>
              <tr>
                <th>Descrição</th>
                <th>Categoria</th>
                <th>Profissional</th>
                <th>Pagamento</th>
                <th className="text-right">Valor</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="font-bold">{item.description}</td>
                  <td>{item.category}</td>
                  <td>{item.professional ?? 'Geral'}</td>
                  <td>{item.payment}</td>
                  <td className="text-right font-bold">
                    {money.format(item.amount_cents / 100)}
                  </td>
                  <td className="w-10">
                    <Delete onClick={() => remove('expense', item.id)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty text="Nenhum gasto lançado neste dia." />
        )}
      </DataCard>
      <form id="entry-form" className="form-card" onSubmit={submit}>
        <FormTitle title="Novo gasto" text="Registre as saídas da barbearia." />
        <Field label="Descrição">
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ex.: Produtos de limpeza"
            required
          />
        </Field>
        <Field label="Categoria">
          <NativeSelect
            className="w-full"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            required
          >
            <NativeSelectOption value="" disabled>
              Selecione uma opção
            </NativeSelectOption>
            <NativeSelectOption>Material</NativeSelectOption>
            <NativeSelectOption>Manutenção</NativeSelectOption>
            <NativeSelectOption>Aluguel</NativeSelectOption>
            <NativeSelectOption>Contas</NativeSelectOption>
            <NativeSelectOption>Outros</NativeSelectOption>
          </NativeSelect>
        </Field>
        <Field label="Profissional (opcional)">
          <NativeSelect
            className="w-full"
            value={professional}
            onChange={(e) =>
              setProfessional(e.target.value as '' | 'Flávio' | 'Fernando')
            }
          >
            <NativeSelectOption value="">Geral (barbearia)</NativeSelectOption>
            <NativeSelectOption>Flávio</NativeSelectOption>
            <NativeSelectOption>Fernando</NativeSelectOption>
          </NativeSelect>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Pagamento">
            <Payment value={payment} onChange={setPayment} />
          </Field>
          <Field label="Valor">
            <Input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </Field>
        </div>
        <Submit loading={submitting}>Adicionar gasto</Submit>
      </form>
    </div>
  );
}

function MonthlyShares({ total }: { total: PeriodSummary }) {
  return (
    <>
      <ShareCard
        icon={<CircleDollarSign />}
        label="Total do mês"
        value={total.services}
        detail={`${total.count} atendimento${total.count === 1 ? '' : 's'}${total.unpaidCount > 0 ? `, ${total.unpaidCount} não pago${total.unpaidCount === 1 ? '' : 's'} (fora do total)` : ''}`}
        className="border-[#f2a24a]/45 bg-[#fff7ea]"
      />
      <ShareCard
        icon={<Scissors />}
        label="Parte do Flávio · 60%"
        value={total.flavio.share}
        detail={`Fez ${money.format(total.flavio.gross / 100)} no mês`}
        note={exclusiveNote(total.flavio)}
        className="border-[#8fc8b9] bg-[#e7f3ef]"
      />
      <ShareCard
        icon={<Scissors />}
        label="Parte do Fernando · 60%"
        value={total.fernando.share}
        detail={`Fez ${money.format(total.fernando.gross / 100)} no mês`}
        note={exclusiveNote(total.fernando)}
        className="border-[#b6b9dd] bg-[#eeeefa]"
      />
      <ShareCard
        icon={<Banknote />}
        label="Parte da barbearia · 40%"
        value={total.shop.share}
        detail={`${money.format(total.flavio.shopShare / 100)} do Flávio + ${money.format(total.fernando.shopShare / 100)} do Fernando`}
        className="bg-card"
      />
    </>
  );
}
const exclusiveNote = ({
  shopOnly,
  professionalOnly,
}: {
  shopOnly: number;
  professionalOnly: number;
}) =>
  [
    professionalOnly > 0 &&
      `${money.format(professionalOnly / 100)} em serviços 100% do profissional`,
    shopOnly > 0 &&
      `${money.format(shopOnly / 100)} em serviços 100% da barbearia`,
  ]
    .filter(Boolean)
    .join(' e ')
    .replace(/^(.)/, 'Inclui $1') || undefined;
function ShareCard({
  icon,
  label,
  value,
  detail,
  note,
  className,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  detail: string;
  note?: string;
  className: string;
}) {
  return (
    <article className={`rounded-2xl border p-5 shadow-sm ${className}`}>
      <div className="flex items-center gap-2 text-sm font-bold [&_svg]:size-4">
        {icon}
        {label}
      </div>
      <p className="mt-3 text-3xl font-black tracking-tight tabular-nums">
        {money.format(value / 100)}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </article>
  );
}

function Monthly({
  summary: { total, days },
}: {
  summary: ReturnType<typeof buildMonthlySummary>;
}) {
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <DataCard
        title="Divisão por dia"
        subtitle="Flávio + Fernando + barbearia = total do dia"
        count={days.length}
      >
        {days.length ? (
          <table className="data-table">
            <thead>
              <tr>
                <th>Data</th>
                <th className="text-right">Flávio (60%)</th>
                <th className="text-right">Fernando (60%)</th>
                <th className="text-right">Barbearia (40%)</th>
                <th className="text-right">Total do dia</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => {
                const extras = [
                  day.tips > 0 && `Caixinha ${money.format(day.tips / 100)}`,
                  day.drinks > 0 && `Bebidas ${money.format(day.drinks / 100)}`,
                  day.expenses > 0 &&
                    `Gastos ${money.format(day.expenses / 100)}`,
                  day.unpaidCount > 0 &&
                    `${day.unpaidCount} não pago${day.unpaidCount === 1 ? '' : 's'}`,
                ].filter(Boolean);
                return (
                  <tr key={day.date}>
                    <td className="align-top">
                      <strong>{displayDate(day.date)}</strong>
                      {extras.length > 0 && <small>{extras.join(' · ')}</small>}
                    </td>
                    <ShareCell share={day.flavio.share} gross={day.flavio.gross} />
                    <ShareCell
                      share={day.fernando.share}
                      gross={day.fernando.gross}
                    />
                    <ShareCell share={day.shop.share} />
                    <ShareCell share={day.services} />
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 bg-[#fff7ea]">
              <tr>
                <td className="align-top">
                  <strong>Total do mês</strong>
                </td>
                <ShareCell share={total.flavio.share} gross={total.flavio.gross} />
                <ShareCell
                  share={total.fernando.share}
                  gross={total.fernando.gross}
                />
                <ShareCell share={total.shop.share} />
                <ShareCell share={total.services} />
              </tr>
            </tfoot>
          </table>
        ) : (
          <Empty text="Nenhum movimento neste mês." />
        )}
      </DataCard>
      <section className="rounded-2xl border bg-card p-5 shadow-sm">
        <FormTitle
          title="Acerto final do mês"
          text="A parte de cada um, com caixinha, gastos e outros ajustes."
        />
        <div className="mt-4 space-y-4">
          <Settlement
            name="Flávio"
            className="border-[#8fc8b9] bg-[#e7f3ef]"
            result="Falta receber"
            final={total.flavio.final}
            lines={[
              ['Parte dos serviços (60%)', total.flavio.share],
              ['Caixinha', total.flavio.tips],
              ['Clientes que não pagaram', -total.flavio.unpaid],
              ['Gastos', -total.flavio.expenses],
              ['Já recebido no PIX FLAVIO', -total.flavio.pixPaid],
            ]}
          />
          <Settlement
            name="Fernando"
            className="border-[#b6b9dd] bg-[#eeeefa]"
            result="Falta receber"
            final={total.fernando.final}
            lines={[
              ['Parte dos serviços (60%)', total.fernando.share],
              ['Caixinha', total.fernando.tips],
              ['Clientes que não pagaram', -total.fernando.unpaid],
              ['Gastos', -total.fernando.expenses],
            ]}
          />
          <Settlement
            name="Barbearia"
            className="bg-muted/45"
            result="Saldo"
            final={total.shop.final}
            lines={[
              ['Parte dos serviços (40%)', total.shop.share],
              ['Compensação de não pagos', total.shop.unpaid],
              ['Bebidas', total.shop.drinks],
              ['Gastos da barbearia', -total.shop.expenses],
            ]}
          />
        </div>
      </section>
    </div>
  );
}
function ShareCell({ share, gross }: { share: number; gross?: number }) {
  return (
    <td className="whitespace-nowrap text-right align-top tabular-nums">
      <strong>{money.format(share / 100)}</strong>
      {gross !== undefined && gross > 0 && (
        <small>fez {money.format(gross / 100)}</small>
      )}
    </td>
  );
}
function Settlement({
  name,
  lines,
  result,
  final,
  className,
}: {
  name: string;
  lines: [label: string, cents: number][];
  result: string;
  final: number;
  className: string;
}) {
  return (
    <div className={`rounded-xl border p-4 text-sm ${className}`}>
      <h4 className="mb-2 font-black">{name}</h4>
      {lines
        .filter(([, cents], index) => index === 0 || cents !== 0)
        .map(([label, cents], index) => (
          <div key={label} className="flex justify-between gap-3 py-0.5">
            <span className="text-muted-foreground">{label}</span>
            <span
              className={`whitespace-nowrap font-semibold tabular-nums ${cents < 0 ? 'text-red-700' : ''}`}
            >
              {index > 0 && (cents < 0 ? '− ' : '+ ')}
              {money.format(Math.abs(cents) / 100)}
            </span>
          </div>
        ))}
      <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-foreground/15 pt-2 font-black">
        <span>{result}</span>
        <span
          className={`whitespace-nowrap text-lg tabular-nums ${final < 0 ? 'text-red-700' : ''}`}
        >
          {money.format(final / 100)}
        </span>
      </div>
    </div>
  );
}

const dayTotals = () => ({
  flavio: 0,
  fernando: 0,
  services: 0,
  caixinha: 0,
  naoPagou: 0,
  drinks: 0,
  expenses: 0,
  flavioExpenses: 0,
  fernandoExpenses: 0,
  flavioPixPaid: 0,
  flavioAdjustment: 0,
  fernandoAdjustment: 0,
  flavioTips: 0,
  fernandoTips: 0,
});
function Nav({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition ${active ? 'bg-white/12 text-white' : 'text-white/55 hover:bg-white/7 hover:text-white'} [&_svg]:size-4`}
    >
      {icon}
      {children}
    </button>
  );
}
function Summary({
  icon,
  label,
  value,
  highlight = false,
  valueClassName,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  highlight?: boolean;
  valueClassName?: string;
}) {
  return (
    <article
      className={`rounded-2xl border p-5 shadow-sm ${highlight ? 'border-[#f2a24a]/45 bg-[#fff7ea]' : 'bg-card'}`}
    >
      <span
        className={`mb-4 grid size-9 place-items-center rounded-xl [&_svg]:size-4 ${highlight ? 'bg-[#f2a24a] text-[#172b36]' : 'bg-muted text-muted-foreground'}`}
      >
        {icon}
      </span>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={`mt-1 text-2xl font-black tracking-tight tabular-nums ${valueClassName || ''}`}>
        {value}
      </p>
    </article>
  );
}
function ProfessionalSplitSummary({
  flavio,
  fernando,
  flavioExpenses = 0,
  fernandoExpenses = 0,
  flavioPixPaid = 0,
  flavioAdjustment = 0,
  fernandoAdjustment = 0,
  flavioTips = 0,
  fernandoTips = 0,
}: {
  flavio: number;
  fernando: number;
  flavioExpenses?: number;
  fernandoExpenses?: number;
  flavioPixPaid?: number;
  flavioAdjustment?: number;
  fernandoAdjustment?: number;
  flavioTips?: number;
  fernandoTips?: number;
}) {
  return (
    <article className="rounded-2xl border bg-card p-5 shadow-sm">
      <span className="mb-3 grid size-9 place-items-center rounded-xl bg-muted text-muted-foreground [&_svg]:size-4">
        <WalletCards />
      </span>
      <p className="text-sm text-muted-foreground">Repasses dos profissionais</p>
      <div className="mt-2 grid grid-cols-2 gap-3">
        <div>
          <p className="text-xs font-semibold text-[#397567]">Flávio</p>
          <p className="text-lg font-black tabular-nums">
            {money.format(professionalBalance(flavio, flavioExpenses, flavioPixPaid, flavioAdjustment, flavioTips) / 100)}
          </p>
          {flavioExpenses > 0 && (
            <p className="text-xs text-red-600">
              -{money.format(flavioExpenses / 100)} em gastos
            </p>
          )}
          {flavioPixPaid > 0 && (
            <p className="text-xs text-muted-foreground">
              -{money.format(flavioPixPaid / 100)} já pagos via PIX FLAVIO
            </p>
          )}
        </div>
        <div>
          <p className="text-xs font-semibold text-[#565b91]">Fernando</p>
          <p className="text-lg font-black tabular-nums">
            {money.format(professionalBalance(fernando, fernandoExpenses, 0, fernandoAdjustment, fernandoTips) / 100)}
          </p>
          {fernandoExpenses > 0 && (
            <p className="text-xs text-red-600">
              -{money.format(fernandoExpenses / 100)} em gastos
            </p>
          )}
        </div>
      </div>
    </article>
  );
}
function TipsSummary({
  flavio,
  fernando,
}: {
  flavio: number;
  fernando: number;
}) {
  return (
    <article className="rounded-2xl border bg-card p-5 shadow-sm">
      <span className="mb-3 grid size-9 place-items-center rounded-xl bg-muted text-muted-foreground [&_svg]:size-4">
        <Banknote />
      </span>
      <p className="text-sm text-muted-foreground">Caixinha</p>
      <div className="mt-2 grid grid-cols-2 gap-3">
        <div>
          <p className="text-xs font-semibold text-[#397567]">Flávio</p>
          <p className="text-lg font-black tabular-nums text-amber-600">
            {money.format(flavio / 100)}
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold text-[#565b91]">Fernando</p>
          <p className="text-lg font-black tabular-nums text-amber-600">
            {money.format(fernando / 100)}
          </p>
        </div>
      </div>
    </article>
  );
}
function DataCard({
  title,
  subtitle,
  count,
  children,
}: {
  title: string;
  subtitle: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <div>
          <h3 className="font-bold">{title}</h3>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <span className="rounded-full bg-[#f2a24a]/15 px-3 py-1 text-xs font-bold text-[#a45113]">
          {count} registros
        </span>
      </div>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}
function FormTitle({ title, text }: { title: string; text: string }) {
  return (
    <div className="mb-1">
      <h3 className="font-bold">{title}</h3>
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  );
}
function DashboardSkeleton() {
  return (
    <section
      className="space-y-4"
      role="status"
      aria-live="polite"
      aria-label="Carregando dados"
    >
      <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
        <LoaderCircle className="size-5 animate-spin text-[#d47724]" />
        Carregando dados...
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="professional-carousel">
          {[0, 1].map((panel) => (
            <div
              key={panel}
              className="min-h-72 overflow-hidden rounded-2xl border bg-card shadow-sm"
            >
              <div className="space-y-2 border-b p-4">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-6 w-32" />
                <Skeleton className="h-3 w-40" />
              </div>
              <div className="space-y-4 p-4">
                {[0, 1, 2].map((row) => (
                  <div key={row} className="flex items-center gap-4">
                    <Skeleton className="h-9 flex-1" />
                    <Skeleton className="h-9 w-20" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="space-y-4 rounded-2xl border bg-card p-4 shadow-sm">
          <Skeleton className="h-6 w-40" />
          {[0, 1, 2, 3, 4].map((field) => (
            <Skeleton key={field} className="h-11 w-full" />
          ))}
        </div>
      </div>
    </section>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-xs font-bold text-muted-foreground">
      <span>{label}</span>
      {children}
    </label>
  );
}
function DailySummary({
  date,
  appointments,
  monthlyCuts,
  expenses,
  sales,
}: {
  date: string;
  appointments: Appointment[];
  monthlyCuts: MonthlyCut[];
  expenses: Expense[];
  sales: BeverageSale[];
}) {
  const entries = buildDailySummary({ appointments, monthlyCuts, expenses, sales });
  const tones = {
    note: 'border-border/60 bg-muted/35 text-foreground',
    tip: 'border-emerald-200 bg-emerald-50 text-emerald-950',
    warning: 'border-orange-200 bg-orange-50 text-orange-950',
  };
  return (
    <section
      className="mb-6 rounded-2xl border bg-card p-4 shadow-sm sm:p-5"
      aria-labelledby="daily-summary-title"
    >
      <div className="mb-4 flex items-center gap-3">
        <span
          className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground"
          aria-hidden="true"
        >
          <ReceiptText className="size-4" />
        </span>
        <div>
          <h2 id="daily-summary-title" className="font-bold">
            Resumo do dia · {displayDate(date)}
          </h2>
          <p className="text-xs text-muted-foreground">
            Caixinhas, pagamentos e movimentações desta data.
          </p>
        </div>
      </div>
      {entries.length > 0 ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {entries.map((entry) => (
            <li
              key={entry.key}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-sm leading-relaxed ${tones[entry.tone]}`}
            >
              <span
                className="mt-2 size-1.5 shrink-0 rounded-full bg-current opacity-60"
                aria-hidden="true"
              />
              <span>{entry.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Nenhuma movimentação registrada neste dia.</p>
      )}
    </section>
  );
}
function Payment({
  value,
  onChange,
  name,
}: {
  value: string;
  onChange: (value: string) => void;
  name?: string;
}) {
  return (
    <NativeSelect
      className="w-full"
      name={name}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required
    >
      <NativeSelectOption value="" disabled>
        Selecione uma opção
      </NativeSelectOption>
      <NativeSelectOption>QR/CODE</NativeSelectOption>
      <NativeSelectOption>Débito</NativeSelectOption>
      <NativeSelectOption>Crédito</NativeSelectOption>
      <NativeSelectOption>Dinheiro</NativeSelectOption>
      <NativeSelectOption>PIX WILLIAN</NativeSelectOption>
      <NativeSelectOption>PIX FLAVIO</NativeSelectOption>
      <NativeSelectOption>Misto</NativeSelectOption>
      <NativeSelectOption>Não pagou</NativeSelectOption>
    </NativeSelect>
  );
}
function Split({ cents, tipCents = 0, distribution = 'split', payment = '' }: { cents: number; tipCents?: number; distribution?: string; payment?: string }) {
  const rate = professionalRate(distribution);
  const item = { amount_cents: cents, distribution, payment };
  const unpaid = payment === 'Não pagou';
  const share = unpaid ? -unpaidShopShare(item) : professionalShare(item);
  return (
    <div className="grid grid-cols-2 gap-3 rounded-xl bg-muted/55 p-3 text-sm">
      <div>
        <p className="text-xs text-muted-foreground">Profissional · {unpaid ? 'desconto' : `${rate * 100}%`}{tipCents > 0 ? ' + caixinha' : ''}</p>
        <p className={`font-bold ${unpaid ? 'text-red-600' : ''}`}>{money.format((share + tipCents) / 100)}</p>
      </div>
      <div>
        <p className="text-xs text-muted-foreground">Barbearia · {unpaid ? 'a compensar' : `${Math.round((1 - rate) * 100)}%`}</p>
        <p className="font-bold">{money.format(unpaidShopShare(item) / 100)}</p>
      </div>
    </div>
  );
}
function Submit({
  children,
  disabled = false,
  loading = false,
}: {
  children: ReactNode;
  disabled?: boolean;
  loading?: boolean;
}) {
  return (
    <Button
      type="submit"
      disabled={disabled || loading}
      aria-busy={loading}
      className="mt-1 h-11 w-full bg-[#172b36] font-bold text-white hover:bg-[#274553]"
    >
      {loading ? <LoaderCircle className="animate-spin" /> : <Plus />}
      {loading ? 'Salvando...' : children}
    </Button>
  );
}
function Delete({ onClick }: { onClick: () => Promise<void> }) {
  const [loading, setLoading] = useState(false);
  async function handleClick() {
    setLoading(true);
    try {
      await onClick();
    } finally {
      setLoading(false);
    }
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      className="text-muted-foreground hover:text-red-700"
      onClick={() => void handleClick()}
      disabled={loading}
      aria-busy={loading}
      aria-label={loading ? 'Excluindo' : 'Excluir'}
    >
      {loading ? <LoaderCircle className="animate-spin" /> : <Trash2 />}
    </Button>
  );
}
function Empty({ text }: { text: string }) {
  return (
    <div className="grid min-h-44 place-items-center p-8 text-center text-sm text-muted-foreground">
      <div>
        <CalendarDays className="mx-auto mb-3 size-7 opacity-40" />
        <p>{text}</p>
      </div>
    </div>
  );
}
function ProfessionalCard({
  daily,
  monthly,
}: {
  daily: ReturnType<typeof dayTotals>;
  monthly: PeriodSummary;
}) {
  return (
    <section className="rounded-2xl bg-[#172b36] p-5 text-white shadow-sm">
      <p className="mb-4 text-xs font-bold uppercase tracking-[.14em] text-white/55">
        Repasses por profissional no dia
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl bg-white/7 p-4">
          <PersonSummary
            name="Flávio"
            total={daily.flavio}
            adjustment={daily.flavioAdjustment}
            tips={daily.flavioTips}
            expenses={daily.flavioExpenses}
            paidShare={daily.flavioPixPaid}
          />
        </div>
        <div className="rounded-xl bg-white/7 p-4">
          <PersonSummary
            name="Fernando"
            total={daily.fernando}
            adjustment={daily.fernandoAdjustment}
            tips={daily.fernandoTips}
            expenses={daily.fernandoExpenses}
          />
        </div>
      </div>
      <div className="mt-4 grid gap-2 rounded-xl border border-white/10 p-3 text-xs text-white/65 sm:grid-cols-2">
        <span>Flávio no mês (60%): {money.format(monthly.flavio.share / 100)}</span>
        <span>Fernando no mês (60%): {money.format(monthly.fernando.share / 100)}</span>
      </div>
    </section>
  );
}
function PersonSummary({
  name,
  total,
  expenses = 0,
  paidShare = 0,
  adjustment = 0,
  tips = 0,
}: {
  name: string;
  total: number;
  expenses?: number;
  paidShare?: number;
  adjustment?: number;
  tips?: number;
}) {
  const share = professionalBalance(total, expenses, paidShare, adjustment, tips);
  return (
    <div>
      <div className="flex items-center justify-between">
        <span className="font-bold">{name}</span>
        <span className="font-black tabular-nums">
          {money.format(total / 100)}
        </span>
      </div>
      <div className="mt-2 flex justify-between gap-2 text-xs opacity-60">
        <span>Profissional: {money.format(professionalBalance(total, 0, 0, adjustment, tips) / 100)}</span>
        <span>Barbearia: {money.format(shopServiceShare(total - tips, adjustment) / 100)}</span>
      </div>
      {paidShare > 0 && (
        <div className="mt-2 flex justify-between gap-2 text-xs">
          <span>PIX FLAVIO · repasse já pago</span>
          <span>-{money.format(paidShare / 100)}</span>
        </div>
      )}
      {(expenses > 0 || paidShare > 0 || adjustment !== 0) && (
        <div className="mt-2 flex justify-between gap-2 text-xs">
          {expenses > 0 && <span className="text-red-600">
            Gastos dele: -{money.format(expenses / 100)}
          </span>}
          <span className="font-bold">
            Repasse líquido: {money.format(share / 100)}
          </span>
        </div>
      )}
    </div>
  );
}
