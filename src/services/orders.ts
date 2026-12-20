import { supabase, isSupabaseConfigured } from './supabase';
import type { ItemStatus, Order, OrderItem, OrderStatus, Station } from '../types';

export interface NewOrderItemInput {
    recipe_id?: string | null;
    name: string;
    quantity: number;
    unit_price: number;
    tax_percent?: number;
    station?: Station;
    notes?: string | null;
}

export interface CreateOrderInput {
    client_id: string;
    table_number?: string | null;
    guest_count?: number | null;
    channel?: Order['channel'];
    waiter_name?: string | null;
    notes?: string | null;
    items: NewOrderItemInput[];
}

const isReady = (o: Order) => Boolean(o.items?.length) && o.items!.every(i => i.status === 'ready' || i.status === 'delivered' || i.status === 'void');

// Derive order status from its item statuses (used after realtime updates)
export const deriveOrderStatus = (order: Order): OrderStatus => {
    if (!order.items?.length) return order.status;
    const active = order.items.filter(i => i.status !== 'void');
    if (!active.length) return order.status;
    if (active.every(i => i.status === 'ready' || i.status === 'delivered')) {
        // keep delivered/paid/cancelled terminal states
        if (['paid', 'cancelled', 'delivered'].includes(order.status)) return order.status;
        return 'ready';
    }
    if (active.some(i => i.status === 'preparing')) return 'preparing';
    return order.status;
};

export const createOrder = async (input: CreateOrderInput): Promise<Order> => {
    if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
    if (!input.items.length) throw new Error('Cannot send an empty comanda');

    const { data: order, error: orderError } = await supabase
        .from('orders')
        .insert({
            client_id: input.client_id,
            table_number: input.table_number ?? null,
            guest_count: input.guest_count ?? null,
            channel: input.channel ?? 'dine_in',
            waiter_name: input.waiter_name ?? null,
            notes: input.notes ?? null,
            status: 'sent',
        })
        .select()
        .single();

    if (orderError) throw new Error(orderError.message);

    const rows = input.items.map(item => ({
        order_id: order.id,
        client_id: input.client_id,
        recipe_id: item.recipe_id ?? null,
        name: item.name,
        quantity: item.quantity,
        unit_price: item.unit_price,
        tax_percent: item.tax_percent ?? 13,
        station: item.station ?? 'kitchen',
        status: 'queued',
        notes: item.notes ?? null,
    }));

    const { data: items, error: itemsError } = await supabase
        .from('order_items')
        .insert(rows)
        .select();

    if (itemsError) throw new Error(itemsError.message);

    return { ...order, items };
};

export const getOrders = async (clientId: string, sinceHours = 24): Promise<Order[]> => {
    if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');

    const since = new Date(Date.now() - sinceHours * 3600_000).toISOString();

    const { data: orders, error } = await supabase
        .from('orders')
        .select()
        .eq('client_id', clientId)
        .gte('created_at', since)
        .neq('status', 'open')
        .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);
    if (!orders?.length) return [];

    const { data: items, error: itemsError } = await supabase
        .from('order_items')
        .select()
        .in('order_id', orders.map(o => o.id));

    if (itemsError) throw new Error(itemsError.message);

    return orders.map(o => ({
        ...o,
        items: (items || []).filter(i => i.order_id === o.id),
    }));
};

export const updateOrderStatus = async (orderId: string, status: OrderStatus): Promise<void> => {
    if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
    const { error } = await supabase.from('orders').update({ status }).eq('id', orderId);
    if (error) throw new Error(error.message);
};

export const updateItemStatus = async (itemId: string, status: ItemStatus): Promise<void> => {
    if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
    const { error } = await supabase.from('order_items').update({ status }).eq('id', itemId);
    if (error) throw new Error(error.message);
};

export interface OrdersRealtimeHandlers {
    onInserted?: (order: Order, items: OrderItem[]) => void;
    onChanged?: () => void;
}

// Live sync across tablets / KDS / POS. Returns unsubscribe function.
export const subscribeToClientOrders = (
    clientId: string,
    handlers: OrdersRealtimeHandlers,
): (() => void) => {
    if (!isSupabaseConfigured || !supabase) return () => undefined;

    const client = supabase;
    const channel = client
        .channel(`orders-${clientId}`)
        .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: 'orders', filter: `client_id=eq.${clientId}` },
            async payload => {
                const order = payload.new as Order;
                if (!supabase) return;
                const { data: items } = await supabase
                    .from('order_items')
                    .select()
                    .eq('order_id', order.id);
                handlers.onInserted?.(order, items || []);
            },
        )
        .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'order_items', filter: `client_id=eq.${clientId}` },
            () => handlers.onChanged?.(),
        )
        .subscribe();

    return () => {
        void client.removeChannel(channel);
    };
};

export const isOrderReady = isReady;
