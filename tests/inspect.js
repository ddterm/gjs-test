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

void new Suite(null, 'inspect', suite => {
    for (const indent of [1, 2, 3, 4]) {
        suite.test(`inspect snapshot (indent = ${indent})`, () => {
            const yaml = inspect(samples.main).toYaml({indentStep: ' '.repeat(indent)});
            const sanitized = yaml.replaceAll(baseUrl, '<baseUrl>');

            assertThat(`${sanitized}\n`, snapshot.matches(`./inspect-indent-${indent}.yaml`));
        });
    }
}).runApplication(app);
