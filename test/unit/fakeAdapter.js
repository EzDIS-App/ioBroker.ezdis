'use strict';

const { EventEmitter } = require('node:events');

/** Keeps objects, states, timers and log lines in memory. */
class FakeAdapter extends EventEmitter {
    constructor(options) {
        super();
        this.namespace = `${options.name}.0`;
        this.config = options.config;
        this.objects = options.objects ?? {};
        this.states = {};
        this.writes = 0;
        this.timer = undefined;
        this.timeouts = [];
        this.logs = [];
        const log = level => message => this.logs.push({ level, message });
        this.log = { debug: log('debug'), info: log('info'), warn: log('warn'), error: log('error') };
    }

    async getAdapterObjectsAsync() {
        return structuredClone(this.objects);
    }

    async getForeignObjectAsync() {
        return { common: { language: 'de' } };
    }

    async setObjectNotExistsAsync(id, object) {
        this.objects[`${this.namespace}.${id}`] ??= structuredClone(object);
    }

    async extendObjectAsync(id, object) {
        Object.assign(this.objects[`${this.namespace}.${id}`].common, object.common);
    }

    async delObjectAsync(fullId) {
        for (const id of Object.keys(this.objects)) {
            if (id === fullId || id.startsWith(`${fullId}.`)) {
                delete this.objects[id];
                delete this.states[id.slice(this.namespace.length + 1)];
            }
        }
    }

    async setStateChangedAsync(id, { val, ack }) {
        if (!ack) {
            throw new Error(`${id} written without ack`);
        }
        if (this.states[id] !== val) {
            this.states[id] = val;
            this.writes++;
        }
    }

    setTimeout(callback, ms) {
        this.timeouts.push({ callback, seconds: ms / 1000 });
        return this.timeouts.length;
    }

    clearTimeout(id) {
        if (id) {
            this.timeouts[id - 1].cleared = true;
        }
    }
}

const I18n = {
    init: async () => ({ getTranslatedObject: (key, ...args) => ({ en: key.replace('%s', args[0]) }) }),
};

module.exports = { Adapter: FakeAdapter, I18n };
