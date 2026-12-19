#!/usr/bin/env -S gjs -m

// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import {is, SnapshotDirectory} from '../assert.js';
import {Suite} from '../runner.js';
import {AllureReporter, TapReporter} from '../reporter.js';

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
    ).replaceAll(
        `domain: ${GLib.file_error_quark()}\n`,
        `domain: ${GLib.quark_to_string(GLib.file_error_quark())}\n`
    );
}

function mockSuite() {
    return new Suite('Test suite', function ({test}) {
        this.test('empty', async () => { /* empty */ });

        test('passing assertion', ({assertThat}) => {
            assertThat(true, is(true));
        });

        test('failing assertion', ({assertThat}) => {
            assertThat(false, is(true));
        });

        test('string assertion', ({assertThat}) => {
            assertThat('hello', is('world'));
        });

        test('assertion snapshots', ({assertThat}) => {
            const shared = {value: 'before'};
            const actual = {value: 1, shared};
            const expected = {value: 2, shared};

            try {
                assertThat(actual, is(expected));
            } catch (ex) {
                shared.value = 'after';
                actual.value = 3;
                expected.value = 4;
                throw ex;
            }
        });

        test('throws', () => {
            const jsError = new Error('JS error');

            Object.assign(jsError, {
                self: jsError,
                symbol: Symbol('Test symbol'),
                nan: NaN,
                negativeInf: -Infinity,
                randomNumber: 7,
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
                nullProto: Object.create(null),
                bigNumber: BigInt(42),
                undef: undefined,
            });

            const glibError = GLib.Error.new_literal(
                GLib.file_error_quark(),
                GLib.FileError.FAILED,
                'Test GLib.Error'
            );

            throw new AggregateError([jsError, glibError], 'Aggregate');
        });
    });
}

void new Suite('simple', function (suite) {
    this.test('empty', async () => { /* empty */ });

    suite.test('passing assertion', ({assertThat}) => {
        assertThat(true, is(true));
    });

    suite.test('TAP reporter', async ({assertThat}) => {
        /** @type {string[]} */
        const output = [];
        const testReporter = new TapReporter(output.push.bind(output));
        const mock = mockSuite();

        testReporter.reset();
        mock.discover(testReporter);
        testReporter.start();
        await mock.run(testReporter);
        testReporter.end();

        assertThat(
            sanitizeStacks(output.join('\n')),
            snapshot.matches('./tap-report.txt')
        );
    });

    suite.test('Allure reporter', async ({assertThat}) => {
        const resultsDir = GLib.dir_make_tmp('gjs-test-allure-XXXXXX');
        const dir = Gio.File.new_for_path(resultsDir);

        try {
            const testReporter = new AllureReporter(resultsDir);
            const mock = mockSuite();

            testReporter.reset();
            mock.discover(testReporter);
            testReporter.start();

            /** @type {unknown[]} */
            const scheduled = [];

            for (const info of dir.enumerate_children(
                Gio.FILE_ATTRIBUTE_STANDARD_NAME,
                Gio.FileQueryInfoFlags.NONE,
                null
            )) {
                const [contents] = dir.get_child(info.get_name()).load_bytes(null);
                const json = new TextDecoder().decode(contents.toArray());
                const parsed = /** @type {unknown} */ (JSON.parse(json));
                const result = /** @type {Record<string, unknown>} */ (parsed);

                assertThat(result['stage'], is('scheduled'));
                scheduled.push(result);
            }

            assertThat(scheduled.length, is(6));

            await mock.run(testReporter);
            testReporter.end();

            for (const info of dir.enumerate_children(
                Gio.FILE_ATTRIBUTE_STANDARD_NAME,
                Gio.FileQueryInfoFlags.NONE,
                null
            )) {
                const [contents] = dir.get_child(info.get_name()).load_bytes(null);
                const json = new TextDecoder().decode(contents.toArray());
                const parsed = /** @type {unknown} */ (JSON.parse(json));
                const result = /** @type {Record<string, unknown>} */ (parsed);
                const details =
                    /** @type {Record<string, unknown> | undefined} */ (result['statusDetails']);

                if (typeof details?.['message'] === 'string')
                    details['message'] = sanitizeStacks(details['message']);

                if (typeof details?.['trace'] === 'string')
                    details['trace'] = sanitizeStacks(details['trace']);

                result['uuid'] = '<uuid>';
                result['start'] = 0;
                result['stop'] = 0;

                const {testCaseId} = result;

                if (typeof testCaseId !== 'string')
                    throw new TypeError('Allure result has no testCaseId');

                assertThat(
                    JSON.stringify(result, null, 2),
                    snapshot.matches(`./allure-${testCaseId}.json`)
                );
            }
        } finally {
            for (const info of dir.enumerate_children(
                Gio.FILE_ATTRIBUTE_STANDARD_NAME,
                Gio.FileQueryInfoFlags.NONE,
                null
            ))
                dir.get_child(info.get_name()).delete(null);

            dir.delete(null);
        }
    });
}).runApplication(app);
