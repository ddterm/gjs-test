#!/usr/bin/env -S gjs -m

// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {SnapshotDirectory} from '../assert.js';
import {inspect, ObjectRepr} from '../inspect.js';
import {Suite} from '../runner.js';
import {Scalar} from '../yaml.js';

import * as samples from './inspect-samples.js';

/** @import {InspectOptions} from '../inspect.js' */

const app = new Gio.Application();
const snapshot = SnapshotDirectory.fromModuleUrl(import.meta.url, './snapshots/');
const baseUrl = GLib.Uri.resolve_relative(import.meta.url, './..', GLib.UriFlags.NONE);

snapshot.connectApplication(app);

const customInspectSymbol = Symbol.for('gjs-test.inspect.custom');

const customObject = {
    value: 42,
};

Object.defineProperty(customObject, customInspectSymbol, {
    /**
     * @param {Required<InspectOptions>} options - Inspection options.
     * @returns {ObjectRepr} The node representing the object.
     */
    value(options) {
        const node = new ObjectRepr(options);

        options.cache.store(customObject, node);
        node.anchor = options.anchors.anchor(customObject);
        node.setProperty('self', customObject);
        node.setProperty('value', customObject.value);
        return node;
    },
});

const customScalar = {};

Object.defineProperty(customScalar, customInspectSymbol, {
    /**
     * @returns {Scalar} A custom scalar node.
     */
    value() {
        return new Scalar('custom scalar');
    },
});

const customSamples = {
    object: customObject,
    objectAgain: customObject,
    scalar: customScalar,
    scalarAgain: customScalar,
    invalid: {[customInspectSymbol]: 42},
    invalidReturn: {
        [customInspectSymbol]() {
            return {not: 'a node'};
        },
    },
    throwing: {
        [customInspectSymbol]() {
            throw new Error('custom inspect failed');
        },
    },
    null: {
        [customInspectSymbol]: null,
        value: 1,
    },
    undefined: {
        [customInspectSymbol]: undefined,
        value: 1,
    },
};

/**
 * @param {string} str
 */
function sanitizeStacks(str) {
    return str.replaceAll(baseUrl, '<baseUrl>/').replace(
        /(@<baseUrl>\/.+):\d+:\d+$/gm,
        '$1:x:x'
    ).replace(
        /^(\s*(line|column)Number:\s*)\d+$/gm,
        '$1<$2>'
    ).replace(
        /@resource:\/\/\/org\/gnome\/gjs\/.+:\d+:\d+$/gm,
        '@<GJS internal>'
    ).replaceAll(
        // https://gitlab.gnome.org/GNOME/gjs/-/commit/f4ac51e6347ac5eb240da3bf0875c451a43f7388
        'GLib.MainLoop.prototype.runAsync',
        'Gio.Application.prototype.runAsync'
    );
}

void new Suite('inspect', suite => {
    for (const indent of [1, 2, 3, 4]) {
        suite.test(`inspect snapshot (indent = ${indent})`, ({assertThat}) => {
            const yaml = inspect({...samples.main, custom: customSamples}).toYaml({
                indentStep: ' '.repeat(indent),
            });
            const sanitized = sanitizeStacks(yaml);

            assertThat(`${sanitized}\n`, snapshot.matches(`./inspect-indent-${indent}.yaml`));
        });
    }
}).runApplication(app);
