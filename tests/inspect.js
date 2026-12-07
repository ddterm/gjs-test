#!/usr/bin/env -S gjs -m

// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {assertThat, SnapshotDirectory} from '../assert.js';
import {inspect} from '../inspect.js';
import {Suite} from '../runner.js';

import * as samples from './inspect-samples.js';

const app = new Gio.Application();
const snapshot = SnapshotDirectory.fromModuleUrl(import.meta.url, './snapshots/');
const baseUrl = GLib.Uri.resolve_relative(import.meta.url, './..', GLib.UriFlags.NONE);

snapshot.connectApplication(app);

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

void new Suite(null, 'inspect', suite => {
    for (const indent of [1, 2, 3, 4]) {
        suite.test(`inspect snapshot (indent = ${indent})`, () => {
            const yaml = inspect(samples.main).toYaml({indentStep: ' '.repeat(indent)});
            const sanitized = sanitizeStacks(yaml);

            assertThat(`${sanitized}\n`, snapshot.matches(`./inspect-indent-${indent}.yaml`));
        });
    }
}).runApplication(app);
