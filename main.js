'use strict';

const path = require('node:path');
const utils = require('@iobroker/adapter-core');
const { ApiError, EzdisApi, findConfigProblem, normalizeAccount } = require('./lib/api');
const { CHARGER_STATES, CONNECTOR_STATES } = require('./lib/states');

// Seconds
const MIN_INTERVAL = 15;
const MAX_INTERVAL = 1800;
const MAX_BACKOFF = 300;
const SLOW_RETRY = 900;

const TOKEN_PLACE = 'EV Chargers > General settings > Home Assistant';
const PROBLEMS = {
    token: `The token is not valid or was revoked. Create a new one in the app (${TOKEN_PLACE}) and enter it in the instance settings`,
    permission:
        'The user who created the token can no longer view the chargers. Give the permission back to that user or enter the token of another one',
    suspended: 'The account is suspended. The token does not need to be changed',
    account: 'There is no account with this address. Enter the address you open the app with',
    service: 'EzDIS cannot be reached',
};

class Ezdis extends utils.Adapter {
    /**
     * @param {Partial<utils.AdapterOptions>} [options] - Adapter options
     */
    constructor(options) {
        super({ ...options, name: 'ezdis' });
        this.on('ready', this.onReady.bind(this));
        this.on('unload', this.onUnload.bind(this));

        this.abort = new AbortController();
        /** @type {string | null} */
        this.etag = null;
        this.interval = MIN_INTERVAL;
        this.pollDelay = MIN_INTERVAL;
        this.failures = 0;
        this.lastProblem = '';
        /** @type {Record<string, any>} */
        this.knownObjects = {};
        /** @type {any} */
        this.i18n = null;
        /** @type {any} */
        this.api = null;
        /** @type {any} */
        this.timer = null;
    }

    async onReady() {
        await this.setConnected(false);

        const account = normalizeAccount(this.config.accountDomain);
        const token = this.config.apiToken.trim();
        const baseUrl = this.config.apiBaseUrl.trim();
        const problem = findConfigProblem(account, token, baseUrl);
        if (problem) {
            this.log.error(problem);
            return;
        }

        const interval = Number(this.config.pollInterval) || MIN_INTERVAL;
        this.interval = Math.min(Math.max(interval, MIN_INTERVAL), MAX_INTERVAL);
        this.pollDelay = this.interval;
        this.i18n = await utils.I18n.init(path.join(__dirname, 'admin'), this);
        this.knownObjects = await this.getAdapterObjectsAsync();
        const systemConfig = await this.getForeignObjectAsync('system.config');
        this.api = new EzdisApi({ account, token, baseUrl, language: systemConfig?.common.language });
        await this.poll();
    }

    async poll() {
        let wait;
        try {
            const live = await this.api.getLive(this.etag, this.abort.signal);
            if (live) {
                await this.update(live.data);
                this.etag = live.etag;
                this.pollDelay = this.intervalFor(live.data.suggestedPollSeconds);
            }
            this.abort.signal.throwIfAborted();
            await this.setConnected(true);
            if (this.lastProblem) {
                this.log.info('Connected to EzDIS again');
            }
            this.failures = 0;
            this.lastProblem = '';
            wait = this.pollDelay;
        } catch (error) {
            if (this.abort.signal.aborted) {
                return;
            }
            this.failures++;
            wait = this.retryDelay(error);
            this.logProblem(error, wait);
            await this.setConnected(false);
        }
        this.timer = this.setTimeout(() => this.poll(), wait * 1000);
    }

    intervalFor(suggested) {
        if (!this.config.adaptivePolling || !(suggested > 0)) {
            return this.interval;
        }
        return Math.max(this.interval, Math.min(suggested, MAX_INTERVAL));
    }

    retryDelay(error) {
        if (error.retryAfter !== undefined) {
            return Math.min(Math.max(error.retryAfter, this.interval), MAX_INTERVAL);
        }
        if (error instanceof ApiError && error.kind !== 'service') {
            return Math.max(SLOW_RETRY, this.interval);
        }
        return Math.max(this.pollDelay, Math.min(this.interval * 2 ** this.failures, MAX_BACKOFF));
    }

    logProblem(error, wait) {
        const problem =
            error instanceof ApiError
                ? `${PROBLEMS[error.kind]} (${error.message})`
                : `The answer could not be processed: ${error.stack}`;
        const line = `${problem}. Next attempt in ${Math.round(wait)} s`;
        if (problem === this.lastProblem) {
            this.log.debug(line);
        } else if (error.kind === 'service') {
            this.log.warn(line);
        } else {
            this.log.error(line);
        }
        this.lastProblem = problem;
    }

    async update(data) {
        await this.ensureObject('chargers', 'folder', { name: this.i18n.getTranslatedObject('Chargers') });
        for (const charger of data.chargers) {
            await this.updateCharger(charger);
        }

        const current = data.chargers.map(charger => `${this.namespace}.chargers.${charger.id}`);
        for (const [id, object] of Object.entries(this.knownObjects)) {
            if (object.type === 'device' && !current.includes(id)) {
                this.log.info(`Charger "${object.common.name}" is no longer in the account, removing its objects`);
                await this.delObjectAsync(id, { recursive: true });
                for (const known of Object.keys(this.knownObjects)) {
                    if (known === id || known.startsWith(`${id}.`)) {
                        delete this.knownObjects[known];
                    }
                }
            }
        }
    }

    async updateCharger(charger) {
        const id = `chargers.${charger.id}`;
        await this.ensureObject(id, 'device', { name: charger.name });
        await this.ensureObject(`${id}.info`, 'channel', { name: this.i18n.getTranslatedObject('Information') });
        await this.ensureObject(`${id}.energy`, 'channel', { name: this.i18n.getTranslatedObject('Energy') });
        await this.ensureObject(`${id}.money`, 'channel', { name: this.i18n.getTranslatedObject('Money') });
        for (const definition of CHARGER_STATES) {
            await this.writeState(id, definition, charger, charger);
        }

        await this.ensureObject(`${id}.connectors`, 'folder', { name: this.i18n.getTranslatedObject('Connectors') });
        for (const connector of charger.connectors) {
            await this.updateConnector(`${id}.connectors.${connector.connectorId}`, connector, charger);
        }
        // A connector without a reported status is only in the answer while it has a charge.
        const prefix = `${this.namespace}.${id}.connectors.`;
        for (const known of Object.keys(this.knownObjects)) {
            const number = known.startsWith(prefix) ? known.slice(prefix.length) : '';
            if (/^\d+$/.test(number) && !charger.connectors.some(c => c.connectorId === Number(number))) {
                await this.updateConnector(`${id}.connectors.${number}`, {}, charger);
            }
        }
    }

    async updateConnector(id, connector, charger) {
        const name = this.i18n.getTranslatedObject('Connector %s', id.split('.').pop());
        await this.ensureObject(id, 'channel', { name });
        await this.ensureObject(`${id}.session`, 'channel', {
            name: this.i18n.getTranslatedObject('Charge in progress'),
        });
        for (const definition of CONNECTOR_STATES) {
            await this.writeState(id, definition, connector, charger);
        }
    }

    async writeState(parent, definition, item, charger) {
        this.abort.signal.throwIfAborted();
        const id = `${parent}.${definition.id}`;
        const unit = definition.unit ?? definition.currency?.(item, charger);
        await this.ensureObject(id, 'state', {
            name: this.i18n.getTranslatedObject(definition.name),
            type: definition.type,
            role: definition.role,
            read: true,
            write: false,
            ...(unit && { unit }),
            ...(definition.values && { states: Object.fromEntries(definition.values.map(value => [value, value])) }),
        });
        await this.setStateChangedAsync(id, { val: definition.value(item) ?? null, ack: true });
    }

    /**
     * Creates the object once. Later only the currency of an amount and the name of a charger follow the account.
     *
     * @param {string} id - Id without the namespace
     * @param {'folder' | 'device' | 'channel' | 'state'} type - Object type
     * @param {any} common - Common part of the object
     */
    async ensureObject(id, type, common) {
        const fullId = `${this.namespace}.${id}`;
        const known = this.knownObjects[fullId];
        if (!known) {
            await this.setObjectNotExistsAsync(id, { type, common, native: {} });
        } else if (known.common.unit !== common.unit) {
            await this.extendObjectAsync(id, { common: { unit: common.unit } });
        } else if (type === 'device' && known.common.name !== common.name) {
            await this.extendObjectAsync(id, { common: { name: common.name } });
        } else {
            return;
        }
        this.knownObjects[fullId] = { type, common };
    }

    async setConnected(connected) {
        await this.setStateChangedAsync('info.connection', { val: connected, ack: true });
    }

    /**
     * @param {() => void} callback - Has to be called in every case
     */
    onUnload(callback) {
        this.abort.abort();
        this.clearTimeout(this.timer);
        this.setConnected(false).then(
            () => callback(),
            () => callback(),
        );
    }
}

if (require.main !== module) {
    module.exports = options => new Ezdis(options);
} else {
    new Ezdis();
}
