'use strict';

const assert = require('node:assert/strict');
const { EzdisApi, defaultUrls, findConfigProblem, normalizeAccount, parseRetryAfter } = require('../../lib/api');
const { MockServer, charger, ok } = require('../mockServer');

describe('account address and configuration', () => {
    it('takes the account from whatever was pasted', () => {
        assert.equal(normalizeAccount(' https://Company.EzDIS.net/evChargers?tab=1 '), 'company.ezdis.net');
        assert.equal(normalizeAccount('company.ezdis.net.'), 'company.ezdis.net');
    });

    it('uses the account subdomain first and the main site for custom domains', () => {
        assert.deepEqual(defaultUrls('company.ezdis.net'), ['https://company.ezdis.net', 'https://www.ezdis.net']);
        assert.deepEqual(defaultUrls('gym.ezgym.net'), ['https://gym.ezgym.net', 'https://www.ezgym.net']);
        assert.deepEqual(defaultUrls('charge.example.com'), ['https://www.ezdis.net']);
        assert.deepEqual(defaultUrls('ezdis.net.example.com'), ['https://www.ezdis.net']);
    });

    it('accepts plain http only for this computer', () => {
        const problem = url => findConfigProblem('company.ezdis.net', '1|abc', url) ?? '';
        assert.equal(problem(''), '');
        assert.equal(problem('https://api.example.com'), '');
        assert.equal(problem('http://localhost:8080'), '');
        assert.equal(problem('http://127.0.0.1'), '');
        for (const url of [
            'http://192.168.1.5',
            'http://localhost.example.com',
            'ftp://localhost',
            'api.example.com',
        ]) {
            assert.match(problem(url), /https:/, url);
        }
    });

    it('asks for missing or broken values without repeating the token', () => {
        assert.match(String(findConfigProblem('', '1|abc', '')), /account address/);
        assert.match(String(findConfigProblem('company.ezdis.net', '', '')), /API token/);
        const problem = String(findConfigProblem('company.ezdis.net', '1|secret\nsecret', ''));
        assert.match(problem, /API token/);
        assert.doesNotMatch(problem, /secret/);
    });

    it('reads Retry-After in seconds and as a date', () => {
        assert.equal(parseRetryAfter('600'), 600);
        assert.equal(parseRetryAfter(null), undefined);
        assert.equal(parseRetryAfter('soon'), undefined);
        assert.equal(parseRetryAfter('Wed, 21 Oct 2015 07:28:00 GMT'), 0);
        const seconds = Number(parseRetryAfter(new Date(Date.now() + 60_000).toUTCString()));
        assert.ok(seconds > 57 && seconds <= 60, String(seconds));
    });
});

describe('request', () => {
    const signal = new AbortController().signal;
    let first;
    let second;
    let api;

    beforeEach(async () => {
        first = new MockServer();
        second = new MockServer();
        await Promise.all([first.start(), second.start()]);
        api = new EzdisApi({ account: 'company.ezdis.net', token: '1|secret', language: 'de' });
        api.urls = [first.url, second.url];
    });

    afterEach(() => Promise.all([first.stop(), second.stop()]));

    it('sends the token, the account, the language and the ETag', async () => {
        first.responses = [ok([charger()]), { status: 304 }];
        const live = await api.getLive(null, signal);
        assert.equal(live?.etag, '"one"');
        assert.equal(live?.data.chargers[0].name, 'Garage');
        assert.equal(await api.getLive('"one"', signal), null);

        const [initial, repeated] = first.requests;
        assert.equal(initial.url, '/api/integrations/ev-chargers/live');
        assert.equal(initial.headers.authorization, 'Bearer 1|secret');
        assert.equal(initial.headers['tenant-domain'], 'company.ezdis.net');
        assert.equal(initial.headers['accept-language'], 'de');
        assert.equal(initial.headers['if-none-match'], undefined);
        assert.equal(repeated.headers['if-none-match'], '"one"');
    });

    for (const [name, response] of [
        ['404', { status: 404, body: { message: 'Not found' } }],
        ['HTML', { status: 200, body: '<html></html>' }],
    ]) {
        it(`moves to the main site after ${name} and stays there`, async () => {
            first.responses = [response];
            second.responses = [ok([])];
            await api.getLive(null, signal);
            await api.getLive(null, signal);
            assert.equal(first.requests.length, 1);
            assert.equal(second.requests.length, 2);
            assert.equal(second.requests[0].headers['tenant-domain'], 'company.ezdis.net');
        });
    }

    it('does not change site after an HTML error page', async () => {
        first.responses = [{ status: 502, body: '<html></html>' }, ok([])];
        await assert.rejects(api.getLive(null, signal), { kind: 'service', message: 'HTTP 502' });
        await api.getLive(null, signal);
        assert.equal(first.requests.length, 2);
        assert.equal(second.requests.length, 0);
    });

    it('reports an unknown account when the main site answers 404 too', async () => {
        first.responses = [{ status: 404, body: {} }];
        second.responses = [{ status: 404, body: {} }];
        await assert.rejects(api.getLive(null, signal), { kind: 'account' });
        assert.equal(second.requests.length, 1);
    });

    it('does not accept an answer without chargers', async () => {
        first.responses = [{ status: 200, body: { message: 'hello' } }];
        await assert.rejects(api.getLive(null, signal), { kind: 'service', message: 'unexpected answer' });
    });
});
