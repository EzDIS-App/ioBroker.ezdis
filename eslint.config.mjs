import config from '@iobroker/eslint-config';

export default [
    ...config,
    {
        ignores: ['*.config.mjs', 'test/**/*.js', '**/adapter-config.d.ts'],
    },
    {
        rules: {
            'jsdoc/require-jsdoc': 'off',
            'jsdoc/check-tag-names': 'off',
            'jsdoc/reject-any-type': 'off',
        },
    },
];
