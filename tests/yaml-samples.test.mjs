// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {suite, test} from 'node:test';

import {
    CORE_SCHEMA, YAML11_SCHEMA, defineScalarTag, intCoreTag, intYaml11Tag, load, realMapTag,
} from 'js-yaml';

import {parse} from 'yaml';

import {longKeys, root} from './yaml-samples.js';

const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/** @param {bigint} value */
function fromBigInt(value) {
    return value >= MIN_SAFE && value <= MAX_SAFE ? Number(value) : value;
}

/** @param {typeof intCoreTag} intTag */
function bigIntTag(intTag) {
    return defineScalarTag(intTag.tagName, {
        ...intTag,
        resolve: (source, isExplicit, tagName) => {
            try {
                // BigInt() doesn't accept all YAML number formats.
                // Not entirely correct, but good enough for tests.
                return fromBigInt(BigInt(source));
            } catch {
                return intTag.resolve(source, isExplicit, tagName);
            }
        },
    });
}

const ALLOWED_CHARS_RE =
    /^[\t\n\r\x20-\x7e\xa0-\ud7ff\ue000-\ufefe\uff00-\ufffd\u{10000}-\u{10ffff}]*$/u;

/**
 * @param {string} url
 */
function read(url) {
    const source = readFileSync(new URL(url, import.meta.url), 'utf8');

    assert.match(source, ALLOWED_CHARS_RE);

    return source;
}

/**
 * @param {string} url
 * @param {"core" | "yaml-1.1"} schema
 */
function parseYaml(url, schema) {
    return /** @type {unknown} */ (parse(
        read(url),
        (_key, value) => typeof value === 'bigint' ? fromBigInt(value) : value,
        {mapAsMap: true, intAsBigInt: true, schema}
    ));
}

const JS_YAML_SCHEMAS = {
    'yaml-1.1': YAML11_SCHEMA.withTags(bigIntTag(intYaml11Tag), realMapTag),
    'core': CORE_SCHEMA.withTags(bigIntTag(intCoreTag), realMapTag),
};

/**
 * @param {string} url
 * @param {"core" | "yaml-1.1"} schema
 */
function parseJsYaml(url, schema) {
    return load(read(url), {schema: JS_YAML_SCHEMAS[schema]});
}

for (const [parserName, parseFunc] of Object.entries({
    'yaml': parseYaml,
    'js-yaml': parseJsYaml,
})) {
    void suite(parserName, () => {
        for (const schema of /** @type {const} */ (['core', 'yaml-1.1'])) {
            void suite(schema, () => {
                void test('yaml.yaml', () => {
                    assert.deepStrictEqual(
                        parseFunc('./snapshots/yaml.yaml', schema),
                        root
                    );
                });

                void test('yaml-indent-1.yaml', () => {
                    assert.deepStrictEqual(
                        parseFunc('./snapshots/yaml-indent-1.yaml', schema),
                        root
                    );
                });

                void test('yaml-indent-4.yaml', () => {
                    assert.deepStrictEqual(
                        parseFunc('./snapshots/yaml-indent-4.yaml', schema),
                        root
                    );
                });

                void test('long-key.yaml', () => {
                    assert.deepStrictEqual(
                        parseFunc('./snapshots/long-key.yaml', schema),
                        longKeys
                    );
                });
            });
        }
    });
}
