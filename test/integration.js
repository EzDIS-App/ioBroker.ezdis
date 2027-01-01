const assert = require('node:assert/strict');
const path = require('node:path');
const { tests } = require('@iobroker/testing');
const { MockServer, charger, ok } = require('./mockServer');

tests.integration(path.join(__dirname, '..'), {
    defineAdditionalTests({ suite }) {
        suite('with an account', getHarness => {
            const server = new MockServer();

            before(() => server.start());
            after(() => server.stop());

            it('creates the states of a charger and removes them when it leaves the account', async function () {
                this.timeout(60_000);
                const harness = getHarness();
                const free = { connectorId: 2, status: 'available', plugged: false, session: null };
                server.responses = [ok([charger({ connectors: [...charger().connectors, free] })]), ok([])];

                await harness.changeAdapterConfig('ezdis', {
                    native: {
                        accountDomain: 'company.ezdis.net',
                        apiToken: '1|secret',
                        apiBaseUrl: server.url,
                    },
                });
                await harness.startAdapterAndWait(true);

                assert.equal(server.requests[0].headers.authorization, 'Bearer 1|secret');
                const value = async id => (await harness.states.getStateAsync(`ezdis.0.${id}`))?.val;
                assert.equal(await value('chargers.7.energy.totalKwh'), 1234.5);
                assert.equal(await value('chargers.7.connectors.1.session.holder'), 'Olga Muster');
                assert.equal(await value('chargers.7.connectors.2.session.cost'), null);
                const object = await harness.objects.getObjectAsync('ezdis.0.chargers.7.energy.totalKwh');
                assert.equal(object.common.name.de, 'Gesamtenergie');

                const left = async () => [
                    ...(await harness.objects.getKeys('ezdis.0.chargers.*')),
                    ...(await harness.states.getKeys('ezdis.0.chargers.*')),
                ];
                while ((await left()).length > 0) {
                    await new Promise(resolve => setTimeout(resolve, 500));
                }
                assert.deepEqual(harness.getLogs('warn'), []);
                assert.deepEqual(harness.getLogs('error'), []);
            });
        });
    },
});
