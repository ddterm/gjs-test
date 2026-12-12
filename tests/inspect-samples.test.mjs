// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

import {readFileSync} from 'node:fs';
import {suite, test} from 'node:test';

import {CORE_SCHEMA, YAML11_SCHEMA, load, realMapTag} from 'js-yaml';
import {parse} from 'yaml';

/**
 * @param {string} url
 * @param {"core" | "yaml-1.1"} schema
 */
function parseYaml(url, schema) {
    return /** @type {unknown} */ (parse(
        readFileSync(new URL(url, import.meta.url), 'utf8'),
        {mapAsMap: true, schema}
    ));
}

const JS_YAML_SCHEMAS = {
    'yaml-1.1': YAML11_SCHEMA.withTags(realMapTag),
    'core': CORE_SCHEMA.withTags(realMapTag),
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
                        parseFunc(`./snapshots/inspect-indent-${indent}.yaml`, schema);
                    });
                }
            });
        }
    });
}
