'use strict';

const LIVE_PATH = '/api/integrations/ev-chargers/live';
const REQUEST_TIMEOUT_MS = 20_000;

class ApiError extends Error {
    /**
     * @param {'token' | 'permission' | 'suspended' | 'account' | 'service'} kind - What is wrong
     * @param {string} message - Text for the log
     * @param {number} [retryAfter] - Seconds the server asked to wait
     */
    constructor(kind, message, retryAfter) {
        super(message);
        this.kind = kind;
        this.retryAfter = retryAfter;
    }
}

/**
 * "https://Company.ezdis.net/evChargers" becomes "company.ezdis.net".
 *
 * @param {string} value - Address as typed by the user
 */
function normalizeAccount(value) {
    return value
        .trim()
        .toLowerCase()
        .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
        .replace(/[/?#].*$/, '')
        .replace(/\.$/, '');
}

/**
 * @param {string} account - Normalized account address
 * @param {string} token - API token
 * @param {string} baseUrl - Own API URL, empty for the default
 * @returns {string | null} What the user has to correct, or null
 */
function findConfigProblem(account, token, baseUrl) {
    if (!/^[a-z0-9.-]+$/.test(account)) {
        return 'Enter the account address in the instance settings, for example company.ezdis.net';
    }
    // fetch() quotes an invalid header value in its error message, and the token would end up in the log.
    if (!/^[\x21-\x7e]+$/.test(token)) {
        return 'Enter the API token in the instance settings, without spaces or line breaks';
    }
    if (baseUrl) {
        const url = URL.canParse(baseUrl) ? new URL(baseUrl) : null;
        const local = url?.hostname === 'localhost' || url?.hostname === '127.0.0.1';
        if (!url || url.username || !(url.protocol === 'https:' || (url.protocol === 'http:' && local))) {
            return 'The API URL must start with https:// (http:// only works with localhost and 127.0.0.1)';
        }
    }
    return null;
}

/**
 * @param {string} account - Normalized account address
 * @returns {string[]} Where the API answers; the second one is for when the first one does not serve it
 */
function defaultUrls(account) {
    const site = account.endsWith('ezgym.net') ? 'https://www.ezgym.net' : 'https://www.ezdis.net';
    return /^[a-z0-9-]+\.(ezdis|ezgym)\.net$/.test(account) ? [`https://${account}`, site] : [site];
}

/**
 * @param {string | null} value - Retry-After header, in seconds or as an HTTP date
 * @returns {number | undefined} Seconds
 */
function parseRetryAfter(value) {
    if (!value) {
        return undefined;
    }
    const seconds = /^\d+$/.test(value) ? Number(value) : (Date.parse(value) - Date.now()) / 1000;
    return Number.isNaN(seconds) ? undefined : Math.max(0, seconds);
}

function parseJson(text) {
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

class EzdisApi {
    /**
     * @param {object} options - Connection data
     * @param {string} options.account - Normalized account address
     * @param {string} options.token - API token
     * @param {string} [options.baseUrl] - Own API URL
     * @param {string} [options.language] - Language of the texts in the answer
     */
    constructor({ account, token, baseUrl, language }) {
        this.urls = baseUrl ? [baseUrl.replace(/\/+$/, '')] : defaultUrls(account);
        this.headers = {
            Accept: 'application/json',
            'Accept-Language': language || 'en',
            Authorization: `Bearer ${token}`,
            'tenant-domain': account,
        };
    }

    /**
     * @param {string | null} etag - ETag of the last answer
     * @param {AbortSignal} signal - Cancels the request
     * @returns {Promise<{ etag: string | null, data: any } | null>} null when nothing changed
     */
    async getLive(etag, signal) {
        let response = await this.request(etag, signal);
        if (this.urls.length > 1 && (response.status === 404 || (response.status === 200 && response.isHtml))) {
            this.urls.shift();
            response = await this.request(etag, signal);
        }

        const { status, headers, text } = response;
        if (status === 304) {
            return null;
        }
        const body = parseJson(text);
        if (status === 200 && Array.isArray(body?.chargers)) {
            return { etag: headers.get('etag'), data: body };
        }
        if (status === 200) {
            throw new ApiError('service', 'unexpected answer');
        }
        if (status === 401) {
            throw new ApiError('token', 'HTTP 401');
        }
        if (status === 403) {
            throw new ApiError(body?.reason === 'forbidden' ? 'permission' : 'suspended', 'HTTP 403');
        }
        if (status === 404) {
            throw new ApiError('account', 'HTTP 404');
        }
        throw new ApiError('service', `HTTP ${status}`, parseRetryAfter(headers.get('retry-after')));
    }

    async request(etag, signal) {
        try {
            const response = await fetch(this.urls[0] + LIVE_PATH, {
                headers: etag ? { ...this.headers, 'If-None-Match': etag } : this.headers,
                signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
            });
            return {
                status: response.status,
                headers: response.headers,
                isHtml: response.headers.get('content-type')?.includes('html'),
                text: await response.text(),
            };
        } catch (error) {
            throw new ApiError('service', error.cause?.code || error.cause?.message || error.message);
        }
    }
}

module.exports = { ApiError, EzdisApi, defaultUrls, findConfigProblem, normalizeAccount, parseRetryAfter };
