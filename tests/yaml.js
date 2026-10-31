#!/usr/bin/env -S gjs -m

// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

import Gio from 'gi://Gio';

import {assertThat, SnapshotDirectory} from '../assert.js';
import {Suite} from '../runner.js';
import {Mapping, Scalar, Sequence} from '../yaml.js';

/** @import {Node, NodeOptions} from '../yaml.js' */

import * as samples from './yaml-samples.js';

const app = new Gio.Application();
const snapshot = SnapshotDirectory.fromModuleUrl(import.meta.url, './snapshots/');

snapshot.connectApplication(app);

/**
 * Converts plain values into nodes. Shared values are converted to a single
 * shared node. Each instance starts with an empty cache, so tests do not
 * affect each other.
 */
class NodeFactory {
    /** @type {Map<unknown, Node>} */
    #nodeCache = new Map();

    /**
     * @param {unknown} value - The value to convert.
     * @param {NodeOptions} [options] - Common node properties.
     * @returns {Node} The node.
     */
    toNode(value, options = {}) {
        let node = this.#nodeCache.get(value);

        if (node)
            return node;

        if (value instanceof Map) {
            const map = new Mapping([], options);

            this.#nodeCache.set(value, map);

            for (const [k, v] of value.entries())
                map.entries.set(this.toNode(k), this.toNode(v));

            return map;
        }

        if (Array.isArray(value)) {
            const seq = new Sequence([], options);

            this.#nodeCache.set(value, seq);

            for (const item of value)
                seq.items.push(this.toNode(item));

            return seq;
        }

        // @ts-expect-error No need to check all types in tests
        node = new Scalar(value, options);
        this.#nodeCache.set(value, node);

        return node;
    }
}

/**
 * Convert the root sample to a node tree, setting up anchors and comments.
 * The comments demonstrate every placement mode: inline, on the next line,
 * spanning several lines, after a block scalar or an empty collection,
 * on a key, and on anchored/aliased nodes.
 *
 * @returns {Node} The root node.
 */
function buildRoot() {
    const factory = new NodeFactory();

    factory.toNode(samples.reused, {
        anchor: 'text-1',
        comment: 'a comment on an aliased scalar',
    });
    factory.toNode(samples.overridden, {anchor: 'text-1'});
    factory.toNode(samples.shared, {
        anchor: 'shared_1',
        comment: 'a comment on an aliased mapping',
    });
    factory.toNode(samples.sharedList, {anchor: 'list-2'});

    const literalStrings = /** @type {Map<unknown, unknown>} */ (
        samples.root.get('literal strings')
    );
    const strings = /** @type {Map<unknown, unknown>} */ (samples.root.get('strings'));
    const sequences = /** @type {Map<unknown, unknown>} */ (samples.root.get('sequences'));

    factory.toNode(strings.get('plain'), {
        comment: 'a comment with indented content:\n  key: value\n    deeper',
    });

    factory.toNode('timestamp', {comment: 'a commented key'});

    factory.toNode(literalStrings.get('keep final breaks'), {
        comment: 'a comment after a block scalar\nsecond line',
    });

    factory.toNode('first', {comment: '\ncomment moved onto the next line'});

    factory.toNode(sequences.get('empty'), {
        comment: 'a comment on an empty collection',
    });

    return factory.toNode(samples.root);
}

void new Suite(null, 'yaml', suite => {
    suite.test('node presentation snapshot', () => {
        const root = buildRoot();

        assertThat(`${root.toYaml()}\n`, snapshot.matches('./yaml.yaml'));
    });

    suite.test('node presentation snapshot (indent = 1)', () => {
        const root = buildRoot();

        assertThat(`${root.toYaml({indentStep: ' '})}\n`, snapshot.matches('./yaml-indent-1.yaml'));
    });

    suite.test('node presentation snapshot (indent = 4)', () => {
        const root = buildRoot();

        assertThat(`${root.toYaml({indentStep: '    '})}\n`, snapshot.matches('./yaml-indent-4.yaml'));
    });

    suite.test('key length limit', () => {
        const mapping = new NodeFactory().toNode(samples.longKeys);

        assertThat(`${mapping.toYaml()}\n`, snapshot.matches('./long-key.yaml'));
    });
}).runApplication(app);
