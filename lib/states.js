'use strict';

const CHARGER_STATUSES = [
    'waiting',
    'available',
    'preparing',
    'charging',
    'suspended',
    'finishing',
    'faulted',
    'offline',
    'unavailable',
];

const CONNECTOR_STATUSES = [
    'available',
    'preparing',
    'charging',
    'suspended_ev',
    'suspended_evse',
    'finishing',
    'reserved',
    'unavailable',
    'faulted',
    'occupied',
    'offline',
    'unknown',
];

function text(id, name, role, value) {
    return { id, name, type: 'string', role, value };
}

function energy(id, name, value) {
    return { id, name, type: 'number', role: 'value.energy', unit: 'kWh', value };
}

function power(id, value) {
    return { id, name: 'Power', type: 'number', role: 'value.power', unit: 'kW', value };
}

function amount(id, name, currency, value) {
    return { id, name, type: 'number', role: 'value', currency, value };
}

// The functions in "currency" give the unit of an amount.
const thisMonth = charger => charger.money.currency;
const lastMonth = charger => charger.lastMonth.currency;

const CHARGER_STATES = [
    { ...text('status', 'Status', 'info.status', c => c.status), values: CHARGER_STATUSES },
    power('powerKw', c => c.powerKw),

    {
        id: 'info.unreach',
        name: 'Not reachable',
        type: 'boolean',
        role: 'indicator.maintenance.unreach',
        value: c => !c.online,
    },
    text('info.lastSeen', 'Last contact', 'date', c => c.lastSeenAt),
    text('info.location', 'Location', 'location', c => c.location),
    text('info.vendor', 'Manufacturer', 'text', c => c.vendor),
    text('info.model', 'Model', 'info.model', c => c.model),
    text('info.firmware', 'Firmware', 'info.firmware', c => c.firmware),

    energy('energy.totalKwh', 'Total energy', c => c.energy.totalKwh),
    energy('energy.meterKwh', 'Meter reading', c => c.energy.meterKwh),
    energy('energy.monthKwh', 'Energy this month', c => c.energy.monthKwh),
    energy('energy.lastMonthKwh', 'Energy last month', c => c.lastMonth.energyKwh),
    text('energy.lastMonth', 'Last month (YYYY-MM)', 'text', c => c.lastMonth.month),

    amount('money.monthCost', 'Cost this month', thisMonth, c => c.money.monthCost),
    amount('money.monthCostNet', 'Cost this month (net)', thisMonth, c => c.money.monthCostNet),
    amount('money.monthCollected', 'Collected this month', thisMonth, c => c.money.monthCollected),
    amount('money.monthCollectedNet', 'Collected this month (net)', thisMonth, c => c.money.monthCollectedNet),
    text('money.monthLeftOut', 'Currencies left out this month', 'text', c => c.money.unconvertedCurrencies.join(', ')),
    amount('money.lastMonthCost', 'Cost last month', lastMonth, c => c.lastMonth.cost),
    amount('money.lastMonthCostNet', 'Cost last month (net)', lastMonth, c => c.lastMonth.costNet),
    amount('money.lastMonthCollected', 'Collected last month', lastMonth, c => c.lastMonth.collected),
    amount('money.lastMonthCollectedNet', 'Collected last month (net)', lastMonth, c => c.lastMonth.collectedNet),
    text('money.lastMonthLeftOut', 'Currencies left out last month', 'text', c =>
        c.lastMonth.unconvertedCurrencies.join(', '),
    ),
];

const CONNECTOR_STATES = [
    { ...text('status', 'Status', 'info.status', c => c.status), values: CONNECTOR_STATUSES },
    { id: 'plugged', name: 'Vehicle plugged in', type: 'boolean', role: 'sensor', value: c => c.plugged },
    text('session.startedAt', 'Start', 'date', c => c.session?.startedAt),
    energy('session.energyKwh', 'Energy', c => c.session?.energyKwh),
    power('session.powerKw', c => c.session?.powerKw),
    // Between charges the amount would be in the currency of the charger's tariff.
    amount(
        'session.cost',
        'Cost',
        (c, charger) => c.session?.currency ?? charger.currency,
        c => c.session?.cost,
    ),
    { id: 'session.billable', name: 'Billable', type: 'boolean', role: 'indicator', value: c => c.session?.billable },
    {
        id: 'session.soc',
        name: 'Battery level',
        type: 'number',
        role: 'value.battery',
        unit: '%',
        value: c => c.session?.soc,
    },
    text('session.holder', 'Charging by', 'text', c => c.session?.holder.display),
];

module.exports = { CHARGER_STATES, CONNECTOR_STATES };
