#!/usr/bin/env -S gjs -m

// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

import Gio from 'gi://Gio';

import {is, SnapshotDirectory} from '../assert.js';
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
    createNode(value, options = {}) {
        let node = this.#nodeCache.get(value);

        if (node)
            return node;

        if (value instanceof Map) {
            const map = new Mapping([], options);

            this.#nodeCache.set(value, map);

            for (const [k, v] of value.entries())
                map.entries.set(this.createNode(k), this.createNode(v));

            return map;
        }

        if (Array.isArray(value)) {
            const seq = new Sequence([], options);

            this.#nodeCache.set(value, seq);

            for (const item of value)
                seq.items.push(this.createNode(item));

            return seq;
        }

        // @ts-expect-error No need to check all types in tests
        node = new Scalar(value, options);
        this.#nodeCache.set(value, node);

        return node;
    }
}

void new Suite('yaml', suite => {
    for (const indent of [1, 2, 3, 4]) {
        suite.test(`node presentation snapshot (indent = ${indent})`, ({assertThat}) => {
            const factory = new NodeFactory();

            /*
             * Convert the main sample to a node tree, setting up anchors and comments.
             * Some are passed to createNode(), others are assigned through the writable
             * anchor and comment properties after the nodes have been created.
             * The comments demonstrate every placement mode: inline, on the next line,
             * spanning several lines, after a block scalar or an empty collection,
             * on a key, and on anchored/aliased nodes.
             */

            const reusedNode = factory.createNode(samples.reused, {anchor: 'text-1'});
            reusedNode.comment = 'a comment on an aliased scalar';

            const overriddenNode = factory.createNode(samples.overridden);
            overriddenNode.anchor = 'text-1';

            const sharedNode = factory.createNode(samples.shared, {
                comment: 'a comment on an aliased mapping',
            });
            sharedNode.anchor = 'shared_1';

            factory.createNode(samples.sharedList, {anchor: 'list-2'});

            const literalStrings = /** @type {Map<unknown, unknown>} */ (
                samples.main.get('literal strings')
            );
            const strings = /** @type {Map<unknown, unknown>} */ (samples.main.get('strings'));
            const sequences = /** @type {Map<unknown, unknown>} */ (samples.main.get('sequences'));

            const plainNode = factory.createNode(strings.get('plain'));
            plainNode.comment = 'a comment with indented content:\n  key: value\n    deeper';

            factory.createNode('timestamp', {comment: 'a commented key'});

            const clipFinalBreakNode = factory.createNode(literalStrings.get('clip final break'));
            clipFinalBreakNode.comment = 'a comment after a block scalar\nsecond line';

            factory.createNode('first', {comment: '\ncomment moved onto the next line'});

            const emptySequenceNode = factory.createNode(sequences.get('empty'));
            emptySequenceNode.comment = 'a comment on an empty collection';

            const node = factory.createNode(samples.main);
            const yaml = `${node.toYaml({indentStep: ' '.repeat(indent)})}\n`;

            assertThat(/^\s*\.\.\./m.test(yaml), is(false));
            assertThat(yaml.slice(0, -1).split('\n').every(line => /\S/u.test(line)), is(true));
            assertThat(yaml, snapshot.matches(`./yaml-indent-${indent}.yaml`));
        });
    }

    suite.test('root newline-only scalar snapshot', ({assertThat}) => {
        const scalar = new Scalar(samples.newlineOnlyRoot, {comment: 'note'});

        assertThat(`${scalar.toYaml()}\n`, snapshot.matches('./root-newline.yaml'));
    });

    suite.test('long run of leading line breaks', () => {
        const value = `${'\n'.repeat(200_000)}x`;

        new Scalar(value).toYaml();
    });

    suite.test('root scalar with leading spaces snapshot', ({assertThat}) => {
        const scalar = new Scalar(samples.leadingSpaceRoot);

        assertThat(`${scalar.toYaml()}\n`, snapshot.matches('./root-leading-spaces.yaml'));
    });

    suite.test('key length limit', ({assertThat}) => {
        const mapping = new NodeFactory().createNode(samples.longKeys);

        assertThat(`${mapping.toYaml()}\n`, snapshot.matches('./long-key.yaml'));
    });
}).runApplication(app);
