// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {suite, test} from 'node:test';

import {CORE_SCHEMA, YAML11_SCHEMA, load, realMapTag, timestampTag} from 'js-yaml';
import {parse} from 'yaml';

import {main} from './inspect-samples.js';

/**
 * @param {string} url
 * @param {"core" | "yaml-1.1"} schema
 */
function parseYaml(url, schema) {
    return /** @type {unknown} */ (parse(
        readFileSync(new URL(url, import.meta.url), 'utf8'),
        /* Timestamps aren't in the core schema, but the samples include dates */
        {mapAsMap: true, schema, customTags: ['timestamp']}
    ));
}

const JS_YAML_SCHEMAS = {
    'yaml-1.1': YAML11_SCHEMA.withTags(realMapTag),
    'core': CORE_SCHEMA.withTags(realMapTag, timestampTag),
};

/**
 * @param {string} url
 * @param {"core" | "yaml-1.1"} schema
 */
function parseJsYaml(url, schema) {
    return load(readFileSync(new URL(url, import.meta.url), 'utf8'), {schema: JS_YAML_SCHEMAS[schema]});
}

for (const [parserName, parseFunc] of Object.entries({
    'yaml': parseYaml,
    'js-yaml': parseJsYaml,
})) {
    void suite(parserName, () => {
        for (const schema of /** @type {const} */ (['core', 'yaml-1.1'])) {
            void suite(schema, () => {
                for (const indent of [1, 2, 3, 4]) {
                    void test(`inspect-indent-${indent}.yaml`, () => {
                        const doc = parseFunc(`./snapshots/inspect-indent-${indent}.yaml`, schema);

                        assert.ok(doc instanceof Map);

                        const objects = /** @type {unknown} */ (doc.get('objects'));
                        const builtins = /** @type {unknown} */ (doc.get('builtins'));

                        assert.ok(objects instanceof Map);
                        assert.ok(builtins instanceof Map);

                        const cycle = /** @type {unknown} */ (objects.get('cycle'));

                        assert.ok(cycle instanceof Map);
                        assert.strictEqual(objects.get('sharedFirst'), objects.get('sharedSecond'));
                        assert.strictEqual(cycle.get('self'), cycle);
                        assert.deepStrictEqual(builtins.get('date'), main.builtins.date);
                        assert.strictEqual(builtins.get('sharedDate'), builtins.get('sharedDateAgain'));
                    });
                }
            });
        }
    });
}
