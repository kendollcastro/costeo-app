export interface Ingredient {
    id: string;
    name: string;
    unit: string;
    price: number;
    yield_percent: number;
    created_at?: string;
    category: 'meats' | 'seafood' | 'produce' | 'groceries' | 'dairy' | 'other';
    // Inventory Fields
    stock?: number;
    min_stock?: number;
    max_stock?: number;
    expiration_date?: string;
    last_price_update?: string;
    price_history?: { date: string; price: number }[];
}

export interface Recipe {
    id: string;
    name: string;
    target_cost_percent: number;
    tax_percent: number;
    portions: number;
    created_at?: string;
    // Technical Sheet Fields
    description?: string;
    preparation_time?: number; // minutes
    cooking_time?: number; // minutes
    serving_size?: string; // e.g. "300g", "1 unit"
    instructions?: string[]; // Array of steps
    equipment?: string[];
    allergens?: string[];
    image_url?: string;
    // Profitability Fields
    sales_volume?: number; // Monthly sales
    cost_per_portion?: number; // Cached cost
    price_per_portion?: number; // Cached price (net)
}

export interface RecipeItem {
    id: string;
    recipe_id: string;
    ingredient_id: string;
    quantity: number;
    ingredient?: Ingredient; // Joined
}

export type ModuleKey =
    | 'dashboard'
    | 'pos'
    | 'inventory'
    | 'recipes'
    | 'profitability'
    | 'operation';

export type PosProvider = 'none' | 'invu';

export interface Client {
    id: string;
    name: string;
    location?: string;
    currency: 'usd' | 'crc';
    language: 'en' | 'es';
    chef_name?: string;
    pos_provider?: PosProvider;
    modules?: ModuleKey[];
    timezone?: string;
    created_at: string;
}

export interface AppSettings {
    id?: string;
    chef_name: string;
    restaurant_name: string;
    location: string;
    currency: 'usd' | 'crc';
    language: 'en' | 'es';
    updated_at?: string;
}

export type PaymentMethod = 'cash' | 'card' | 'sinpe';

export type SaleChannel = 'dine_in' | 'takeaway' | 'delivery';

export type InvoiceStatus =
    | 'not_requested'
    | 'pending'
    | 'sent'
    | 'accepted'
    | 'rejected'
    | 'error';

export type InvoiceKind = 'none' | 'ticket' | 'invoice';

// Provider-agnostic fiscal fields (Hacienda CR or third-party API)
export interface SaleInvoice {
    status: InvoiceStatus;
    kind: InvoiceKind; // tiquete electrónico vs factura electrónica
    provider?: string; // 'hacienda' | provider name
    fiscal_key?: string; // clave única de 50 dígitos
    consecutive?: string; // consecutivo del comprobante
    issued_at?: string;
    error_message?: string;
}

export interface SaleItem {
    recipe_id: string;
    recipe_name: string;
    quantity: number;
    unit_price: number; // net price snapshot at time of sale
    tax_percent: number; // IVA % snapshot
    line_net: number; // quantity * unit_price
    line_tax: number; // line_net * tax_percent / 100
}

export interface Sale {
    id: string;
    items: SaleItem[];
    subtotal_net: number;
    tax_total: number;
    service_charge: number; // 10% propina saloneros, not taxable income
    total: number;
    channel: SaleChannel;
    payment_method: PaymentMethod;
    amount_received?: number; // cash payments
    change_due?: number;
    created_at: string;
    invoice?: SaleInvoice;
}

// ---------- Comandas (Fase 1: realtime orders) ----------

export type OrderStatus =
    | 'open'      // being written by waiter, not sent yet
    | 'sent'      // comanda sent to stations
    | 'preparing'
    | 'ready'     // all items ready
    | 'delivered'
    | 'paid'
    | 'cancelled';

export type ItemStatus = 'queued' | 'preparing' | 'ready' | 'delivered' | 'void';

export type Station = 'kitchen' | 'bar' | 'pastry' | 'other';

export interface OrderItem {
    id: string;
    order_id: string;
    client_id?: string;
    recipe_id?: string | null;
    name: string;
    quantity: number;
    unit_price: number;
    tax_percent: number;
    station: Station;
    status: ItemStatus;
    notes?: string | null;
    created_at?: string;
}

export interface Order {
    id: string;
    client_id: string;
    table_number?: string | null;
    guest_count?: number | null;
    channel: SaleChannel;
    waiter_name?: string | null;
    status: OrderStatus;
    notes?: string | null;
    items?: OrderItem[];
    created_at?: string;
    updated_at?: string;
}

// ---------- Personal y Horarios ----------

export type EmployeeArea =
    | 'Cocina'
    | 'Salón'
    | 'Limpieza'
    | 'Apoyo'
    | 'Servicios profesionales';

export type EmployeePayType = 'monthly' | 'half_time' | 'hourly' | 'professional';

export interface Employee {
    id: string;
    client_id: string;
    user_id?: string | null;
    full_name: string;
    display_name?: string | null;
    position?: string | null;
    area?: EmployeeArea | string | null;
    hire_date?: string | null;
    end_date?: string | null;
    end_reason?: string | null;
    pay_type: EmployeePayType;
    receives_service_charge: boolean;
    meal_deduction: boolean;
    clock_user_id?: string | null;
    invu_customer_id?: string | null;
    active: boolean;
    notes?: string | null;
    created_at?: string;
}

export interface EmployeeSalary {
    id: string;
    employee_id: string;
    monthly_salary: number;
    ccss_reported_monthly: number;
    valid_from: string;
    valid_to?: string | null;
    created_at?: string;
}

export interface ShiftCatalogItem {
    id: string;
    client_id: string;
    area: string;
    label: string;
    active: boolean;
}

export type ScheduleStatus = 'draft' | 'published';

export interface Schedule {
    id: string;
    client_id: string;
    area: string;
    week_start: string;
    status: ScheduleStatus;
    published_by?: string | null;
    published_at?: string | null;
    created_at?: string;
}

export interface ScheduleEntry {
    id?: string;
    schedule_id: string;
    employee_id: string;
    day: string;
    shift_label: string;
}

export interface ClockMark {
    id: string;
    client_id: string;
    employee_id?: string | null;
    clock_user_id: string;
    marked_at: string;
    raw_line?: string | null;
    source_file?: string | null;
    created_at?: string;
}

// ---------- 10% de servicio (Invu) ----------

export interface ServiceConfig {
    client_id: string;
    salon_pct: number;
    cocina_pct: number;
    updated_at?: string | null;
    updated_by?: string | null;
}

export interface ServiceChargeDaily {
    client_id: string;
    day: string;
    amount: number;
    synced_at?: string | null;
    raw_count: number;
}

export interface ServiceAttendance {
    client_id: string;
    day: string;
    employee_id: string;
    counts: boolean;
    support_pct: number | null;
    note?: string | null;
    created_by?: string | null;
    created_at?: string;
    updated_at?: string;
}

export type ServicePeriodStatus = 'draft' | 'approved' | 'paid';

export interface ServicePeriod {
    id: string;
    client_id: string;
    start_day: string;
    end_day: string;
    status: ServicePeriodStatus;
    approved_by?: string | null;
    approved_at?: string | null;
    paid_at?: string | null;
    created_by?: string | null;
    created_at?: string;
}

export type ServicePaymentMethod = 'cash' | 'transfer' | 'sinpe' | 'check';

export interface ServicePayout {
    id: string;
    client_id: string;
    period_id: string;
    employee_id: string;
    amount: number;
    method?: ServicePaymentMethod | null;
    paid_at?: string | null;
    signed: boolean;
    created_by?: string | null;
    created_at?: string;
}

// ---------- Planilla, CCSS, aguinaldo y liquidaciones ----------

export interface PayrollConfig {
    id: string;
    client_id: string;
    ccss_employee_rate: number;
    ccss_employer_rate: number;
    meal_amount: number;
    valid_from: string;
    valid_to?: string | null;
    created_by?: string | null;
    created_at?: string;
}

export type PayrollPeriodStatus = 'draft' | 'review' | 'approved' | 'paid';

export interface PayrollPeriod {
    id: string;
    client_id: string;
    start_date: string;
    end_date: string;
    pay_date: string;
    status: PayrollPeriodStatus;
    approved_by?: string | null;
    approved_at?: string | null;
    paid_at?: string | null;
    created_by?: string | null;
    created_at?: string;
}

export interface PayrollLine {
    id: string;
    client_id: string;
    period_id: string;
    employee_id: string;
    days_worked: number;
    unpaid_days: number;
    holidays_worked: number;
    regular_hours: number;
    overtime_hours: number;
    other_income: number;
    regular_pay: number;
    holiday_pay: number;
    overtime_pay: number;
    gross: number;
    ccss: number;
    meal: number;
    personal_accounts: number;
    advances: number;
    other_deductions: number;
    net: number;
    notes?: string | null;
    personal_account_ids: string[];
    advance_ids: string[];
    employee_name?: string | null;
    payment_method?: ServicePaymentMethod | null;
    /** Parte que se dio en efectivo cuando el resto fue por banco. */
    cash_amount?: number | null;
    paid_at?: string | null;
    signed: boolean;
    created_by?: string | null;
    created_at?: string;
    updated_at?: string;
}

export type PersonalAccountStatus = 'pendiente' | 'rebajado' | 'pagado' | 'gerencia';

export interface PersonalAccount {
    id: string;
    client_id: string;
    employee_id: string;
    fecha: string;
    descripcion: string;
    monto: number;
    estado: PersonalAccountStatus;
    payroll_line_id?: string | null;
    source: 'manual' | 'invu';
    external_id?: string | null;
    created_by?: string | null;
    created_at?: string;
    updated_at?: string;
}

export type AdvanceStatus = 'pendiente' | 'rebajado';

export interface Advance {
    id: string;
    client_id: string;
    employee_id: string;
    fecha: string;
    descripcion: string;
    monto: number;
    estado: AdvanceStatus;
    payroll_line_id?: string | null;
    created_by?: string | null;
    created_at?: string;
    updated_at?: string;
}

export type AguinaldoRunStatus = 'draft' | 'approved' | 'paid';

export interface AguinaldoLineDetail {
    period_start?: string;
    period_end?: string;
    gross: number;
    period_label?: string;
}

export interface AguinaldoRun {
    id: string;
    client_id: string;
    year: number;
    start_date: string;
    end_date: string;
    status: AguinaldoRunStatus;
    approved_by?: string | null;
    approved_at?: string | null;
    paid_at?: string | null;
    created_by?: string | null;
    created_at?: string;
}

export interface AguinaldoLine {
    id: string;
    client_id: string;
    run_id: string;
    employee_id: string;
    gross_total: number;
    amount: number;
    detail: AguinaldoLineDetail[];
    employee_name?: string | null;
    payment_method?: ServicePaymentMethod | null;
    paid_at?: string | null;
    signed: boolean;
    created_by?: string | null;
    created_at?: string;
    updated_at?: string;
}

export type SettlementReason =
    | 'renuncia'
    | 'despido'
    | 'mutuo_acuerdo'
    | 'periodo_prueba'
    | 'otro';

export type SettlementStatus = 'draft' | 'approved' | 'paid';

// ---------- Ventas de Invu (solo lectura) ----------

export interface InvuSalesHour {
    hour: number;
    orders: number;
    net: number;
}

export interface InvuSalesPayment {
    payment_type_id: string;
    name: string;
    orders: number;
    amount: number;
}

export interface InvuSalesItem {
    item_id: string;
    name: string;
    category: string;
    subcategory: string;
    quantity: number;
    net: number;
}

export interface InvuDailySales {
    client_id: string;
    day: string;
    orders: number;
    guests: number;
    gross: number;
    discounts: number;
    net: number;
    tax: number;
    total: number;
    service_charge: number;
    voluntary_tips: number;
    credit_notes: number;
    credit_notes_net: number;
    hours: InvuSalesHour[];
    synced_at: string;
}

export interface InvuDailyPayment {
    client_id: string;
    day: string;
    payment_type_id: string;
    name: string;
    orders: number;
    amount: number;
}

export interface InvuDailyItem {
    client_id: string;
    day: string;
    item_id: string;
    name: string;
    category: string;
    subcategory: string;
    quantity: number;
    net: number;
}

// ---------- Mermas (011) ----------

export type WasteArea = 'Cocina' | 'Bar';
export type WasteKind = 'ingredient' | 'menu_item';
export type WasteReason =
    | 'vencido'
    | 'error_preparacion'
    | 'devolucion'
    | 'caida_rotura'
    | 'sobrante'
    | 'otro';
export type WasteStatus = 'registrada' | 'aprobada' | 'rechazada' | 'cargada';
export type WasteBaseUnit = 'g' | 'ml' | 'u';

/** Copia de solo lectura del catálogo de Invu (ingredientes y platos). */
export interface InvuCatalogItem {
    client_id: string;
    kind: WasteKind;
    invu_id: number;
    code: string;
    name: string;
    unit: WasteBaseUnit;
    unit_cost: number;
    active: boolean;
    synced_at: string;
}

export interface WasteEntry {
    id: string;
    client_id: string;
    day: string;
    area: WasteArea;
    kind: WasteKind;
    invu_id: number;
    quantity: number;
    reason: WasteReason;
    notes: string;
    item_name: string;
    unit: WasteBaseUnit;
    unit_cost: number;
    cost: number;
    status: WasteStatus;
    created_by: string | null;
    created_by_name: string;
    created_at: string;
    reviewed_by: string | null;
    reviewed_at: string | null;
    review_note: string;
    invu_shrinkage_id: number | null;
    loaded_at: string | null;
}

/** Lo único que el navegador puede escribir al crear o editar una merma. */
export interface WasteEntryInput {
    client_id: string;
    day: string;
    area: WasteArea;
    kind: WasteKind;
    invu_id: number;
    quantity: number;
    reason: WasteReason;
    notes: string;
}

// ---------- Cierres de caja (012) ----------

export interface CashSettings {
    client_id: string;
    opening_float: number;
    tolerance_crc: number;
    tolerance_usd: number;
    usd_factor: number;
    /** Tipo de cambio ₡ por US$ para los billetes en dólares. */
    cash_usd_rate: number;
    /** "Llevar cierres desde": los días anteriores sin cierre no se listan. */
    start_day: string | null;
    updated_at?: string;
}

export type CashClosingStatus = 'borrador' | 'confirmado';
export type CashClosingResult = 'cuadra' | 'revisar';

/** Formas de pago del cierre, con los nombres que usa la base. */
export type ClosingBucket = 'cash' | 'card_crc' | 'card_usd' | 'transfer';

/** "Esta cuenta se cobró con otra forma de pago": los montos los pone la base. */
export interface ClosingAdjustment {
    order_id: string;
    from: ClosingBucket;
    to: ClosingBucket;
    amount: number;
    amount_usd: number;
    table_name: string;
    invoice: string;
}

/** Un lote del datáfono: su número (puede faltar) y su monto en esa moneda. */
export interface CardBatch {
    currency: 'crc' | 'usd';
    batch: string;
    amount: number;
}

export interface CashClosing {
    id: string;
    client_id: string;
    day: string;
    closed_by_name: string;
    cash_counted: number;
    includes_float: boolean;
    opening_float: number;
    withdrawals: number;
    withdrawals_note: string;
    card_crc: number;
    card_usd: number;
    /** Detalle de card_crc y card_usd por lote; vacío en cierres viejos. */
    card_batches: CardBatch[];
    /** Billetes en dólares contados aparte (US$). */
    cash_usd: number;
    /** Tipo de cambio usado para esos billetes (₡ por US$). */
    cash_usd_rate: number;
    transfers: number | null;
    notes: string;
    explanation: string;
    status: CashClosingStatus;
    invu_cash: number | null;
    invu_card_crc: number | null;
    invu_card_usd: number | null;
    invu_transfers: number | null;
    diff_cash: number | null;
    diff_card_crc: number | null;
    diff_card_usd: number | null;
    diff_transfers: number | null;
    result: CashClosingResult | null;
    adjustments: ClosingAdjustment[];
    adjusted_by_name: string;
    created_by: string | null;
    created_by_name: string;
    created_at?: string;
    updated_at?: string;
    confirmed_by: string | null;
    confirmed_by_name: string;
    confirmed_at: string | null;
}

export type CashDayState =
    | 'cuadra'
    | 'revisar'
    | 'borrador'
    | 'falta'
    | 'sin_actualizar'
    | 'sin_ventas'
    | 'hoy';

/** Renglón de cash_closing_days(): Invu en vivo + cierre si existe. */
export interface CashClosingDay {
    day: string;
    state: CashDayState;
    orders: number;
    synced_at: string | null;
    invu_cash: number;
    invu_card_crc: number;
    invu_card_usd: number;
    invu_transfers: number;
    invu_internal: number;
    invu_other: number;
    invu_changed: boolean;
    closing: CashClosing | null;
}

export interface CashClosingEvent {
    id: number;
    client_id: string;
    closing_id: string;
    action: 'confirmado' | 'reabierto';
    reason: string;
    created_by: string | null;
    created_by_name: string;
    created_at: string;
}

export interface CashDayOrderPayment {
    name: string;
    amount: number;
}

export interface CashDayOrder {
    order_id: string;
    num_cita: string;
    kind: 'closed' | 'credit';
    closed_time: string;
    invoice: string;
    table_name: string;
    waiter: string;
    cashier: string;
    total: number;
    payments: CashDayOrderPayment[];
}

/** Propina voluntaria de una cuenta; sin order_id si Invu solo la trae en el total del día. */
export interface CashDayTip {
    order_id: string | null;
    table_name: string;
    waiter: string;
    closed_time: string;
    bucket: 'cash' | 'card_crc' | 'card_usd' | 'transfer' | 'internal' | 'other' | 'mixed' | 'unknown';
    amount: number;
}

// ---------- Comisiones (012) ----------

export type CommissionStatus = 'pendiente' | 'pagada' | 'anulada';
export type CommissionPayMethod = 'sinpe' | 'transferencia' | 'efectivo';
/** Cómo quedó pagada: "canje" lo pone la base cuando el proveedor comió con su saldo. */
export type CommissionPaidMethod = CommissionPayMethod | 'canje';

export interface CommissionProvider {
    id: string;
    client_id: string;
    name: string;
    company: string;
    pct: number;
    active: boolean;
    /** Código que dicen los clientes que manda este aliado. */
    referral_code?: string;
    /** Junta su comisión para comer: no se le paga los martes. */
    accumulates?: boolean;
    created_at?: string;
}

/** Datos bancarios del proveedor: solo se consultan con commissions.pay. */
export interface CommissionPaymentData {
    provider_id: string;
    method: CommissionPayMethod;
    phone: string;
    email: string;
    sinpe: string;
    sinpe_name: string;
    bank: string;
    iban: string;
    account_name: string;
    holder_id: string;
    notes: string;
    updated_at?: string;
}

export interface Commission {
    id: string;
    client_id: string;
    provider_id: string;
    order_id: string;
    num_cita: string;
    invoice: string;
    day: string;
    closed_time: string;
    table_name: string;
    waiter: string;
    group_name: string;
    guests: number;
    total: number;
    base: number;
    pct: number;
    amount: number;
    due_date: string;
    status: CommissionStatus;
    paid_date: string | null;
    paid_method: CommissionPaidMethod | null;
    paid_reference: string;
    paid_by: string | null;
    paid_by_name: string;
    /** Transferencia que la cubre (022); null en las pagadas antes de eso. */
    payment_id?: string | null;
    void_reason: string;
    notes: string;
    created_by: string | null;
    created_by_name: string;
    created_at?: string;
}

/** Renglón de find_commission_orders(). */
export interface CommissionOrderCandidate {
    order_id: string;
    num_cita: string;
    closed_time: string;
    invoice: string;
    table_name: string;
    waiter: string;
    guests: number;
    total: number;
    base: number;
    registered_provider: string | null;
}

// ---------- Cuentas por pagar (015) ----------

export type Currency = 'CRC' | 'USD';
export type PayMethod = 'transferencia' | 'sinpe' | 'efectivo' | 'tarjeta' | 'otro';
export type BillState = 'pagada' | 'vencida' | 'vence_pronto' | 'por_vencer' | 'anulada';

export interface Vendor {
    id: string;
    client_id: string;
    name: string;
    legal_name: string;
    tax_id: string;
    credit_days: number;
    supplies: string;
    contact: string;
    active: boolean;
    notes: string;
    created_at?: string;
}

/** Datos bancarios: solo se consultan con payables.manage. */
export interface VendorPaymentInfo {
    vendor_id: string;
    method: PayMethod;
    phone: string;
    email: string;
    sinpe: string;
    sinpe_name: string;
    bank: string;
    iban_crc: string;
    iban_usd: string;
    account_name: string;
    holder_id: string;
    notes: string;
    updated_at?: string;
}

export interface VendorBill {
    id: string;
    client_id: string;
    vendor_id: string;
    hacienda_key: string | null;
    invoice_number: string;
    issue_date: string;
    due_date: string;
    currency: Currency;
    total: number;
    invu_po: string;
    in_folder: boolean;
    notes: string;
    source: 'manual' | 'correo' | 'hoja';
    approved_by: string | null;
    approved_by_name: string;
    approved_at: string | null;
    voided_at: string | null;
    void_reason: string;
    created_by: string | null;
    created_by_name: string;
    created_at?: string;
}

/** Renglón de list_vendor_bills(). */
export interface VendorBillRow {
    id: string;
    vendor_id: string;
    vendor_name: string;
    hacienda_key: string | null;
    invoice_number: string;
    issue_date: string;
    due_date: string;
    currency: Currency;
    total: number;
    credits: number;
    paid: number;
    balance: number;
    state: BillState;
    days_left: number;
    approved_at: string | null;
    approved_by_name: string;
    invu_po: string;
    in_folder: boolean;
    notes: string;
    source: 'manual' | 'correo' | 'hoja';
    created_by: string | null;
    void_reason: string;
}

export interface VendorPayment {
    id: string;
    client_id: string;
    vendor_id: string;
    paid_date: string | null;
    method: PayMethod;
    amount: number;
    reference: string;
    notes: string;
    voided_at: string | null;
    void_reason: string;
    created_by: string | null;
    created_by_name: string;
    created_at?: string;
}

export interface VendorCredit {
    id: string;
    client_id: string;
    vendor_id: string;
    bill_id: string | null;
    hacienda_key: string | null;
    credit_number: string;
    issue_date: string;
    amount: number;
    notes: string;
    created_by: string | null;
    created_at?: string;
}

export type FixedExpenseFrequency = 'mensual' | 'quincenal' | 'semanal' | 'unico' | 'variable';

export interface FixedExpense {
    id: string;
    client_id: string;
    concept: string;
    payee: string;
    currency: Currency;
    amount: number | null;
    frequency: FixedExpenseFrequency;
    pay_day: string;
    active: boolean;
    notes: string;
    created_at?: string;
}

export interface FixedExpensePayment {
    id: string;
    client_id: string;
    expense_id: string;
    period: string;
    paid_date: string;
    amount: number;
    method: PayMethod;
    reference: string;
    notes: string;
    created_by: string | null;
    created_at?: string;
}

// ---------- Conteo de inventario (017) ----------

export type CountArea = 'Cocina' | 'Bar';
export type StockCountStatus = 'abierto' | 'enviado' | 'revisado' | 'anulado';
export type InvuUnit = 'Litros' | 'Kilogramo' | 'Unidad';

export interface CountProductPart {
    code: string;
    name: string;
    unit: InvuUnit;
    qty: number;
}

export interface CountProduct {
    id: string;
    client_id: string;
    ref: string | null;
    area: CountArea;
    section: string;
    sort_order: number;
    name: string;
    count_unit: string;
    invu_code: string;
    invu_name: string;
    invu_unit: InvuUnit;
    factor: number;
    step: number;
    min_qty: number | null;
    max_qty: number | null;
    shared: boolean;
    count_last: boolean;
    active: boolean;
    note: string;
    /** Mezclas: un producto de Invu repartido en varios. null = no es mezcla. */
    parts: CountProductPart[] | null;
    /** Cómo se pide: proveedor habitual y unidad de compra (1 kg = 5 paquetes). */
    vendor_id?: string | null;
    order_unit?: string;
    units_per_order?: number | null;
    in_orders?: boolean;
}

export type PurchaseListStatus = 'borrador' | 'aprobada' | 'anulada';

export interface PurchaseList {
    id: string;
    status: PurchaseListStatus;
    created_at: string;
    created_by_name: string;
    approved_at: string | null;
    approved_by_name: string;
    count_ids: string[];
}

export interface PurchaseItem {
    id: string;
    list_id: string;
    order_id: string | null;
    /** null = agregado a mano. */
    product_id: string | null;
    area: string;
    section: string;
    name: string;
    vendor_id: string | null;
    /** null = falta decidir cuánto. */
    qty: number | null;
    unit: string;
    have_qty: number | null;
    have_unit: string;
    min_qty: number | null;
    incoming_qty: number;
}

export interface PurchaseOrder {
    id: string;
    list_id: string;
    vendor_id: string | null;
    vendor_name: string;
    sent_at: string | null;
    sent_by_name: string;
    received_at: string | null;
    received_by_name: string;
    received_note: string;
}

/** Proveedor para pedir: solo nombre y teléfono. */
export interface OrderVendor {
    id: string;
    name: string;
    phone: string;
}

export interface StockCount {
    id: string;
    client_id: string;
    area: CountArea;
    count_day: string;
    status: StockCountStatus;
    missing: number;
    started_by: string | null;
    started_by_name: string;
    started_at: string;
    submitted_by: string | null;
    submitted_by_name: string;
    submitted_at: string | null;
    reviewed_by: string | null;
    reviewed_by_name: string;
    reviewed_at: string | null;
    log: string;
}

export interface StockCountLine {
    count_id: string;
    product_id: string;
    qty: number;
    factor: number;
    invu_qty: number;
    counted_at: string;
    counted_by_name: string;
}

export interface StockCountExtra {
    id: string;
    count_id: string;
    name: string;
    unit: string;
    qty: number;
    note: string;
}

export interface StockOrderRow {
    product_id: string;
    section: string;
    name: string;
    count_unit: string;
    qty: number;
    min_qty: number | null;
    max_qty: number | null;
    to_order: number;
}

export interface StockCountTotalRow {
    invu_code: string;
    invu_name: string;
    invu_unit: InvuUnit;
    invu_qty: number;
    areas: string;
    incomplete: boolean;
    is_subrecipe: boolean;
    unit_cost: number | null;
    value: number | null;
    last_counted_at: string | null;
    /** Presentaciones activas de ese código que nadie contó. */
    missing_presentations: number;
}

export interface Settlement {
    id: string;
    client_id: string;
    employee_id: string;
    termination_date: string;
    reason: SettlementReason;
    with_responsibility: boolean;
    hire_date?: string | null;
    monthly_salary: number;
    seniority_days: number;
    pending_days: number;
    regular_hours: number;
    overtime_hours: number;
    holidays_worked: number;
    aguinaldo_income: number;
    pending_salary: number;
    vacation_days: number;
    vacation_amount: number;
    aguinaldo_amount: number;
    notice_days: number;
    notice_amount: number;
    severance_days: number;
    severance_amount: number;
    other_income: number;
    gross: number;
    meal: number;
    other_deductions: number;
    net: number;
    notes?: string | null;
    breakdown?: Record<string, unknown>;
    status: SettlementStatus;
    approved_by?: string | null;
    approved_at?: string | null;
    paid_at?: string | null;
    payment_method?: ServicePaymentMethod | null;
    signed: boolean;
    created_by?: string | null;
    created_at?: string;
    updated_at?: string;
}
