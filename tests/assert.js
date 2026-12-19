#!/usr/bin/env -S gjs -m

// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

import Gio from 'gi://Gio';

import {hasProperties, is, SnapshotDirectory} from '../assert.js';
import {AnchorTable, inspect, inspectKeys, NodeCache, ObjectRepr} from '../inspect.js';
import {Suite} from '../runner.js';

/** @import {MatchResult, Matcher} from '../assert.js' */
/** @import {PropertyEnumerator} from '../inspect.js' */

const app = new Gio.Application();
const snapshot = SnapshotDirectory.fromModuleUrl(import.meta.url, './snapshots/');

snapshot.connectApplication(app);

/**
 * @param {unknown} actual
 * @param {Matcher} matcher
 * @param {PropertyEnumerator} [propertyEnumerator]
 * @returns {MatchResult}
 */
function runMatcher(actual, matcher, propertyEnumerator = inspectKeys) {
    return matcher(actual, {
        cache: new NodeCache(),
        anchors: new AnchorTable(),
        propertyEnumerator,
    });
}

/**
 * @param {MatchResult} result
 * @returns {string}
 */
function formatResult(result) {
    const options = {
        cache: new NodeCache(),
        anchors: new AnchorTable(),
        propertyEnumerator: inspectKeys,
    };
    const node = new ObjectRepr(options);

    node.setProperty('ok', result.ok);

    if (result.message !== undefined)
        node.setProperty('message', result.message);

    node.setPropertyRaw('expected', result.expected);
    node.setPropertyRaw('actual', result.actual);

    return `${node.toYaml()}\n`;
}

void new Suite('assert', suite => {
    suite.test('hasProperties passing result snapshot', ({assertThat}) => {
        const result = runMatcher(
            {propA: 'a', propB: 'b', extra: 'kept'},
            hasProperties({propA: is('a'), propB: is('b')})
        );

        assertThat(result.ok, is(true));
        assertThat('message' in result, is(false));
        assertThat(formatResult(result), snapshot.matches('./has-properties-pass.yaml'));
    });

    suite.test('hasProperties failing result snapshot', ({assertThat}) => {
        const result = runMatcher(
            {extra: 42, propA: 'x', propB: 'b'},
            hasProperties({propA: is('a'), propB: is('b')})
        );

        assertThat(result.ok, is(false));
        assertThat(result.message?.includes('propA') ?? false, is(true));
        assertThat(result.message?.includes('propB') ?? false, is(false));
        assertThat(formatResult(result), snapshot.matches('./has-properties-fail.yaml'));
    });

    suite.test('hasProperties nested result snapshot', ({assertThat}) => {
        const result = runMatcher(
            {
                nested: {matched: 1, wrong: 2, other: 3},
                ok: 'yes',
                ignored: true,
            },
            hasProperties({
                nested: hasProperties({matched: is(1), wrong: is(99)}),
                ok: is('yes'),
            })
        );

        assertThat(formatResult(result), snapshot.matches('./has-properties-nested.yaml'));
    });

    suite.test('hasProperties property enumerator snapshot', ({assertThat}) => {
        /**
         * @param {object} object - The object.
         * @returns {Generator<PropertyKey>} The property keys.
         */
        function * reorderedProperties(object) {
            yield 'delta';
            yield 'gamma';
            yield 'propA';
            yield 'beta';
            yield* inspectKeys(object);
        }
        const result = runMatcher(
            {alpha: 1, beta: 2, gamma: 3, delta: 4, propA: 'a'},
            hasProperties({propA: is('a')}),
            reorderedProperties
        );

        assertThat(formatResult(result), snapshot.matches('./has-properties-enumerator.yaml'));
    });

    suite.test('hasProperties non-object result snapshot', ({assertThat}) => {
        const result = runMatcher(
            null,
            hasProperties({propA: is('a'), propB: is('b')})
        );

        assertThat(formatResult(result), snapshot.matches('./has-properties-non-object.yaml'));
    });

    suite.test('hasProperties actual matches inspect()', ({assertThat}) => {
        const plain = {propA: 'a', propB: 'b'};
        const plainResult = runMatcher(
            plain,
            hasProperties({propA: is('a'), propB: is('b')})
        );

        assertThat(plainResult.actual.toYaml(), is(inspect(plain).toYaml()));

        const withConstructor = {constructor: {name: 'Fake'}, propA: 'a', propB: 'b'};

        /**
         * @param {object} object - The object.
         * @returns {Generator<PropertyKey>} The property keys.
         */
        function * propertiesWithConstructor(object) {
            if (object === withConstructor)
                yield 'constructor';

            yield* inspectKeys(object);
        }

        const constructorResult = runMatcher(
            withConstructor,
            hasProperties({propA: is('a'), propB: is('b')}),
            propertiesWithConstructor
        );

        assertThat(
            constructorResult.actual.toYaml(),
            is(inspect(withConstructor, {
                propertyEnumerator: propertiesWithConstructor,
            }).toYaml())
        );
    });
}).runApplication(app);
