import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  LogOut,
  Moon,
  Package,
  PanelRight,
  Pencil,
  Plus,
  ReceiptText,
  Save,
  Store,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import {
  AuthScreen,
  PENDING_REGISTRATION_STORAGE_KEY,
  REGISTRATION_COMPLETED_EVENT,
  SplashScreen,
} from "./AuthScreens.jsx";
import { supabase } from "./supabase.js";

const STORAGE_KEY = "controle-reposicao-v1";
const THEME_STORAGE_KEY = "points-theme-preference";

function hasPendingRegistration() {
  try {
    return Boolean(window.sessionStorage.getItem(PENDING_REGISTRATION_STORAGE_KEY));
  } catch (error) {
    console.error("Não foi possível verificar o cadastro pendente.", error);
    return false;
  }
}

const fieldClass =
  "h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10";

function emptyData() {
  return { unitPrice: 0, products: [], points: [], orders: [], expenses: [], sales: [] };
}

function normalizeData(value) {
  if (!value || !Array.isArray(value.points) || !Array.isArray(value.orders)) return null;
  const unitPrice = Number.isFinite(value.unitPrice) && value.unitPrice >= 0 ? value.unitPrice : 0;
  const products = Array.isArray(value.products)
    ? value.products.filter(
        (product) =>
          product &&
          typeof product.id === "string" &&
          typeof product.name === "string" &&
          Number.isFinite(product.unitPrice) &&
          product.unitPrice >= 0,
      )
    : [];
  if (!products.length && unitPrice > 0) {
    products.push({ id: "legacy-default-product", name: "Produto antigo", unitPrice });
  }

  return {
    unitPrice,
    products,
    points: value.points.filter(
      (point) => point && typeof point.id === "string" && typeof point.name === "string",
    ),
    expenses: Array.isArray(value.expenses)
      ? value.expenses.filter(
          (expense) =>
            expense &&
            typeof expense.id === "string" &&
            typeof expense.name === "string" &&
            expense.name.trim().length > 0 &&
            Number.isFinite(expense.amount) &&
            expense.amount > 0 &&
            typeof expense.date === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(expense.date),
        )
      : [],
    sales: Array.isArray(value.sales)
      ? value.sales.filter(
          (sale) =>
            sale &&
            typeof sale.id === "string" &&
            typeof sale.name === "string" &&
            sale.name.trim().length > 0 &&
            Number.isFinite(sale.amount) &&
            sale.amount > 0 &&
            typeof sale.date === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(sale.date),
        ).map((sale) => ({
          ...sale,
          quantity:
            Number.isInteger(sale.quantity) && sale.quantity > 0 ? sale.quantity : 1,
        }))
      : [],
    orders: value.orders.filter(
      (order) => order && typeof order.id === "string" && typeof order.pointId === "string",
    ).map((order) => {
      const items = Array.isArray(order.items)
        ? order.items
            .filter(
              (item) =>
                item &&
                typeof item.name === "string" &&
                Number.isInteger(item.quantity) &&
                item.quantity > 0 &&
                Number.isFinite(item.unitPrice) &&
                item.unitPrice >= 0,
            )
            .map((item, index) => ({
              id: typeof item.id === "string" ? item.id : `${order.id}-${index}`,
              productId: typeof item.productId === "string" ? item.productId : null,
              name: item.name,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
            }))
        : [];
      return {
        ...order,
        items:
          items.length > 0
            ? items
            : [
                {
                  id: `${order.id}-legacy`,
                  productId: null,
                  name: "Produto",
                  quantity: Number.isInteger(order.quantity) && order.quantity > 0 ? order.quantity : 1,
                  unitPrice:
                    Number.isFinite(order.unitPrice) && order.unitPrice >= 0 ? order.unitPrice : 0,
                },
              ],
      };
    }),
  };
}

function money(value) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(Number.isFinite(value) ? value : 0);
}

function formatPriceValue(value) {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function maskCurrency(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return "";
  const amount = Number(digits) / 100;
  return Number.isFinite(amount) ? formatPriceValue(amount) : "";
}

function parseCurrency(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  const amount = digits ? Number(digits) / 100 : 0;
  return Number.isFinite(amount) ? amount : Number.NaN;
}

function localDate() {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  return new Date(now.getTime() - offset * 60 * 1000).toISOString().slice(0, 10);
}

function formatDate(value) {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function getProfileName(user) {
  const metadata = user.user_metadata ?? {};
  const name = [metadata.full_name, metadata.name].find(
    (value) => typeof value === "string" && value.trim(),
  );
  return name?.trim() || user.email?.split("@")[0] || "Minha conta";
}

function getThemePreference() {
  const preference = window.localStorage.getItem(THEME_STORAGE_KEY);
  return preference === "light" || preference === "dark" ? preference : "system";
}

function createId() {
  return globalThis.crypto?.randomUUID?.() ??
    `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function getTotals(orders) {
  const totalsInCents = orders.reduce(
    (totals, order) => {
      const items = order.items ?? [
        { quantity: order.quantity, unitPrice: order.unitPrice },
      ];
      totals.orders += items.reduce(
        (sum, item) => sum + Math.round(item.quantity * item.unitPrice * 100),
        0,
      );
      totals.received += Math.round(order.received * 100);
      totals.quantity += items.reduce((sum, item) => sum + item.quantity, 0);
      return totals;
    },
    { orders: 0, received: 0, quantity: 0 },
  );

  return {
    orders: totalsInCents.orders / 100,
    received: totalsInCents.received / 100,
    quantity: totalsInCents.quantity,
  };
}

function getOrderTotalCents(order) {
  const items = order.items ?? [
    { quantity: order.quantity, unitPrice: order.unitPrice },
  ];
  return items.reduce(
    (total, item) => total + Math.round(item.quantity * item.unitPrice * 100),
    0,
  );
}

function CurrencyInput({ id, label, value, onChange, className = fieldClass, ...props }) {
  const inputRef = useRef(null);

  function handleChange(event) {
    const nextValue = maskCurrency(event.currentTarget.value);
    onChange(nextValue);
    requestAnimationFrame(() => {
      inputRef.current?.setSelectionRange(nextValue.length, nextValue.length);
    });
  }

  return (
    <input
      ref={inputRef}
      id={id}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      aria-label={label}
      className={className}
      placeholder="0,00"
      value={value}
      onChange={handleChange}
      {...props}
    />
  );
}

function SummaryCard({
  title,
  value,
  hint,
  icon: Icon,
  tone = "slate",
  mobileAction,
}) {
  const tones = {
    slate: "border-slate-200 bg-white text-slate-500",
    green: "border-emerald-200 bg-emerald-50/60 text-emerald-700",
    amber: "border-amber-200 bg-amber-50/70 text-amber-700",
  };
  const iconTones = {
    slate: "bg-slate-100 text-slate-500",
    green: "bg-emerald-100 text-emerald-700",
    amber: "bg-amber-100 text-amber-700",
  };
  const actionTones = {
    slate: "text-slate-600 hover:bg-slate-100 focus:ring-slate-500/20",
    green: "text-emerald-700 hover:bg-emerald-100 focus:ring-emerald-500/20",
    amber: "text-amber-700 hover:bg-amber-100 focus:ring-amber-500/20",
  };
  return (
    <article className={`relative min-w-0 rounded-xl border p-2 text-center sm:rounded-2xl sm:p-5 sm:text-left ${tones[tone]}`}>
      {mobileAction && (
        <button
          type="button"
          aria-label={mobileAction.label}
          aria-expanded={mobileAction.expanded}
          aria-controls={mobileAction.controls}
          onClick={mobileAction.onClick}
          className={`absolute left-2 top-2 grid size-9 place-items-center rounded-lg bg-transparent transition focus:outline-none focus:ring-4 xl:hidden ${mobileAction.replaceIconAtMedium || mobileAction.hideAtMedium ? "md:hidden" : ""} ${actionTones[tone]}`}
        >
          <Plus size={18} strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}
      <div className="flex min-w-0 flex-col items-center gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <div className="w-full min-w-0">
          <p className="min-h-6 text-xs font-medium leading-3 sm:min-h-0 sm:text-sm sm:leading-normal">
            {title}
          </p>
          <strong className="mt-0.5 block whitespace-nowrap text-base font-semibold leading-4 tracking-tighter text-slate-900 sm:mt-2 sm:text-2xl sm:leading-tight sm:tracking-tight">
            {value}
          </strong>
        </div>
        {mobileAction?.replaceIconAtMedium ? (
          <>
            <span className={`hidden size-10 shrink-0 place-items-center rounded-xl sm:grid md:hidden xl:grid ${iconTones[tone]}`}>
              <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
            </span>
            <button
              type="button"
              aria-label={mobileAction.label}
              aria-expanded={mobileAction.expanded}
              aria-controls={mobileAction.controls}
              onClick={mobileAction.onClick}
              className="sales-summary-action size-10 shrink-0 place-items-center rounded-xl bg-emerald-700 text-white shadow-md transition hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-500/30"
            >
              <Plus size={21} strokeWidth={2.5} aria-hidden="true" />
            </button>
          </>
        ) : (
          <span className={`hidden size-10 shrink-0 place-items-center rounded-xl sm:grid ${iconTones[tone]}`}>
            <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
          </span>
        )}
      </div>
      <p className="mt-2 hidden text-xs text-slate-500 sm:block">{hint}</p>
    </article>
  );
}

function CatalogSaleForm({ products, draft, setDraft, onSubmit, className, id }) {
  const selectedProduct = products.find((product) => product.id === draft.productId);
  const quantity = Number(draft.quantity);
  const totalCents =
    selectedProduct && Number.isInteger(quantity) && quantity > 0
      ? Math.round(selectedProduct.unitPrice * 100) * quantity
      : 0;

  return (
    <form
      id={id}
      className={className ?? "grid gap-3 border-y border-slate-100 bg-slate-50/60 px-4 py-4"}
      onSubmit={onSubmit}
    >
      <label className="grid min-w-0 gap-1.5 text-xs font-medium text-slate-600">
        Produto cadastrado
        <select
          className={fieldClass}
          value={draft.productId}
          onChange={(event) =>
            setDraft((current) => ({ ...current, productId: event.target.value }))
          }
          required
        >
          <option value="">Selecione um produto</option>
          {products.map((product) => (
            <option key={product.id} value={product.id}>
              {product.name} - {money(product.unitPrice)}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1.5 text-xs font-medium text-slate-600">
        Quantidade
        <input
          className={fieldClass}
          type="number"
          min="1"
          step="1"
          value={draft.quantity}
          onChange={(event) =>
            setDraft((current) => ({ ...current, quantity: event.target.value }))
          }
          required
        />
      </label>
      <label className="grid gap-1.5 text-xs font-medium text-slate-600">
        Data da venda
        <input
          className={fieldClass}
          type="date"
          value={draft.date}
          onChange={(event) =>
            setDraft((current) => ({ ...current, date: event.target.value }))
          }
          required
        />
      </label>
      <div className="flex items-center justify-between rounded-xl bg-white px-3 py-2.5 text-sm">
        <span className="text-slate-500">Total recebido</span>
        <strong className="font-semibold text-emerald-700">{money(totalCents / 100)}</strong>
      </div>
      <button
        type="submit"
        className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-600/20"
      >
        <Plus size={17} aria-hidden="true" />
        Salvar
      </button>
    </form>
  );
}

function ExpensePanel({
  expenses,
  expanded,
  setExpanded,
  draft,
  setDraft,
  onSubmit,
  onDelete,
  sidebar = false,
}) {
  const formId = sidebar ? "add-expense-form-sidebar" : "add-expense-form";
  const sortedExpenses = [...expenses].sort(
    (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
  );

  useEffect(() => {
    if (sidebar || !expanded) return undefined;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event) {
      if (event.key === "Escape") setExpanded(false);
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [expanded, setExpanded, sidebar]);

  const addExpenseButton = (
    <button
      type="button"
      aria-expanded={expanded}
      aria-controls={formId}
      data-expense-toggle
      onClick={() => setExpanded((current) => !current)}
      className={`inline-flex shrink-0 items-center justify-center rounded-xl bg-amber-600 font-semibold text-white transition hover:bg-amber-700 focus:outline-none focus:ring-4 focus:ring-amber-500/20 ${
        sidebar
          ? "relative h-11 w-[104px] px-2 text-center text-xs leading-3 tracking-tight"
          : "hidden h-10 gap-1.5 whitespace-nowrap px-3.5 text-sm leading-none md:inline-flex"
      }`}
    >
      <Plus
        size={sidebar ? 14 : 16}
        aria-hidden="true"
        className={sidebar ? "absolute left-1.5 top-1.5" : ""}
      />
      {sidebar ? (
        <span className="flex w-full flex-col items-center text-center leading-[0.8]">
          <span>Adicionar</span>
          <span>gasto</span>
        </span>
      ) : (
        <span>Adicionar gasto</span>
      )}
    </button>
  );

  return (
    <section
      className={`relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm ${
        sidebar ? "flex max-h-[calc(100vh-2rem)] flex-col" : "mb-6"
      }`}
    >
      <div className={sidebar ? "px-4 py-4" : "flex flex-wrap items-center justify-between gap-3 px-5 py-4 pl-[68px] sm:px-6 sm:pl-6"}>
        {sidebar ? (
          <>
            <p className="text-xs font-semibold uppercase tracking-normal text-amber-700">
              Controle financeiro
            </p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">Gastos</h2>
              {addExpenseButton}
            </div>
          </>
        ) : (
          <>
            <div>
              <p className="text-xs font-semibold uppercase tracking-normal text-amber-700">
                Controle financeiro
              </p>
              <h2 className="mt-1 text-base font-semibold text-slate-900">Gastos</h2>
            </div>
            {addExpenseButton}
          </>
        )}
      </div>
      {!sidebar && (
        <button
          type="button"
          aria-label={expanded ? "Fechar controle financeiro" : "Adicionar gasto"}
          aria-expanded={expanded}
          aria-controls={formId}
          data-expense-toggle
          onClick={() => setExpanded((current) => !current)}
          className="hidden"
        >
          {expanded ? <X size={20} aria-hidden="true" /> : <Plus size={20} aria-hidden="true" />}
        </button>
      )}
      <div
        id={formId}
        data-expense-form
        className={
          sidebar
            ? expanded
              ? "block"
              : "hidden"
            : expanded
              ? "hidden md:block"
              : "hidden"
        }
      >
        <form
          className={`grid gap-3 border-t border-slate-100 bg-slate-50/60 px-5 py-4 sm:px-6 ${
            sidebar
              ? "grid-cols-1"
              : "sm:grid-cols-[minmax(0,1fr)_140px_160px_auto] sm:items-end"
          }`}
          onSubmit={onSubmit}
        >
          <label className="grid min-w-0 gap-1.5 text-xs font-medium text-slate-600">
            Nome do gasto
            <input
              className={fieldClass}
              value={draft.name}
              onChange={(event) =>
                setDraft((current) => ({ ...current, name: event.target.value }))
              }
              maxLength={80}
              placeholder="Ex.: Etiquetas"
              required
            />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-slate-600">
            Valor
            <CurrencyInput
              label="Valor do gasto"
              value={draft.amount}
              onChange={(amount) => setDraft((current) => ({ ...current, amount }))}
              required
            />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-slate-600">
            Data
            <input
              className={fieldClass}
              type="date"
              value={draft.date}
              onChange={(event) =>
                setDraft((current) => ({ ...current, date: event.target.value }))
              }
              required
            />
          </label>
          <button
            type="submit"
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-600/20"
          >
            <Save size={16} aria-hidden="true" />
            Salvar
          </button>
        </form>
      </div>
      {sortedExpenses.length ? (
        <ul
          className={`divide-y divide-slate-100 border-t border-slate-100 ${
            sidebar ? "min-h-0 flex-1 overflow-y-auto" : ""
          }`}
        >
          {sortedExpenses.map((expense) => (
            <li
              key={expense.id}
              className={`flex items-center justify-between gap-3 py-3 ${
                sidebar ? "px-4" : "px-5 sm:px-6"
              }`}
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-800">{expense.name}</p>
                <p className="mt-0.5 text-xs text-slate-500">{formatDate(expense.date)}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <strong className="text-sm font-semibold text-amber-700">
                  −{money(expense.amount)}
                </strong>
                <button
                  type="button"
                  aria-label={`Excluir gasto: ${expense.name}`}
                  title="Excluir gasto"
                  onClick={() => onDelete(expense)}
                  className="grid size-9 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus:outline-none focus:ring-4 focus:ring-rose-500/15"
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p
          className={`border-t border-slate-100 px-5 py-4 text-sm text-slate-500 ${
            sidebar ? "px-4" : "sm:px-6"
          }`}
        >
          Nenhum gasto registrado. Adicione uma despesa para descontá-la do saldo recebido.
        </p>
      )}
    </section>
  );
}

function SalesSidebar({
  sales,
  products,
  draft,
  setDraft,
  onSubmit,
  onDelete,
  onOpenProducts,
}) {
  const [formExpanded, setFormExpanded] = useState(false);
  const sortedSales = [...sales].sort(
    (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id),
  );

  return (
    <section className="flex max-h-[calc(100vh-2rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex shrink-0 items-start justify-between gap-2 px-4 py-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-normal text-emerald-700">
            Vendas avulsas
          </p>
          <h2 className="mt-1 text-base font-semibold text-slate-900">Registrar venda</h2>
        </div>
        {products.length > 0 && (
          <button
            type="button"
            aria-expanded={formExpanded}
            aria-controls="catalog-sale-form"
            onClick={() => setFormExpanded((expanded) => !expanded)}
            className="relative inline-flex h-11 w-[104px] shrink-0 items-center justify-center rounded-xl bg-emerald-700 px-2 text-center text-xs font-semibold leading-3 tracking-tight text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-600/20"
          >
            {formExpanded ? (
              <X size={14} className="absolute left-1.5 top-1.5" aria-hidden="true" />
            ) : (
              <Plus size={14} className="absolute left-1.5 top-1.5" aria-hidden="true" />
            )}
            {formExpanded ? (
              <span>Fechar</span>
            ) : (
              <span className="flex w-full flex-col items-center text-center leading-[0.8]">
                <span>Adicionar</span>
                <span>venda</span>
              </span>
            )}
          </button>
        )}
      </div>
      {products.length ? (
        formExpanded && (
          <CatalogSaleForm
            id="catalog-sale-form"
            className="grid shrink-0 gap-3 border-y border-slate-100 bg-slate-50/60 px-4 py-4"
            products={products}
            draft={draft}
            setDraft={setDraft}
            onSubmit={onSubmit}
          />
        )
      ) : (
        <div className="border-y border-slate-100 bg-slate-50/60 px-4 py-4">
          <p className="text-sm text-slate-600">
            Cadastre um produto antes de registrar uma venda avulsa.
          </p>
          <button
            type="button"
            onClick={onOpenProducts}
            className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <PanelRight size={15} aria-hidden="true" />
            Produtos e valores
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <h3 className="text-sm font-semibold text-slate-900">Vendas registradas</h3>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
            {sales.length}
          </span>
        </div>
        {sortedSales.length ? (
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {sortedSales.map((sale) => (
              <li key={sale.id} className="flex items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-800">
                    {sale.name}
                    {sale.quantity > 1 ? ` × ${sale.quantity}` : ""}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">{formatDate(sale.date)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <strong className="text-sm font-semibold text-emerald-700">
                    {money(sale.amount)}
                  </strong>
                  <button
                    type="button"
                    aria-label={`Excluir venda de ${sale.name}`}
                    title="Excluir venda"
                    onClick={() => onDelete(sale)}
                    className="grid size-9 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus:outline-none focus:ring-4 focus:ring-rose-500/15"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-t border-slate-100 px-4 py-4 text-sm text-slate-500">
            Nenhuma venda avulsa registrada.
          </p>
        )}
      </div>
    </section>
  );
}

function Stat({ label, value, tone = "slate" }) {
  const valueTone = {
    slate: "text-slate-900",
    green: "text-emerald-700",
    amber: "text-amber-700",
  };

  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <strong className={`mt-1 block truncate text-sm font-semibold ${valueTone[tone]}`}>
        {value}
      </strong>
    </div>
  );
}

function Dashboard({ user, themeToggle }) {
  const [data, setData] = useState(emptyData);
  const [dataLoading, setDataLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [profileName, setProfileName] = useState(() => getProfileName(user));
  const [profileNameDraft, setProfileNameDraft] = useState(() => getProfileName(user));
  const [profileNameEditing, setProfileNameEditing] = useState(false);
  const [profileNameSaving, setProfileNameSaving] = useState(false);
  const savingRef = useRef(false);
  const [pointName, setPointName] = useState("");
  const [selectedPointId, setSelectedPointId] = useState(null);
  const [orderFormExpanded, setOrderFormExpanded] = useState(false);
  const [expenseFormExpanded, setExpenseFormExpanded] = useState(false);
  const [expenseDraft, setExpenseDraft] = useState({
    name: "",
    amount: "",
    date: localDate(),
  });
  const [saleDraft, setSaleDraft] = useState({
    name: "",
    amount: "",
    date: localDate(),
  });
  const [salesFormOpen, setSalesFormOpen] = useState(false);
  const [salesFormClosing, setSalesFormClosing] = useState(false);
  const [expenseFormClosing, setExpenseFormClosing] = useState(false);
  const [catalogSaleDraft, setCatalogSaleDraft] = useState({
    productId: "",
    quantity: "1",
    date: localDate(),
  });
  const [productsPanelOpen, setProductsPanelOpen] = useState(false);
  const [productsPanelClosing, setProductsPanelClosing] = useState(false);
  const [productDraft, setProductDraft] = useState({ name: "", unitPrice: "" });
  const [editingProductId, setEditingProductId] = useState(null);
  const [productEditDraft, setProductEditDraft] = useState({ name: "", unitPrice: "" });
  const [orderDraft, setOrderDraft] = useState({
    date: localDate(),
    items: [{ id: createId(), productId: "", quantity: "1", unitPrice: "" }],
  });
  const [editingOrderId, setEditingOrderId] = useState(null);
  const [editPriceDrafts, setEditPriceDrafts] = useState({});
  const [paymentDrafts, setPaymentDrafts] = useState({});
  const [pendingDelete, setPendingDelete] = useState(null);
  const [notice, setNotice] = useState(null);

  const pointSectionRef = useRef(null);
  const shouldScrollToPointRef = useRef(false);
  const cancelDeleteRef = useRef(null);
  const noticeTimer = useRef(null);

  useEffect(() => {
    let active = true;
    setData(emptyData());
    setDataLoading(true);
    setLoadError("");

    async function loadData() {
      const { data: savedRow, error } = await supabase
        .from("user_data")
        .select("data")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) throw error;

      if (savedRow) {
        const savedData = normalizeData(savedRow.data);
        if (!savedData) throw new Error("Os dados da conta estão em um formato inválido.");
        if (active) {
          setData(savedData);
        }
      } else {
        let initialData = emptyData();
        const legacyData = localStorage.getItem(STORAGE_KEY);
        if (legacyData !== null) {
          let parsedData;
          try {
            parsedData = JSON.parse(legacyData);
          } catch {
            throw new Error("Os dados antigos deste navegador não puderam ser lidos.");
          }
          initialData = normalizeData(parsedData);
          if (!initialData) throw new Error("Os dados antigos deste navegador estão inválidos.");
        }

        const { error: saveError } = await supabase.from("user_data").upsert({
          user_id: user.id,
          data: initialData,
        });
        if (saveError) throw saveError;

        if (legacyData !== null) localStorage.removeItem(STORAGE_KEY);
        if (active) {
          setData(initialData);
        }
      }

      if (active) setDataLoading(false);
    }

    loadData().catch((error) => {
      console.error("Não foi possível carregar os dados da conta.", error);
      if (active) {
        setLoadError(
          `Não foi possível carregar ou sincronizar seus dados. ${
            error instanceof Error ? error.message : ""
          }`,
        );
        setDataLoading(false);
      }
    });

    return () => {
      active = false;
    };
  }, [user.id, loadAttempt]);

  useEffect(() => {
    if (!selectedPointId || !shouldScrollToPointRef.current) return undefined;
    shouldScrollToPointRef.current = false;

    const frame = requestAnimationFrame(() => {
      pointSectionRef.current?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start",
      });
    });

    return () => cancelAnimationFrame(frame);
  }, [selectedPointId]);

  useEffect(() => {
    if (!expenseFormExpanded) return undefined;

    function handleOutsidePointerDown(event) {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest("[data-expense-form], [data-expense-toggle]")) return;
      closeExpenseForm();
    }

    document.addEventListener("pointerdown", handleOutsidePointerDown);
    return () => document.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, [expenseFormExpanded]);

  const selectedPoint = data.points.find((point) => point.id === selectedPointId) ?? null;
  const selectedOrders = useMemo(
    () =>
      selectedPoint
        ? data.orders
            .filter((order) => order.pointId === selectedPoint.id)
            .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
        : [],
    [data.orders, selectedPoint],
  );
  const grandTotals = useMemo(() => getTotals(data.orders), [data.orders]);
  const expenseTotalCents = useMemo(
    () => data.expenses.reduce((total, expense) => total + Math.round(expense.amount * 100), 0),
    [data.expenses],
  );
  const salesTotalCents = useMemo(
    () => data.sales.reduce((total, sale) => total + Math.round(sale.amount * 100), 0),
    [data.sales],
  );
  const balanceAfterExpenses =
    (Math.round(grandTotals.received * 100) + salesTotalCents - expenseTotalCents) / 100;
  const activePointTotals = useMemo(() => getTotals(selectedOrders), [selectedOrders]);
  const productDraftPrice = parseCurrency(productDraft.unitPrice);
  const canSaveProduct =
    Boolean(productDraft.name.trim()) &&
    Number.isFinite(productDraftPrice) &&
    productDraftPrice > 0;
  const orderEstimateCents = orderDraft.items.reduce((total, item) => {
    const quantity = Number(item.quantity);
    const unitPrice = parseCurrency(item.unitPrice);
    return Number.isInteger(quantity) && quantity > 0 && Number.isFinite(unitPrice)
      ? total + Math.round(quantity * unitPrice * 100)
      : total;
  }, 0);

  useEffect(() => {
    if (pendingDelete) cancelDeleteRef.current?.focus();
  }, [pendingDelete]);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!pendingDelete) return undefined;
    function handleKeyDown(event) {
      if (event.key === "Escape") setPendingDelete(null);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pendingDelete]);

  useEffect(() => {
    if (!productsPanelClosing) return undefined;
    const closeDelay = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 1
      : 280;
    const timer = window.setTimeout(() => {
      setProductsPanelOpen(false);
      setProductsPanelClosing(false);
    }, closeDelay);
    return () => window.clearTimeout(timer);
  }, [productsPanelClosing]);

  function closeProductsPanel() {
    setProductsPanelClosing(true);
  }

  function openExpenseForm() {
    setExpenseFormClosing(false);
    setExpenseFormExpanded(true);
  }

  function closeExpenseForm() {
    if (window.matchMedia("(max-width: 767px)").matches) {
      setExpenseFormClosing(true);
    } else {
      setExpenseFormExpanded(false);
    }
  }

  function openSalesForm() {
    setSalesFormClosing(false);
    setSalesFormOpen(true);
  }

  function closeSalesForm() {
    setSalesFormClosing(true);
  }

  function openProductsPanel() {
    setProductsPanelClosing(false);
    setProductsPanelOpen(true);
  }

  function notify(text, type = "success") {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice({ text, type });
    noticeTimer.current = setTimeout(() => setNotice(null), 4200);
  }

  async function persist(nextData, successText) {
    if (savingRef.current) {
      notify("Aguarde a sincronização atual terminar antes de salvar novamente.", "error");
      return false;
    }

    savingRef.current = true;
    try {
      const { error } = await supabase.from("user_data").upsert({
        user_id: user.id,
        data: nextData,
      });
      if (error) throw error;
      setData(nextData);
      if (successText) notify(successText);
      return true;
    } catch (error) {
      console.error("Não foi possível sincronizar os dados.", error);
      notify(
        `Não foi possível sincronizar os dados. ${
          error instanceof Error ? error.message : ""
        }`,
        "error",
      );
      return false;
    } finally {
      savingRef.current = false;
    }
  }

  async function signOut() {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch (error) {
      console.error("Não foi possível sair da conta.", error);
      const message = `Não foi possível sair da conta. ${
        error instanceof Error ? error.message : ""
      }`;
      if (loadError) setLoadError(message);
      else notify(message, "error");
    }
  }

  function editProfileName() {
    setProfileNameDraft(profileName);
    setProfileNameEditing(true);
  }

  function cancelProfileNameEdit() {
    setProfileNameDraft(profileName);
    setProfileNameEditing(false);
  }

  async function saveProfileName(event) {
    event.preventDefault();
    const name = profileNameDraft.trim();
    if (!name) {
      notify("Informe um nome para o perfil.", "error");
      return;
    }

    setProfileNameSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({
        data: { full_name: name },
      });
      if (error) throw error;
      setProfileName(name);
      setProfileNameDraft(name);
      setProfileNameEditing(false);
      notify("Nome do perfil atualizado.");
    } catch (error) {
      console.error("Não foi possível atualizar o nome do perfil.", error);
      notify(
        `Não foi possível atualizar o nome do perfil. ${
          error instanceof Error ? error.message : ""
        }`,
        "error",
      );
    } finally {
      setProfileNameSaving(false);
    }
  }

  function updateProductDraft(field, value) {
    setProductDraft((current) => ({
      ...current,
      [field]: field === "unitPrice" ? maskCurrency(value) : value,
    }));
  }

  async function saveProducts(event) {
    event.preventDefault();
    const product = {
      id: createId(),
      name: productDraft.name.trim(),
      unitPrice: parseCurrency(productDraft.unitPrice),
    };
    if (
      !product.name ||
      product.name.length > 80 ||
      !Number.isFinite(product.unitPrice) ||
      product.unitPrice <= 0
    ) {
      notify("Informe o nome e um valor maior que zero para o produto.", "error");
      return;
    }
    if (
      data.products.some(
        (item) =>
          item.name.toLocaleLowerCase("pt-BR") === product.name.toLocaleLowerCase("pt-BR"),
      )
    ) {
      notify("Já existe um produto com esse nome.", "error");
      return;
    }
    if (
      await persist(
        {
          ...data,
          products: [
            ...data.products,
            { ...product, unitPrice: Math.round(product.unitPrice * 100) / 100 },
          ],
        },
        "Produto criado.",
      )
    ) {
      setProductDraft({ name: "", unitPrice: "" });
      setProductsPanelClosing(false);
      setProductsPanelOpen(true);
    }
  }

  async function saveCatalogProduct(event, product) {
    event.preventDefault();
    const name = productEditDraft.name.trim();
    const unitPrice = parseCurrency(productEditDraft.unitPrice);
    if (!name || name.length > 80 || !Number.isFinite(unitPrice) || unitPrice <= 0) {
      notify("Informe o nome e um valor maior que zero para o produto.", "error");
      return;
    }
    if (
      data.products.some(
        (item) =>
          item.id !== product.id &&
          item.name.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"),
      )
    ) {
      notify("Já existe um produto com esse nome.", "error");
      return;
    }
    const nextProducts = data.products.map((item) =>
      item.id === product.id
        ? { ...item, name, unitPrice: Math.round(unitPrice * 100) / 100 }
        : item,
    );
    if (await persist({ ...data, products: nextProducts }, "Produto atualizado.")) {
      setEditingProductId(null);
      setProductEditDraft({ name: "", unitPrice: "" });
    }
  }

  async function addPoint(event) {
    event.preventDefault();
    const name = pointName.trim();
    if (!name) {
      notify("Informe o nome do ponto.", "error");
      return;
    }
    const point = { id: createId(), name };
    if (await persist({ ...data, points: [...data.points, point] }, `Ponto ${name} adicionado.`)) {
      setPointName("");
      shouldScrollToPointRef.current = true;
      setSelectedPointId(point.id);
      setOrderFormExpanded(false);
      setOrderDraft({
        date: localDate(),
        items: [{ id: createId(), productId: "", quantity: "1", unitPrice: "" }],
      });
    }
  }

  function updateOrderDraftItem(id, changes) {
    setOrderDraft((current) => ({
      ...current,
      items: current.items.map((item) =>
        item.id === id ? { ...item, ...changes } : item,
      ),
    }));
  }

  async function addOrder(event) {
    event.preventDefault();
    const items = orderDraft.items.map((draft) => {
      const product = data.products.find((item) => item.id === draft.productId);
      return {
        id: createId(),
        productId: product?.id ?? null,
        name: product?.name ?? "",
        quantity: Number(draft.quantity),
        unitPrice: parseCurrency(draft.unitPrice),
      };
    });
    if (
      !selectedPoint ||
      !orderDraft.date ||
      items.some(
        (item) =>
          !item.name ||
          !Number.isInteger(item.quantity) ||
          item.quantity <= 0 ||
          !Number.isFinite(item.unitPrice) ||
          item.unitPrice <= 0,
      )
    ) {
      notify("Escolha um produto e informe quantidade e valor válidos para cada item.", "error");
      return;
    }

    const order = {
      id: createId(),
      pointId: selectedPoint.id,
      date: orderDraft.date,
      items: items.map((item) => ({
        ...item,
        unitPrice: Math.round(item.unitPrice * 100) / 100,
      })),
      received: 0,
    };
    if (
      await persist(
        { ...data, orders: [...data.orders, order] },
        "Pedido registrado.",
      )
    ) {
      setOrderDraft({
        date: localDate(),
        items: [{ id: createId(), productId: "", quantity: "1", unitPrice: "" }],
      });
      setEditingOrderId(null);
      setEditPriceDrafts({});
      setOrderFormExpanded(false);
    }
  }

  async function registerPayment(event, order) {
    event.preventDefault();
    const amount = parseCurrency(paymentDrafts[order.id]);
    const totalCents = getOrderTotalCents(order);
    const receivedCents = Math.round(order.received * 100);
    const amountCents = Math.round(amount * 100);
    const remainingCents = totalCents - receivedCents;
    if (!Number.isFinite(amount) || amountCents <= 0 || amountCents > remainingCents) {
      notify(`Informe um valor maior que zero e até ${money(remainingCents / 100)}.`, "error");
      return;
    }

    const nextOrders = data.orders.map((item) =>
      item.id === order.id
        ? { ...item, received: (receivedCents + amountCents) / 100 }
        : item,
    );
    if (await persist({ ...data, orders: nextOrders }, `Recebimento de ${money(amount)} registrado.`)) {
      setPaymentDrafts((current) => ({ ...current, [order.id]: "" }));
    }
  }

  async function addExpense(event) {
    event.preventDefault();
    const name = expenseDraft.name.trim();
    const amount = parseCurrency(expenseDraft.amount);
    if (
      !name ||
      name.length > 80 ||
      !expenseDraft.date ||
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      notify("Informe o nome, a data e um valor maior que zero para o gasto.", "error");
      return;
    }

    const expense = {
      id: createId(),
      name,
      amount: Math.round(amount * 100) / 100,
      date: expenseDraft.date,
    };
    if (
      await persist(
        { ...data, expenses: [...data.expenses, expense] },
        `Gasto de ${money(expense.amount)} registrado.`,
      )
    ) {
      setExpenseDraft({ name: "", amount: "", date: localDate() });
    }
  }

  async function addStandaloneSale(event) {
    event.preventDefault();
    const name = saleDraft.name.trim();
    const amount = parseCurrency(saleDraft.amount);
    if (
      !name ||
      name.length > 80 ||
      !saleDraft.date ||
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      notify("Informe o produto, a data e um valor maior que zero para a venda.", "error");
      return;
    }

    const sale = {
      id: createId(),
      name,
      amount: Math.round(amount * 100) / 100,
      date: saleDraft.date,
    };
    if (
      await persist(
        { ...data, sales: [...data.sales, sale] },
        `Venda de ${money(sale.amount)} registrada.`,
      )
    ) {
      setSaleDraft({ name: "", amount: "", date: localDate() });
    }
  }

  async function addCatalogSale(event) {
    event.preventDefault();
    const product = data.products.find((item) => item.id === catalogSaleDraft.productId);
    const quantity = Number(catalogSaleDraft.quantity);
    if (!product || !Number.isInteger(quantity) || quantity <= 0 || !catalogSaleDraft.date) {
      notify("Selecione um produto, informe uma quantidade válida e escolha a data.", "error");
      return;
    }

    const totalCents = Math.round(product.unitPrice * 100) * quantity;
    const sale = {
      id: createId(),
      productId: product.id,
      name: product.name,
      quantity,
      amount: totalCents / 100,
      date: catalogSaleDraft.date,
    };
    if (
      await persist(
        { ...data, sales: [...data.sales, sale] },
        `Venda de ${money(sale.amount)} registrada.`,
      )
    ) {
      setCatalogSaleDraft({ productId: "", quantity: "1", date: localDate() });
    }
  }

  async function saveOrderPrice(event, order) {
    event.preventDefault();
    const items = order.items.map((item) => {
      const price = parseCurrency(editPriceDrafts[item.id] ?? formatPriceValue(item.unitPrice));
      return { ...item, unitPrice: price };
    });
    if (items.some((item) => !Number.isFinite(item.unitPrice) || item.unitPrice <= 0)) {
      notify("Informe um valor maior que zero para cada produto do pedido.", "error");
      return;
    }
    const totalCents = items.reduce(
      (total, item) => total + item.quantity * Math.round(item.unitPrice * 100),
      0,
    );
    const receivedCents = Math.round(order.received * 100);
    if (totalCents < receivedCents) {
      notify(`O total não pode ser menor que o valor já recebido (${money(order.received)}).`, "error");
      return;
    }

    const nextOrders = data.orders.map((item) =>
      item.id === order.id
        ? {
            ...item,
            items: items.map((product) => ({
              ...product,
              unitPrice: Math.round(product.unitPrice * 100) / 100,
            })),
          }
        : item,
    );
    if (await persist({ ...data, orders: nextOrders }, "Valor deste pedido atualizado.")) {
      setEditingOrderId(null);
      setEditPriceDrafts({});
    }
  }

  function openDeletePoint(point) {
    const relatedOrders = data.orders.filter((order) => order.pointId === point.id).length;
    setPendingDelete({ type: "point", id: point.id, name: point.name, relatedOrders });
  }

  function openDeleteExpense(expense) {
    setPendingDelete({ type: "expense", id: expense.id, name: expense.name });
  }

  function openDeleteSale(sale) {
    setPendingDelete({ type: "sale", id: sale.id, name: sale.name });
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    if (pendingDelete.type === "point") {
      const nextData = {
        ...data,
        points: data.points.filter((point) => point.id !== pendingDelete.id),
        orders: data.orders.filter((order) => order.pointId !== pendingDelete.id),
      };
      if (await persist(nextData, `Ponto ${pendingDelete.name} e seus pedidos foram excluídos.`)) {
        if (selectedPointId === pendingDelete.id) setSelectedPointId(null);
        setPendingDelete(null);
        setEditingOrderId(null);
      }
      return;
    }

    if (pendingDelete.type === "expense") {
      const nextData = {
        ...data,
        expenses: data.expenses.filter((expense) => expense.id !== pendingDelete.id),
      };
      if (await persist(nextData, "Gasto excluído.")) setPendingDelete(null);
      return;
    }

    if (pendingDelete.type === "sale") {
      const nextData = {
        ...data,
        sales: data.sales.filter((sale) => sale.id !== pendingDelete.id),
      };
      if (await persist(nextData, "Venda excluída.")) setPendingDelete(null);
      return;
    }

    const nextData = {
      ...data,
      orders: data.orders.filter((order) => order.id !== pendingDelete.id),
    };
    if (await persist(nextData, "Pedido excluído.")) {
      setPendingDelete(null);
      if (editingOrderId === pendingDelete.id) setEditingOrderId(null);
    }
  }

  function openPoint(point) {
    setSelectedPointId(point.id);
    setEditingOrderId(null);
    setOrderFormExpanded(false);
    setOrderDraft({
      date: localDate(),
      items: [{ id: createId(), productId: "", quantity: "1", unitPrice: "" }],
    });
  }

  function goToPoints() {
    setSelectedPointId(null);
    setEditingOrderId(null);
  }

  if (dataLoading) {
    return null;
  }

  if (loadError) {
    return (
      <>
        <div className="theme-toggle-floating">{themeToggle}</div>
        <main className="auth-loading sync-error">
          <CircleAlert size={27} aria-hidden="true" />
          <h1>Não foi possível abrir seus dados</h1>
          <p>{loadError}</p>
          <div className="sync-error-actions">
            <button type="button" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
              Tentar novamente
            </button>
            <button type="button" onClick={signOut}>
              Sair da conta
            </button>
          </div>
        </main>
      </>
    );
  }

  return (
    <div className="app-canvas min-h-screen bg-slate-50 text-slate-800">
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-9 lg:px-8">
        <div className="dashboard-theme-toggle items-center gap-2">
          <button
            type="button"
            onClick={openProductsPanel}
            aria-label="Produtos"
            title="Produtos e valores"
            className="theme-toggle dashboard-products-control"
          >
            <PanelRight size={17} aria-hidden="true" />
            <span className="dashboard-control-label">Produtos</span>
          </button>
          <div className="dashboard-theme-control">
            <span className="dashboard-control-label">Tema</span>
            {themeToggle}
          </div>
        </div>
        <header className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
            <span className="hidden sm:block" aria-hidden="true" />
            <div className="flex min-w-0 flex-col items-center text-center">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700">
                <Store size={23} strokeWidth={1.8} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">
                  Controle de pontos
                </p>
                <p className="mt-2 hidden text-sm leading-6 text-slate-500 sm:block">
                  Acompanhe pedidos, recebimentos e valores em aberto por ponto.
                </p>
              </div>
            </div>
            <div className="hidden flex-col items-end justify-end gap-2 sm:flex md:-translate-y-3 lg:translate-y-0">
              {profileNameEditing ? (
                <form className="flex items-center gap-1" onSubmit={saveProfileName}>
                  <label className="sr-only" htmlFor="profile-name">
                    Nome do perfil
                  </label>
                  <input
                    id="profile-name"
                    className="h-8 w-20 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10 sm:w-36"
                    autoComplete="name"
                    maxLength={80}
                    value={profileNameDraft}
                    onChange={(event) => setProfileNameDraft(event.target.value)}
                    disabled={profileNameSaving}
                    required
                  />
                  <button
                    type="submit"
                    aria-label="Salvar nome"
                    title="Salvar nome"
                    className="grid size-8 place-items-center rounded-lg bg-emerald-50 text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={profileNameSaving}
                  >
                    <Check size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Cancelar alteração do nome"
                    title="Cancelar"
                    onClick={cancelProfileNameEdit}
                    className="grid size-8 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100"
                    disabled={profileNameSaving}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                </form>
              ) : (
                <div className="flex max-w-36 items-center sm:max-w-48">
                  <button
                    type="button"
                    aria-label={`Editar nome do perfil: ${profileName}`}
                    title="Clique para editar o nome do perfil"
                    onClick={editProfileName}
                    className="group flex min-h-8 max-w-full items-center gap-1 rounded-lg px-1 text-left text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500/20"
                  >
                    <span className="max-w-24 truncate sm:max-w-40">{profileName}</span>
                    <Pencil
                      size={14}
                      aria-hidden="true"
                      className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                    />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={signOut}
                aria-label="Sair da conta"
                title="Sair da conta"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center gap-0 rounded-xl border border-slate-200 bg-white px-0 text-sm font-medium text-slate-600 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-slate-500/10 sm:w-auto sm:gap-2 sm:px-3"
              >
                <LogOut size={16} aria-hidden="true" />
                <span className="hidden sm:inline">Sair</span>
              </button>
            </div>
          </div>

        </header>

        <section className="mb-6 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4 2xl:grid-cols-5" aria-label="Resumo geral">
          <SummaryCard
            title="Total em pedidos"
            value={money(grandTotals.orders)}
            hint="Valor dos produtos enviados"
            icon={Package}
          />
          <SummaryCard
            title="Saldo após gastos"
            value={money(balanceAfterExpenses)}
            hint="Pontos e vendas avulsas menos gastos"
            icon={BadgeCheck}
            tone={balanceAfterExpenses >= 0 ? "green" : "amber"}
          />
          <SummaryCard
            title="Vendas avulsas"
            value={money(salesTotalCents / 100)}
            hint="Vendas fora dos pontos"
            icon={Package}
            tone="green"
            mobileAction={{
              label: "Adicionar venda avulsa",
              expanded: salesFormOpen,
              controls: "catalog-sale-modal-form",
              replaceIconAtMedium: true,
              onClick: openSalesForm,
            }}
          />
          <SummaryCard
            title="Gastos registrados"
            value={money(expenseTotalCents / 100)}
            hint="Despesas cadastradas"
            icon={ReceiptText}
            tone="amber"
            mobileAction={{
              label: "Abrir controle financeiro",
              hideAtMedium: true,
              onClick: openExpenseForm,
            }}
          />
          <SummaryCard
            title="Total em aberto"
            value={money(grandTotals.orders - grandTotals.received)}
            hint="Valor que falta receber"
            icon={Clock3}
            tone={grandTotals.orders > grandTotals.received ? "amber" : "slate"}
          />
        </section>

        <div className="expenses-inline hidden">
          <ExpensePanel
            expenses={data.expenses}
            expanded={expenseFormExpanded}
            setExpanded={setExpenseFormExpanded}
            draft={expenseDraft}
            setDraft={setExpenseDraft}
            onSubmit={addExpense}
            onDelete={openDeleteExpense}
          />
        </div>

        <section className="mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-5 py-5 sm:px-6">
            <div className="mb-4">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700">
                Cadastro
              </p>
              <h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-900">
                Adicionar ponto
              </h2>
            </div>
            <form className="flex gap-2" onSubmit={addPoint}>
              <label className="sr-only" htmlFor="point-name">
                Nome do novo ponto
              </label>
              <input
                id="point-name"
                className={`${fieldClass} min-w-0 flex-1`}
                value={pointName}
                onChange={(event) => setPointName(event.target.value)}
                maxLength={80}
                placeholder="Nome do ponto (ex.: Loja Centro)"
                required
              />
              <button
                type="submit"
                aria-label="Adicionar ponto"
                title="Adicionar ponto"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-600/20"
              >
                <Plus size={21} strokeWidth={3} aria-hidden="true" />
              </button>
            </form>
            <p className="mt-2 text-xs text-slate-500">
              Cada ponto pode ter vários pedidos. Abra um ponto para registrar pedidos ou consultar o histórico.
            </p>
          </div>

          {!selectedPoint && (
            <div>
              <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">
                    Seus clientes
                  </p>
                  <h2 className="mt-1 text-base font-semibold text-slate-900">
                    Pontos cadastrados
                  </h2>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
                  {data.points.length} {data.points.length === 1 ? "ponto" : "pontos"}
                </span>
              </div>
              <div className="px-5 pb-5 sm:px-6">
                {data.points.length ? (
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                    {data.points.map((point) => {
                      const pointOrders = data.orders.filter((order) => order.pointId === point.id);
                      const totals = getTotals(pointOrders);
                      return (
                        <article
                          key={point.id}
                          className="group flex items-center gap-3 bg-white px-3 py-3 transition hover:bg-slate-50/80 sm:px-4"
                        >
                          <button
                            type="button"
                            onClick={() => openPoint(point)}
                            className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-left sm:grid-cols-[minmax(0,1.3fr)_0.8fr_0.8fr_1fr_auto]"
                          >
                            <span className="flex min-w-0 items-center gap-3 sm:row-span-2">
                              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500 transition group-hover:bg-emerald-50 group-hover:text-emerald-700">
                                <Store size={17} aria-hidden="true" />
                              </span>
                              <span className="truncate text-sm font-semibold text-slate-900">
                                {point.name}
                              </span>
                            </span>
                            <span className="text-xs text-slate-500 sm:text-sm">
                              {pointOrders.length} {pointOrders.length === 1 ? "pedido" : "pedidos"}
                            </span>
                            <span className="hidden text-sm text-slate-500 sm:block">
                              {totals.quantity} {totals.quantity === 1 ? "unidade" : "unidades"}
                            </span>
                            <span className="col-start-2 row-start-1 text-right text-sm font-semibold text-emerald-700 sm:col-auto sm:row-auto sm:text-left">
                              {money(totals.received)}
                              <span className="ml-1 hidden text-xs font-normal text-slate-400 sm:inline">
                                recebido
                              </span>
                            </span>
                            <span className="hidden text-slate-400 sm:block">
                              <ChevronRight size={17} aria-hidden="true" />
                            </span>
                          </button>
                          <span className="grid size-10 shrink-0 place-items-center rounded-xl text-slate-400 transition hover:bg-rose-50 hover:text-rose-600">
                            <button
                              type="button"
                              aria-label={`Excluir ${point.name}`}
                              title="Excluir ponto"
                              onClick={() => openDeletePoint(point)}
                              className="grid size-full place-items-center rounded-xl focus:outline-none focus:ring-4 focus:ring-rose-500/15"
                            >
                              <Trash2 size={17} aria-hidden="true" />
                            </button>
                          </span>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-8 text-center">
                    <span className="mx-auto grid size-11 place-items-center rounded-xl bg-white text-slate-400 shadow-sm ring-1 ring-slate-200">
                      <Store size={19} aria-hidden="true" />
                    </span>
                    <p className="mt-3 text-sm font-medium text-slate-700">Nenhum ponto cadastrado</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Adicione seu primeiro ponto para começar.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="sales-inline mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-5 py-5 sm:px-6">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700">
              Vendas
            </p>
            <h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-900">
              Registrar venda avulsa
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Vendas de produtos feitas fora dos pontos cadastrados.
            </p>
            <form
              className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px_160px_auto] sm:items-end"
              onSubmit={addStandaloneSale}
            >
              <label className="grid min-w-0 gap-1.5 text-xs font-medium text-slate-600">
                Produto
                <input
                  className={fieldClass}
                  value={saleDraft.name}
                  onChange={(event) =>
                    setSaleDraft((current) => ({ ...current, name: event.target.value }))
                  }
                  maxLength={80}
                  placeholder="Ex.: Picolé"
                  required
                />
              </label>
              <label className="grid gap-1.5 text-xs font-medium text-slate-600">
                Valor recebido
                <CurrencyInput
                  label="Valor recebido pela venda"
                  value={saleDraft.amount}
                  onChange={(amount) => setSaleDraft((current) => ({ ...current, amount }))}
                  required
                />
              </label>
              <label className="grid gap-1.5 text-xs font-medium text-slate-600">
                Data
                <input
                  className={fieldClass}
                  type="date"
                  value={saleDraft.date}
                  onChange={(event) =>
                    setSaleDraft((current) => ({ ...current, date: event.target.value }))
                  }
                  required
                />
              </label>
              <button
                type="submit"
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-600/20"
              >
                <Plus size={17} aria-hidden="true" />
                Registrar
              </button>
            </form>
          </div>
          <div className="px-5 py-4 sm:px-6">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900">Vendas registradas</h3>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
                {data.sales.length} {data.sales.length === 1 ? "venda" : "vendas"}
              </span>
            </div>
            {data.sales.length ? (
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                {[...data.sales]
                  .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
                  .map((sale) => (
                    <li
                      key={sale.id}
                      className="flex items-center justify-between gap-3 px-3 py-3 sm:px-4"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-800">{sale.name}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{formatDate(sale.date)}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <strong className="text-sm font-semibold text-emerald-700">
                          {money(sale.amount)}
                        </strong>
                        <button
                          type="button"
                          aria-label={`Excluir venda de ${sale.name}`}
                          title="Excluir venda"
                          onClick={() => openDeleteSale(sale)}
                          className="grid size-9 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus:outline-none focus:ring-4 focus:ring-rose-500/15"
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center text-sm text-slate-500">
                Nenhuma venda avulsa registrada.
              </p>
            )}
          </div>
        </section>

        {selectedPoint && (
          <section
            ref={pointSectionRef}
            className="scroll-mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
          >
            <div className="flex flex-col gap-4 border-b border-slate-100 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={goToPoints}
                  aria-label="Voltar para todos os pontos"
                  className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl border border-slate-200 text-slate-500 transition hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus:ring-4 focus:ring-emerald-500/10"
                >
                  <ArrowLeft size={17} aria-hidden="true" />
                </button>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700">
                    Ponto selecionado
                  </p>
                  <h2 className="mt-1 truncate text-lg font-semibold text-slate-950">
                    {selectedPoint.name}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={goToPoints}
                className="inline-flex items-center gap-2 self-start rounded-xl px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 sm:self-auto"
              >
                Todos os pontos
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-4 sm:grid-cols-4 sm:px-6">
              <Stat
                label={activePointTotals.quantity === 1 ? "Unidade" : "Unidades"}
                value={activePointTotals.quantity}
              />
              <Stat label="Total em pedidos" value={money(activePointTotals.orders)} />
              <Stat label="Já recebido" value={money(activePointTotals.received)} tone="green" />
              <Stat
                label="Em aberto"
                value={money(activePointTotals.orders - activePointTotals.received)}
                tone={activePointTotals.orders > activePointTotals.received ? "amber" : "slate"}
              />
            </div>

            <div className="p-5 sm:p-6">
              <button
                type="button"
                aria-expanded={orderFormExpanded}
                aria-controls="add-order-form"
                onClick={() => setOrderFormExpanded((expanded) => !expanded)}
                className="mb-4 flex w-full items-center gap-2 rounded-xl text-left"
              >
                <span className="grid size-8 place-items-center rounded-lg bg-emerald-50 text-emerald-700">
                  <Plus size={16} aria-hidden="true" />
                </span>
                <span className="text-sm font-semibold text-slate-900">Adicionar pedido</span>
                <ChevronDown
                  size={17}
                  className={`ml-auto text-slate-400 transition-transform ${
                    orderFormExpanded ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
              <div
                id="add-order-form"
                className={orderFormExpanded ? "block" : "hidden"}
              >
                <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" onSubmit={addOrder}>
                  <label className="grid gap-1.5 text-xs font-medium text-slate-600">
                    Data do pedido
                    <span className="relative">
                      <CalendarDays
                        size={16}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        type="date"
                        className={`${fieldClass} pl-9`}
                        value={orderDraft.date}
                        onChange={(event) =>
                          setOrderDraft((current) => ({ ...current, date: event.target.value }))
                        }
                        required
                      />
                    </span>
                  </label>
                  <div className="grid gap-2 sm:col-span-2 lg:col-span-4">
                    <p className="text-xs font-medium text-slate-600">Produtos do pedido</p>
                    {orderDraft.items.map((item, index) => (
                      <div
                        key={item.id}
                        className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-[minmax(0,1fr)_100px_minmax(130px,0.7fr)_40px]"
                      >
                        <label className="grid gap-1.5 text-xs font-medium text-slate-600">
                          Produto
                          <select
                            className={fieldClass}
                            aria-label={`Produto ${index + 1} do pedido`}
                            value={item.productId}
                            onChange={(event) => {
                              const product = data.products.find(
                                (candidate) => candidate.id === event.target.value,
                              );
                              updateOrderDraftItem(item.id, {
                                productId: product?.id ?? "",
                                unitPrice: product ? formatPriceValue(product.unitPrice) : "",
                              });
                            }}
                            required
                          >
                            <option value="">Selecione um produto</option>
                            {data.products.map((product) => (
                              <option key={product.id} value={product.id}>
                                {product.name} - {money(product.unitPrice)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="grid gap-1.5 text-xs font-medium text-slate-600">
                          Quantidade
                          <input
                            type="number"
                            min="1"
                            step="1"
                            className={fieldClass}
                            value={item.quantity}
                            onChange={(event) =>
                              updateOrderDraftItem(item.id, { quantity: event.target.value })
                            }
                            required
                          />
                        </label>
                        <label className="grid gap-1.5 text-xs font-medium text-slate-600">
                          Valor neste pedido
                          <CurrencyInput
                            label={`Valor do produto ${index + 1} neste pedido`}
                            value={item.unitPrice}
                            onChange={(value) => updateOrderDraftItem(item.id, { unitPrice: value })}
                            required
                          />
                        </label>
                        <button
                          type="button"
                          aria-label={`Remover produto ${index + 1} do pedido`}
                          title="Remover produto"
                          onClick={() =>
                            setOrderDraft((current) => ({
                              ...current,
                              items: current.items.filter((draft) => draft.id !== item.id),
                            }))
                          }
                          disabled={orderDraft.items.length === 1}
                          className="grid size-10 place-self-end place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-30 sm:place-self-center"
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setOrderDraft((current) => ({
                            ...current,
                            items: [
                              ...current.items,
                              { id: createId(), productId: "", quantity: "1", unitPrice: "" },
                            ],
                          }))
                        }
                        disabled={!data.products.length}
                        className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Plus size={14} aria-hidden="true" />
                        Adicionar produto
                      </button>
                      {!data.products.length && (
                        <button
                          type="button"
                          onClick={openProductsPanel}
                          className="text-left text-xs font-medium text-amber-700 hover:underline"
                        >
                          Cadastre um produto na aba Produtos e valores para continuar.
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex min-h-11 items-center justify-between rounded-xl bg-emerald-50 px-3.5 sm:col-span-2 lg:col-span-3">
                    <span className="text-xs font-medium text-emerald-800">Total do pedido</span>
                    <strong className="text-base font-semibold tracking-tight text-emerald-800">
                      {money(orderEstimateCents / 100)}
                    </strong>
                  </div>
                  <button
                    type="submit"
                    disabled={!data.products.length}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-600/20 disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-2 lg:col-span-1"
                  >
                    <Save size={16} aria-hidden="true" />
                    Salvar
                  </button>
                </form>
              </div>

              <div className="mb-3 mt-8 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ReceiptText size={17} className="text-slate-400" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-slate-900">Pedidos deste ponto</h3>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                  {selectedOrders.length} {selectedOrders.length === 1 ? "pedido" : "pedidos"}
                </span>
              </div>

              {selectedOrders.length ? (
                <div className="space-y-3">
                  {selectedOrders.map((order) => {
                    const total = getOrderTotalCents(order) / 100;
                    const quantity = order.items.reduce((sum, item) => sum + item.quantity, 0);
                    const pending = Math.max(0, Math.round((total - order.received) * 100) / 100);
                    const isEditing = editingOrderId === order.id;
                    return (
                      <article
                        key={order.id}
                        className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-slate-300"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                            <CalendarDays size={15} className="text-slate-400" aria-hidden="true" />
                            {formatDate(order.date)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingOrderId(isEditing ? null : order.id);
                                setEditPriceDrafts(
                                  Object.fromEntries(
                                    order.items.map((item) => [
                                      item.id,
                                      formatPriceValue(item.unitPrice),
                                    ]),
                                  ),
                                );
                              }}
                              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Pencil size={14} aria-hidden="true" />
                              {isEditing ? "Fechar" : "Editar valores"}
                            </button>
                            <button
                              type="button"
                              aria-label={`Excluir pedido de ${selectedPoint.name}`}
                              title="Excluir pedido"
                              onClick={() =>
                                setPendingDelete({ type: "order", id: order.id })
                              }
                              className="grid size-9 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus:outline-none focus:ring-4 focus:ring-rose-500/15"
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5">
                          <Stat label="Unidades" value={quantity} />
                          <Stat
                            label="Produtos"
                            value={order.items.map((item) => `${item.name} × ${item.quantity}`).join(", ")}
                          />
                          <Stat label="Pedido" value={money(total)} />
                          <Stat label="Recebido" value={money(order.received)} tone="green" />
                          <Stat label="Falta receber" value={money(pending)} tone={pending > 0 ? "amber" : "slate"} />
                        </div>

                        {isEditing && (
                          <form
                            className="mt-4 grid gap-3 border-t border-slate-100 pt-4"
                            onSubmit={(event) => saveOrderPrice(event, order)}
                          >
                            <div className="grid gap-2 sm:grid-cols-2">
                              {order.items.map((item) => (
                                <label
                                  key={item.id}
                                  className="grid gap-1.5 text-xs font-medium text-slate-600"
                                >
                                  {item.name} - novo valor neste pedido
                                  <CurrencyInput
                                    label={`Novo valor de ${item.name} neste pedido`}
                                    value={
                                      editPriceDrafts[item.id] ?? formatPriceValue(item.unitPrice)
                                    }
                                    onChange={(value) =>
                                      setEditPriceDrafts((current) => ({
                                        ...current,
                                        [item.id]: value,
                                      }))
                                    }
                                    required
                                  />
                                </label>
                              ))}
                            </div>
                            <div className="flex gap-2">
                              <button
                                type="submit"
                                className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 text-sm font-semibold text-white transition hover:bg-emerald-800"
                              >
                                <Check size={15} aria-hidden="true" />
                                Salvar
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingOrderId(null);
                                  setEditPriceDrafts({});
                                }}
                                className="h-11 rounded-xl border border-slate-200 px-3.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
                              >
                                Cancelar
                              </button>
                            </div>
                          </form>
                        )}

                        {pending > 0 ? (
                          <form
                            className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-end"
                            onSubmit={(event) => registerPayment(event, order)}
                          >
                            <label className="grid max-w-xs flex-1 gap-1.5 text-xs font-medium text-slate-600">
                              Adicionar recebimento
                              <CurrencyInput
                                label={`Adicionar recebimento do pedido de ${formatDate(order.date)}`}
                                value={paymentDrafts[order.id] ?? ""}
                                onChange={(value) =>
                                  setPaymentDrafts((current) => ({
                                    ...current,
                                    [order.id]: value,
                                  }))
                                }
                              />
                            </label>
                            <button
                              type="submit"
                              className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100"
                            >
                              <Check size={15} aria-hidden="true" />
                              Registrar
                            </button>
                          </form>
                        ) : (
                          <p className="mt-4 flex items-center gap-1.5 border-t border-slate-100 pt-3 text-xs font-medium text-emerald-700">
                            <BadgeCheck size={15} aria-hidden="true" />
                            Pedido pago
                          </p>
                        )}
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-8 text-center">
                  <span className="mx-auto grid size-11 place-items-center rounded-xl bg-white text-slate-400 shadow-sm ring-1 ring-slate-200">
                    <ReceiptText size={19} aria-hidden="true" />
                  </span>
                  <p className="mt-3 text-sm font-medium text-slate-700">Nenhum pedido neste ponto</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Selecione os produtos e informe as quantidades acima para registrar um pedido.
                  </p>
                </div>
              )}
            </div>
          </section>
        )}

        <footer className="py-6 text-center text-xs text-slate-400">
          Seus dados são sincronizados na sua conta.
        </footer>
      </main>

      <aside className="expenses-sidebar" aria-label="Controle financeiro">
        <ExpensePanel
          expenses={data.expenses}
          expanded={expenseFormExpanded}
          setExpanded={setExpenseFormExpanded}
          draft={expenseDraft}
          setDraft={setExpenseDraft}
          onSubmit={addExpense}
          onDelete={openDeleteExpense}
          sidebar
        />
      </aside>
      <aside className="sales-sidebar" aria-label="Registrar vendas avulsas">
        <SalesSidebar
          sales={data.sales}
          products={data.products}
          draft={catalogSaleDraft}
          setDraft={setCatalogSaleDraft}
          onSubmit={addCatalogSale}
          onDelete={openDeleteSale}
          onOpenProducts={openProductsPanel}
        />
      </aside>

      {expenseFormExpanded && pendingDelete?.type !== "expense" && (
        <div
          data-expense-form
          className={`mobile-modal-backdrop fixed inset-0 z-[60] bg-slate-950/35 backdrop-blur-[1px] md:hidden ${
            expenseFormClosing ? "mobile-modal-backdrop-exit" : ""
          }`}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeExpenseForm();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Controle financeiro"
            data-expense-form
            onAnimationEnd={(event) => {
              if (event.animationName === "mobile-modal-exit") {
                setExpenseFormExpanded(false);
                setExpenseFormClosing(false);
              }
            }}
            className={`mobile-modal-slide-up absolute bottom-3 left-3 right-3 top-[10vh] flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl ${
              expenseFormClosing ? "mobile-modal-slide-down" : ""
            }`}
          >
            <div className="flex shrink-0 items-start justify-between border-b border-slate-100 px-4 py-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-normal text-amber-700">
                  Controle financeiro
                </p>
                <h2 className="mt-1 text-lg font-semibold text-slate-900">Gastos registrados</h2>
              </div>
              <button
                type="button"
                aria-label="Fechar controle financeiro"
                onClick={closeExpenseForm}
                className="grid size-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-700 focus:outline-none focus:ring-4 focus:ring-slate-500/10"
              >
                <X size={19} aria-hidden="true" />
              </button>
            </div>
            <form
              className="grid shrink-0 gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-4"
              onSubmit={addExpense}
            >
              <label className="grid min-w-0 gap-1.5 text-xs font-medium text-slate-600">
                Nome do gasto
                <input
                  className={fieldClass}
                  value={expenseDraft.name}
                  onChange={(event) =>
                    setExpenseDraft((current) => ({ ...current, name: event.target.value }))
                  }
                  maxLength={80}
                  placeholder="Ex.: Etiquetas"
                  required
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1.5 text-xs font-medium text-slate-600">
                  Valor
                  <CurrencyInput
                    label="Valor do gasto"
                    value={expenseDraft.amount}
                    onChange={(amount) =>
                      setExpenseDraft((current) => ({ ...current, amount }))
                    }
                    required
                  />
                </label>
                <label className="grid gap-1.5 text-xs font-medium text-slate-600">
                  Data
                  <input
                    className={fieldClass}
                    type="date"
                    value={expenseDraft.date}
                    onChange={(event) =>
                      setExpenseDraft((current) => ({ ...current, date: event.target.value }))
                    }
                    required
                  />
                </label>
              </div>
              <button
                type="submit"
                className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-800 focus:outline-none focus:ring-4 focus:ring-emerald-600/20"
              >
                <Save size={16} aria-hidden="true" />
                Salvar
              </button>
            </form>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {data.expenses.length ? (
                <ul className="divide-y divide-slate-100">
                  {[...data.expenses]
                    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
                    .map((expense) => (
                      <li key={expense.id} className="flex items-center justify-between gap-3 px-4 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-800">{expense.name}</p>
                          <p className="mt-0.5 text-xs text-slate-500">{formatDate(expense.date)}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <strong className="text-sm font-semibold text-amber-700">
                            −{money(expense.amount)}
                          </strong>
                          <button
                            type="button"
                            aria-label={`Excluir gasto: ${expense.name}`}
                            title="Excluir gasto"
                            onClick={() => openDeleteExpense(expense)}
                            className="grid size-9 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus:outline-none focus:ring-4 focus:ring-rose-500/15"
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                </ul>
              ) : (
                <p className="px-4 py-5 text-sm text-slate-500">
                  Nenhum gasto registrado. Adicione uma despesa para descontá-la do saldo recebido.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {salesFormOpen && (
        <div
          className={`mobile-modal-backdrop fixed inset-0 z-[60] bg-slate-950/35 backdrop-blur-[1px] xl:hidden ${
            salesFormClosing ? "mobile-modal-backdrop-exit" : ""
          }`}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeSalesForm();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="sales-form-modal-title"
            onAnimationEnd={(event) => {
              if (event.animationName === "mobile-modal-exit") {
                setSalesFormOpen(false);
                setSalesFormClosing(false);
              }
            }}
            className={`mobile-modal-slide-up absolute bottom-3 left-3 right-3 top-[10vh] flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl ${
              salesFormClosing ? "mobile-modal-slide-down" : ""
            }`}
          >
            <div className="flex shrink-0 items-start justify-between border-b border-slate-100 px-4 py-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-normal text-emerald-700">
                  Vendas avulsas
                </p>
                <h2 id="sales-form-modal-title" className="mt-1 text-lg font-semibold text-slate-900">
                  Adicionar venda
                </h2>
              </div>
              <button
                type="button"
                aria-label="Fechar cadastro de venda"
                onClick={closeSalesForm}
                className="grid size-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-700 focus:outline-none focus:ring-4 focus:ring-slate-500/10"
              >
                <X size={19} aria-hidden="true" />
              </button>
            </div>
            {data.products.length ? (
              <CatalogSaleForm
                id="catalog-sale-modal-form"
                className="min-h-0 flex-1 overflow-y-auto grid content-start gap-3 bg-slate-50/70 px-4 py-4"
                products={data.products}
                draft={catalogSaleDraft}
                setDraft={setCatalogSaleDraft}
                onSubmit={addCatalogSale}
              />
            ) : (
              <div className="grid flex-1 content-center justify-items-center gap-3 px-5 py-8 text-center">
                <p className="text-sm text-slate-600">
                  Cadastre um produto antes de registrar uma venda avulsa.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    closeSalesForm();
                    openProductsPanel();
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  <PanelRight size={15} aria-hidden="true" />
                  Produtos e valores
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {productsPanelOpen && (
        <div
          className={`products-panel-backdrop fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[2px] ${
            productsPanelClosing ? "products-panel-backdrop-exit" : ""
          }`}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="products-panel-title"
            className={`products-panel ml-auto flex h-full w-[80vw] max-w-md flex-col overflow-hidden border-l border-slate-200 bg-white p-5 shadow-2xl sm:w-full sm:p-6 ${
              productsPanelClosing ? "products-panel-exit" : ""
            }`}
          >
            <header className="flex items-start justify-start gap-2 border-b border-slate-100 pb-4">
              <button
                type="button"
                onClick={closeProductsPanel}
                aria-label="Fechar produtos e valores"
                title="Fechar"
                className="hidden size-9 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 sm:grid"
              >
                <X size={18} aria-hidden="true" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-700">
                  Cadastro
                </p>
                <h2
                  id="products-panel-title"
                  className="mt-1 text-xl font-semibold tracking-tight text-slate-950"
                >
                  Produtos e valores
                </h2>
                <p className="mt-1 text-sm leading-5 text-slate-500">
                  Cadastre seus produtos e aumente seu catálogo.
                </p>
              </div>
            </header>

            <div className="order-first flex flex-col py-2 sm:hidden">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={closeProductsPanel}
                  aria-label="Fechar produtos e valores"
                  title="Fechar"
                  className="grid size-8 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100"
                >
                  <X size={17} aria-hidden="true" />
                </button>
              </div>
              <div className="flex w-full flex-col items-start gap-1">
                {profileNameEditing ? (
                  <form
                    className="flex w-full min-w-0 items-center gap-1"
                    onSubmit={saveProfileName}
                  >
                    <label className="sr-only" htmlFor="panel-profile-name">
                      Nome do perfil
                    </label>
                    <input
                      id="panel-profile-name"
                      className="h-8 w-16 min-w-0 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/10"
                      autoComplete="name"
                      maxLength={80}
                      value={profileNameDraft}
                      onChange={(event) => setProfileNameDraft(event.target.value)}
                      disabled={profileNameSaving}
                      required
                    />
                    <button
                      type="submit"
                      aria-label="Salvar nome"
                      title="Salvar nome"
                      className="grid size-7 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={profileNameSaving}
                    >
                      <Check size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Cancelar alteração do nome"
                      title="Cancelar"
                      onClick={cancelProfileNameEdit}
                      className="grid size-7 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100"
                      disabled={profileNameSaving}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    aria-label={`Editar nome do perfil: ${profileName}`}
                    title="Clique para editar o nome do perfil"
                    onClick={editProfileName}
                    className="group flex min-h-9 w-full min-w-0 items-center gap-1 rounded-lg px-1 text-left text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500/20"
                  >
                    <span className="truncate">{profileName}</span>
                    <Pencil
                      size={14}
                      aria-hidden="true"
                      className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                    />
                  </button>
                )}
                <button
                  type="button"
                  onClick={signOut}
                  aria-label="Sair da conta"
                  title="Sair da conta"
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-slate-500/10"
                >
                  <LogOut size={14} aria-hidden="true" />
                  Sair
                </button>
              </div>
            </div>

            <form className="grid gap-3 border-b border-slate-100 py-5" onSubmit={saveProducts}>
              <div className="grid grid-cols-[minmax(0,1fr)_112px] gap-2">
                <label className="grid min-w-0 gap-1.5 text-xs font-medium text-slate-600">
                  Nome
                  <input
                    className={fieldClass}
                    value={productDraft.name}
                    onChange={(event) => updateProductDraft("name", event.target.value)}
                    maxLength={80}
                    placeholder="Ex.: Picolé"
                    required
                  />
                </label>
                <label className="grid gap-1.5 text-xs font-medium text-slate-600">
                  Valor
                  <CurrencyInput
                    label="Valor do produto"
                    value={productDraft.unitPrice}
                    onChange={(value) => updateProductDraft("unitPrice", value)}
                    required
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={!canSaveProduct}
                className={`inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border px-4 text-sm font-semibold transition ${
                  canSaveProduct
                    ? "border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800"
                    : "cursor-not-allowed border-emerald-700/40 bg-transparent text-emerald-700/60"
                }`}
              >
                <Save size={16} aria-hidden="true" />
                Salvar
              </button>
            </form>

            <section className="flex min-h-0 flex-1 flex-col pt-5">
              <h3 className="mb-3 shrink-0 text-sm font-semibold text-slate-900">
                Produtos cadastrados
              </h3>
              {data.products.length ? (
                <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                  {data.products.map((product) => (
                    <li
                      key={product.id}
                      className="px-3 py-3 text-sm"
                    >
                      {editingProductId === product.id ? (
                        <form
                          className="grid gap-2"
                          onSubmit={(event) => saveCatalogProduct(event, product)}
                        >
                          <label className="grid gap-1.5 text-xs font-medium text-slate-600">
                            Nome do produto
                            <input
                              className={fieldClass}
                              value={productEditDraft.name}
                              onChange={(event) =>
                                setProductEditDraft((current) => ({
                                  ...current,
                                  name: event.target.value,
                                }))
                              }
                              maxLength={80}
                              required
                            />
                          </label>
                          <label className="grid gap-1.5 text-xs font-medium text-slate-600">
                            Valor para novos pedidos
                            <CurrencyInput
                              label={`Valor de ${product.name} para novos pedidos`}
                              value={productEditDraft.unitPrice}
                              onChange={(value) =>
                                setProductEditDraft((current) => ({
                                  ...current,
                                  unitPrice: value,
                                }))
                              }
                              required
                            />
                          </label>
                          <div className="flex gap-2">
                            <button
                              type="submit"
                              className="inline-flex h-9 items-center gap-1 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white transition hover:bg-emerald-800"
                            >
                              <Check size={14} aria-hidden="true" />
                              Salvar
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingProductId(null)}
                              className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
                            >
                              Cancelar
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex items-center justify-between gap-3">
                          <span className="min-w-0 truncate font-medium text-slate-700">
                            {product.name}
                          </span>
                          <div className="flex shrink-0 items-center gap-2">
                            <strong className="text-slate-900">
                              {money(product.unitPrice)}
                            </strong>
                            <button
                              type="button"
                              aria-label={`Editar ${product.name}`}
                              title={`Editar ${product.name}`}
                              onClick={() => {
                                setEditingProductId(product.id);
                                setProductEditDraft({
                                  name: product.name,
                                  unitPrice: formatPriceValue(product.unitPrice),
                                });
                              }}
                              className="grid size-8 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-emerald-700"
                            >
                              <Pencil size={14} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-4 text-sm text-slate-500">
                  Nenhum produto cadastrado.
                </p>
              )}
            </section>
          </aside>
        </div>
      )}

      {pendingDelete && (
        <div
          data-expense-form
          className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPendingDelete(null);
          }}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-title"
            aria-describedby="delete-description"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl shadow-slate-950/15 sm:p-6"
          >
            <div className="grid size-11 place-items-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
              <Trash2 size={20} aria-hidden="true" />
            </div>
            <h2 id="delete-title" className="mt-4 text-lg font-semibold tracking-tight text-slate-950">
              {pendingDelete.type === "point"
                ? "Excluir ponto?"
                : pendingDelete.type === "expense"
                  ? "Excluir gasto?"
                  : pendingDelete.type === "sale"
                    ? "Excluir venda?"
                  : "Excluir pedido?"}
            </h2>
            <p id="delete-description" className="mt-2 text-sm leading-6 text-slate-600">
              {pendingDelete.type === "point"
                ? pendingDelete.relatedOrders
                  ? `Excluir o ponto “${pendingDelete.name}” também excluirá ${pendingDelete.relatedOrders} ${pendingDelete.relatedOrders === 1 ? "pedido vinculado" : "pedidos vinculados"}. Essa ação não pode ser desfeita.`
                  : `O ponto “${pendingDelete.name}” será excluído. Essa ação não pode ser desfeita.`
                : pendingDelete.type === "expense"
                  ? `O gasto “${pendingDelete.name}” será excluído e deixará de ser descontado do saldo. Essa ação não pode ser desfeita.`
                  : pendingDelete.type === "sale"
                    ? `A venda de “${pendingDelete.name}” será excluída e deixará de compor o saldo. Essa ação não pode ser desfeita.`
                    : "Este pedido e os recebimentos registrados nele serão excluídos. Essa ação não pode ser desfeita."}
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                ref={cancelDeleteRef}
                type="button"
                onClick={() => setPendingDelete(null)}
                className="h-10 rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-4 focus:ring-slate-500/10"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white transition hover:bg-rose-700 focus:outline-none focus:ring-4 focus:ring-rose-500/20"
              >
                <Trash2 size={15} aria-hidden="true" />
                Excluir
              </button>
            </div>
          </section>
        </div>
      )}

      {notice && (
        <div
          role={notice.type === "error" ? "alert" : "status"}
          className={`fixed bottom-4 right-4 z-[60] flex max-w-[calc(100vw-2rem)] items-start gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-lg ${
            notice.type === "error"
              ? "border-rose-200 bg-white text-rose-800"
              : "border-emerald-200 bg-white text-slate-700"
          }`}
        >
          {notice.type === "error" ? (
            <CircleAlert size={17} className="mt-0.5 shrink-0 text-rose-600" aria-hidden="true" />
          ) : (
            <Check size={17} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
          )}
          <span>{notice.text}</span>
          <button
            type="button"
            aria-label="Fechar mensagem"
            onClick={() => setNotice(null)}
            className="-mr-1 -mt-1 grid size-7 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

function App() {
  const [splashDone, setSplashDone] = useState(false);
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(Boolean(supabase));
  const [authError, setAuthError] = useState("");
  const [themePreference, setThemePreference] = useState(getThemePreference);
  const [systemTheme, setSystemTheme] = useState(() =>
    window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
  );
  const theme = themePreference === "system" ? systemTheme : themePreference;

  useEffect(() => {
    const timer = window.setTimeout(() => setSplashDone(true), 1900);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const updateSystemTheme = () => setSystemTheme(mediaQuery.matches ? "dark" : "light");
    mediaQuery.addEventListener("change", updateSystemTheme);
    return () => mediaQuery.removeEventListener("change", updateSystemTheme);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!supabase) return undefined;
    let active = true;

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          console.error("Não foi possível verificar a sessão.", error);
          setAuthError(`Não foi possível verificar sua sessão. ${error.message}`);
        }
        setSession(hasPendingRegistration() ? null : data.session);
        setAuthLoading(false);
      })
      .catch((error) => {
        console.error("Não foi possível verificar a sessão.", error);
        if (active) {
          setAuthError(
            `Não foi possível verificar sua sessão. ${
              error instanceof Error ? error.message : ""
            }`,
          );
          setAuthLoading(false);
        }
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      if (nextSession && hasPendingRegistration()) {
        setSession(null);
        setAuthError("");
        setAuthLoading(false);
        return;
      }
      setSession(nextSession);
      setAuthError("");
      setAuthLoading(false);
    });

    async function syncSessionAfterRegistration() {
      if (!active) return;
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (!active) return;
        setSession(data.session);
        setAuthError("");
        setAuthLoading(false);
      } catch (error) {
        console.error("Não foi possível carregar a sessão após o cadastro.", error);
        if (active) {
          setAuthError(
            `Não foi possível carregar sua sessão. ${
              error instanceof Error ? error.message : ""
            }`,
          );
          setAuthLoading(false);
        }
      }
    }

    window.addEventListener(REGISTRATION_COMPLETED_EVENT, syncSessionAfterRegistration);

    return () => {
      active = false;
      subscription.unsubscribe();
      window.removeEventListener(REGISTRATION_COMPLETED_EVENT, syncSessionAfterRegistration);
    };
  }, []);

  function toggleTheme() {
    const nextTheme = theme === "dark" ? "light" : "dark";
    window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    setThemePreference(nextTheme);
  }

  const themeToggle = (
    <button
      className="theme-toggle"
      type="button"
      aria-label={`Ativar tema ${theme === "dark" ? "claro" : "escuro"}`}
      title={`Ativar tema ${theme === "dark" ? "claro" : "escuro"}`}
      aria-pressed={theme === "dark"}
      onClick={toggleTheme}
    >
      {theme === "dark" ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
    </button>
  );

  if (!splashDone) {
    return (
      <>
        <div className="theme-toggle-floating">{themeToggle}</div>
        <SplashScreen />
      </>
    );
  }
  if (authLoading) {
    return null;
  }
  if (!session) {
    return (
      <AuthScreen
        configured={Boolean(supabase)}
        authError={authError}
        themeToggle={themeToggle}
      />
    );
  }
  return <Dashboard key={session.user.id} user={session.user} themeToggle={themeToggle} />;
}

export default App;
