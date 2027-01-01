'use strict';

const http = require('node:http');

/**
 * Answers the requests with the queued responses, in order. The last one is repeated.
 */
class MockServer {
    constructor() {
        this.url = '';
        this.closedByClient = false;
        this.requests = [];
        this.responses = [];
        this.server = http.createServer((request, response) => {
            this.requests.push({ url: request.url, headers: request.headers });
            const next = this.responses.length > 1 ? this.responses.shift() : this.responses[0];
            if (next.hang) {
                request.on('close', () => (this.closedByClient = true));
                return;
            }
            const isText = typeof next.body === 'string';
            response.writeHead(next.status, {
                'Content-Type': isText ? 'text/html; charset=UTF-8' : 'application/json',
                ...next.headers,
            });
            response.end(isText ? next.body : next.body && JSON.stringify(next.body));
        });
    }

    async start() {
        await new Promise(resolve => this.server.listen(0, '127.0.0.1', () => resolve(undefined)));
        this.url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (this.server.address()).port}`;
    }

    async stop() {
        this.server.closeAllConnections();
        await new Promise(resolve => this.server.close(resolve));
    }
}

/**
 * @param {any} [changes] - Values to replace in the charger
 */
function charger(changes) {
    return {
        id: 7,
        name: 'Garage',
        location: 'Carport',
        vendor: 'KEBA AG',
        model: 'KC-P30',
        firmware: '1.17',
        status: 'charging',
        online: true,
        lastSeenAt: '2026-11-10T11:00:00-03:00',
        powerKw: 7.36,
        currency: 'EUR',
        energy: { totalKwh: 1234.5, meterKwh: 2010, monthKwh: 42.125 },
        connectors: [
            {
                connectorId: 1,
                status: 'charging',
                plugged: true,
                session: {
                    id: 90,
                    startedAt: '2026-11-10T10:00:00-03:00',
                    energyKwh: 7.5,
                    cost: 3.75,
                    currency: 'EUR',
                    billable: true,
                    powerKw: 7.36,
                    soc: 61,
                    holder: { type: 'client', name: 'Olga Muster', vehicle: 'Tesla Model 3', display: 'Olga Muster' },
                },
            },
        ],
        money: {
            currency: 'EUR',
            monthCost: 21.06,
            monthCostNet: 17.7,
            monthCollected: 10,
            monthCollectedNet: 8.4,
            unconvertedCurrencies: ['CHF', 'USD'],
        },
        lastMonth: {
            month: '2026-10',
            energyKwh: 88.2,
            currency: 'EUR',
            cost: 44.1,
            costNet: 37.06,
            collected: 44.1,
            collectedNet: 37.06,
            unconvertedCurrencies: [],
        },
        ...changes,
    };
}

function live(chargers, changes) {
    return {
        account: { domain: 'company.ezdis.net', timezone: 'Europe/Berlin', month: '2026-11', lastMonth: '2026-10' },
        generatedAt: '2026-11-10T11:00:05-03:00',
        refreshSeconds: 10,
        active: true,
        suggestedPollSeconds: 15,
        chargers,
        ...changes,
    };
}

function ok(chargers, changes) {
    return { status: 200, headers: { ETag: '"one"' }, body: live(chargers, changes) };
}

module.exports = { MockServer, charger, ok };
