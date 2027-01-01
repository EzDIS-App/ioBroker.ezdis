'use strict';

const assert = require('node:assert/strict');
const fakeCore = require('./fakeAdapter');
const { MockServer, charger, ok } = require('../mockServer');

// The real module needs an installed js-controller.
const corePath = require.resolve('@iobroker/adapter-core');
require.cache[corePath] = /** @type {any} */ ({ id: corePath, filename: corePath, loaded: true, exports: fakeCore });
const createAdapter = require('../../main');

const TOKEN = '1|very-secret-token';

describe('adapter', () => {
    let server;
    let adapter;

    beforeEach(async () => {
        server = new MockServer();
        await server.start();
    });

    afterEach(async () => {
        assert.ok(!JSON.stringify(adapter.logs).includes('very-secret-token'), 'the token is in the log');
        await server.stop();
    });

    function create(config, objects) {
        adapter = createAdapter({
            objects,
            config: {
                accountDomain: 'company.ezdis.net',
                apiToken: TOKEN,
                pollInterval: 15,
                adaptivePolling: true,
                apiBaseUrl: server.url,
                ...config,
            },
        });
        return adapter;
    }

    const nextPoll = () => adapter.timeouts.at(-1).callback();
    const wait = () => adapter.timeouts.at(-1).seconds;
    const logs = level => adapter.logs.filter(entry => entry.level === level).map(entry => entry.message);
    const common = id => adapter.objects[`ezdis.0.${id}`].common;

    async function waitsAfter(...responses) {
        const waits = [];
        server.responses = [...responses];
        await adapter.onReady();
        waits.push(wait());
        for (let i = 1; i < responses.length; i++) {
            await nextPoll();
            waits.push(wait());
        }
        return waits;
    }

    it('writes the values of the chargers and connectors', async () => {
        create();
        server.responses = [ok([charger()])];
        await adapter.onReady();

        assert.deepEqual(adapter.states, {
            'info.connection': true,
            'chargers.7.status': 'charging',
            'chargers.7.powerKw': 7.36,
            'chargers.7.info.unreach': false,
            'chargers.7.info.lastSeen': '2026-11-10T11:00:00-03:00',
            'chargers.7.info.location': 'Carport',
            'chargers.7.info.vendor': 'KEBA AG',
            'chargers.7.info.model': 'KC-P30',
            'chargers.7.info.firmware': '1.17',
            'chargers.7.energy.totalKwh': 1234.5,
            'chargers.7.energy.meterKwh': 2010,
            'chargers.7.energy.monthKwh': 42.125,
            'chargers.7.energy.lastMonthKwh': 88.2,
            'chargers.7.energy.lastMonth': '2026-10',
            'chargers.7.money.monthCost': 21.06,
            'chargers.7.money.monthCostNet': 17.7,
            'chargers.7.money.monthCollected': 10,
            'chargers.7.money.monthCollectedNet': 8.4,
            'chargers.7.money.monthLeftOut': 'CHF, USD',
            'chargers.7.money.lastMonthCost': 44.1,
            'chargers.7.money.lastMonthCostNet': 37.06,
            'chargers.7.money.lastMonthCollected': 44.1,
            'chargers.7.money.lastMonthCollectedNet': 37.06,
            'chargers.7.money.lastMonthLeftOut': '',
            'chargers.7.connectors.1.status': 'charging',
            'chargers.7.connectors.1.plugged': true,
            'chargers.7.connectors.1.session.startedAt': '2026-11-10T10:00:00-03:00',
            'chargers.7.connectors.1.session.energyKwh': 7.5,
            'chargers.7.connectors.1.session.powerKw': 7.36,
            'chargers.7.connectors.1.session.cost': 3.75,
            'chargers.7.connectors.1.session.billable': true,
            'chargers.7.connectors.1.session.soc': 61,
            'chargers.7.connectors.1.session.holder': 'Olga Muster',
        });
        assert.equal(common('chargers.7').name, 'Garage');
        assert.equal(common('chargers.7.powerKw').unit, 'kW');
        assert.equal(common('chargers.7.money.monthCost').unit, 'EUR');
        assert.equal(server.requests[0].headers['accept-language'], 'de');
    });

    it('writes nothing on 304', async () => {
        create();
        server.responses = [ok([charger()], { suggestedPollSeconds: 120 }), { status: 304 }];
        await adapter.onReady();
        const { writes } = adapter;
        await nextPoll();
        assert.equal(server.requests[1].headers['if-none-match'], '"one"');
        assert.equal(adapter.writes, writes);
        assert.equal(wait(), 120);
    });

    it('keeps unknown values as null', async () => {
        create();
        const offline = charger({
            status: 'offline',
            online: false,
            lastSeenAt: null,
            powerKw: null,
            location: null,
            vendor: null,
            model: null,
            firmware: null,
            energy: { totalKwh: 0, meterKwh: null, monthKwh: 0 },
            connectors: [{ connectorId: 1, status: 'offline', plugged: null, session: null }],
        });
        server.responses = [ok([offline])];
        await adapter.onReady();
        for (const id of ['powerKw', 'info.lastSeen', 'info.location', 'energy.meterKwh', 'connectors.1.plugged']) {
            assert.equal(adapter.states[`chargers.7.${id}`], null, id);
        }
        assert.equal(adapter.states['chargers.7.energy.totalKwh'], 0);
        assert.equal(adapter.states['chargers.7.info.unreach'], true);
    });

    it('clears the charge when it ends', async () => {
        create();
        const free = charger({
            status: 'available',
            connectors: [{ connectorId: 1, status: 'available', plugged: false, session: null }],
        });
        server.responses = [ok([charger()]), ok([free])];
        await adapter.onReady();
        await nextPoll();
        const session = Object.entries(adapter.states).filter(([id]) => id.includes('.session.'));
        assert.equal(session.length, 7);
        assert.deepEqual(
            session.filter(([, value]) => value !== null),
            [],
        );
        assert.equal(adapter.states['chargers.7.connectors.1.plugged'], false);
    });

    it('empties a connector that is missing in the answer', async () => {
        create();
        const second = { connectorId: 2, status: 'available', plugged: false, session: null };
        server.responses = [ok([charger({ connectors: [second] })]), ok([charger()])];
        await adapter.onReady();
        await nextPoll();
        assert.equal(adapter.states['chargers.7.connectors.1.status'], 'charging');
        assert.equal(adapter.states['chargers.7.connectors.2.status'], null);
        assert.equal(adapter.states['chargers.7.connectors.2.plugged'], null);
    });

    it('removes a charger that left the account, also after a restart', async () => {
        create();
        server.responses = [ok([charger(), charger({ id: 71, name: 'Yard' })])];
        await adapter.onReady();

        create({}, adapter.objects);
        server.responses = [ok([charger({ id: 71, name: 'Yard' })])];
        await adapter.onReady();
        const ids = Object.keys(adapter.objects);
        assert.ok(!ids.some(id => /^ezdis\.0\.chargers\.7(\.|$)/.test(id)));
        assert.ok(ids.includes('ezdis.0.chargers.71.connectors.1.session.cost'));
        assert.match(logs('info')[0], /"Garage" is no longer in the account/);
    });

    it('follows a new name and currency and keeps the names the user gave to states', async () => {
        create();
        server.responses = [ok([charger()])];
        await adapter.onReady();
        common('chargers.7.powerKw').name = 'My power';

        create({}, adapter.objects);
        const money = { ...charger().money, currency: 'CHF' };
        server.responses = [ok([charger({ name: 'Garage 2', money })])];
        await adapter.onReady();
        assert.equal(common('chargers.7').name, 'Garage 2');
        assert.equal(common('chargers.7.money.monthCost').unit, 'CHF');
        assert.equal(common('chargers.7.powerKw').name, 'My power');
    });

    it('never asks more often than the server suggests or the user wants', async () => {
        create({ pollInterval: 60 });
        assert.deepEqual(
            await waitsAfter(
                ok([], { suggestedPollSeconds: 15 }),
                ok([], { suggestedPollSeconds: 120 }),
                ok([], { suggestedPollSeconds: 99999 }),
            ),
            [60, 120, 1800],
        );
        create({ adaptivePolling: false });
        assert.deepEqual(await waitsAfter(ok([], { suggestedPollSeconds: 120 })), [15]);
        create({ pollInterval: 1 });
        assert.deepEqual(await waitsAfter(ok([])), [15]);
    });

    it('asks for a new token after 401 and recovers by itself', async () => {
        create();
        const rejected = { status: 401, body: { message: 'x', reason: 'invalid_token' } };
        assert.deepEqual(await waitsAfter(rejected, rejected, ok([])), [900, 900, 15]);
        assert.equal(logs('error').length, 1);
        assert.match(logs('error')[0], /Create a new one in the app/);
        assert.deepEqual(logs('info'), ['Connected to EzDIS again']);
        assert.equal(adapter.states['info.connection'], true);
    });

    it('tells a lost permission from a suspended account', async () => {
        create();
        assert.deepEqual(
            await waitsAfter(
                { status: 403, body: { message: 'x', reason: 'forbidden' } },
                { status: 403, body: { message: 'x' } },
            ),
            [900, 900],
        );
        assert.match(logs('error')[0], /can no longer view the chargers/);
        assert.match(logs('error')[1], /The account is suspended/);
        assert.equal(adapter.states['info.connection'], false);
    });

    it('waits as long as Retry-After says, between the interval and 30 minutes', async () => {
        create();
        const busy = seconds => ({ status: 429, headers: { 'Retry-After': seconds }, body: {} });
        const paused = { status: 503, headers: { 'Retry-After': '600' }, body: {} };
        assert.deepEqual(await waitsAfter(busy('40'), busy('0'), busy('86400'), paused), [40, 15, 1800, 600]);
    });

    it('waits longer after each failure, up to 5 minutes, and starts over', async () => {
        create();
        const down = { status: 503, body: {} };
        assert.deepEqual(
            await waitsAfter(down, down, down, down, down, down, ok([]), down),
            [30, 60, 120, 240, 300, 300, 15, 30],
        );
        assert.equal(logs('warn').length, 2);
    });

    it('treats an unreachable server as an outage and keeps the last values', async () => {
        create();
        server.responses = [ok([charger()])];
        await adapter.onReady();
        await server.stop();
        await nextPoll();
        assert.equal(wait(), 30);
        assert.match(logs('warn')[0], /EzDIS cannot be reached \(ECONN/);
        assert.equal(adapter.states['info.connection'], false);
        assert.equal(adapter.states['chargers.7.energy.totalKwh'], 1234.5);
        await server.start();
    });

    it('asks for the full answer again when the last one could not be written', async () => {
        create();
        server.responses = [ok([charger({ money: null })]), ok([charger()])];
        await adapter.onReady();
        assert.match(logs('error')[0], /could not be processed/);
        await nextPoll();
        assert.equal(server.requests[1].headers['if-none-match'], undefined);
        assert.equal(adapter.states['info.connection'], true);
    });

    it('does not send anything without a complete configuration', async () => {
        create({ apiToken: '' });
        await adapter.onReady();
        assert.equal(server.requests.length, 0);
        assert.equal(adapter.timeouts.length, 0);
        assert.match(logs('error')[0], /Enter the API token/);
    });

    it('clears the timer on unload', async () => {
        create();
        server.responses = [ok([])];
        await adapter.onReady();
        await new Promise(resolve => adapter.onUnload(() => resolve(undefined)));
        assert.equal(adapter.timeouts.at(-1).cleared, true);
        assert.equal(adapter.states['info.connection'], false);
    });

    it('cancels a running request on unload', async () => {
        create();
        server.responses = [{ hang: true }];
        const ready = adapter.onReady();
        while (!server.requests.length) {
            await new Promise(resolve => setTimeout(resolve, 5));
        }
        await new Promise(resolve => adapter.onUnload(() => resolve(undefined)));
        await ready;
        assert.equal(adapter.timeouts.length, 0);
        assert.deepEqual(adapter.logs, []);
        while (!server.closedByClient) {
            await new Promise(resolve => setTimeout(resolve, 5));
        }
    });
});
