// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

/** @module reporter.js */

import GLib from 'gi://GLib';

import {AssertionError} from './assert.js';
import {inspect, inspectKeys, NodeCache, ObjectRepr} from './inspect.js';

/** @import {AnchorTable, InspectOptions} from './inspect.js' */
/** @import {Test} from './runner.js' */

/**
 * Base class for reporters.
 */
export class Reporter {
    /**
     * Called before test discovery to reset the reporter state.
     */
    reset() {
        // The default implementation does nothing
    }

    /**
     * Called when tests start running, after discovery has finished.
     */
    start() {
        // The default implementation does nothing
    }

    /**
     * Called when a test run ends.
     */
    end() {
        // The default implementation does nothing
    }

    /**
     * Called for every test during the discovery phase, before any tests start running.
     *
     * @param {Test} test - The test.
     */
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    discover(test) {
        // The default implementation does nothing
    }

    /**
     * Called when a new test is started.
     *
     * @param {Test} test - The test.
     */
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    testStart(test) {
        // The default implementation does nothing
    }

    /**
     * Called when a test has finished.
     *
     * @param {Test} test - The test.
     * @param {unknown | null} result - Error if the test has failed, null - if it succeeded.
     * @param {AnchorTable} anchors - Anchor table shared by all output for the test.
     */
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    testEnd(test, result, anchors) {
        // The default implementation does nothing
    }
}

/**
 * @callback Print A function that prints the message somewhere.
 * @param {string} message - The message to print.
 */

/**
 * Prints the report using Test Anything Protocol v13. Compatible with TAP v14.
 *
 * @augments Reporter
 */
export class TapReporter extends Reporter {
    /** @type {Print} */
    #print;
    #test_point_id = 0;
    #planned_test_count = 0;

    /**
     * Create a new TapReporter object.
     *
     * @param {Print} printFn - Function that will be called to output a line of text.
     */
    constructor(printFn = print) {
        super();
        this.#print = printFn;
    }

    /**
     * Escape text to include it in a description/comment/reason.
     *
     * Compatible with TAP v14.
     *
     * @param {string} str - The string to escape.
     * @param {boolean} multiline - Whether multiline text is allowed. If set to true, all lines
     * after the first one will be converted to comment lines. By default, line breaks are replaced
     * with spaces.
     * @returns {string} The string with `#` and `\` characters escaped.
     * @see https://testanything.org/tap-version-14-specification.html#escaping
     */
    static #escape(str, multiline = false) {
        return str.replace(/\\|#/g, '\\$&').replace(/\n/g, multiline ? '\n#' : ' ');
    }

    /**
     * @inheritdoc
     * @override
     */
    reset() {
        this.#test_point_id = 0;
        this.#planned_test_count = 0;
    }

    /**
     * Prints TAP version line and the test plan.
     *
     * @override
     * @see https://testanything.org/tap-specification.html#the-version
     * @see https://testanything.org/tap-specification.html#the-plan
     */
    start() {
        this.#print('TAP version 13');
        this.#print(`1..${this.#planned_test_count}`);
    }

    /**
     * @inheritdoc
     * @override
     */
    discover() {
        this.#planned_test_count += 1;
    }

    /**
     * @inheritdoc
     * @override
     */
    testStart() {
        this.#test_point_id += 1;
    }

    /**
     * Prints the test line.
     *
     * Compatible with TAP v14.
     *
     * @override
     * @param {Test} test - The test.
     * @param {unknown | null} result - Error if the test has failed, null - if it succeeded.
     * @param {AnchorTable} anchors - Anchor table shared by all output for the test.
     * @see https://testanything.org/tap-specification.html#the-test-line
     * @see https://testanything.org/tap-version-14-specification.html#test-points
     */
    testEnd(test, result, anchors) {
        if (result === null) {
            this.#print(`ok ${this.#test_point_id} - ${TapReporter.#escape(test.fullName)}`);
            return;
        }

        this.#print(`not ok ${this.#test_point_id} - ${TapReporter.#escape(test.fullName)}`);

        try {
            const cache = new NodeCache();
            const yaml = inspect(result, {anchors, cache}).toYaml();
            this.#print(`  ---\n${yaml.replace(/^/mg, '  ')}\n  ...`);
        } catch (ex) {
            this.#print(`# ${TapReporter.#escape(String(ex), true)}`);
        }
    }
}

/**
 * @param {unknown} error
 * @param {Required<InspectOptions>} options
 */
function errorDetailsUnsafe(error, options) {
    /** @type {{message: string, trace?: string, expected?: string, actual?: string}} */
    const result = {
        message: (error instanceof Error || error instanceof GLib.Error ? error.message : null) ??
            String(error),
    };

    const errorRepr = inspect(error, options);

    if (!(errorRepr instanceof ObjectRepr)) {
        result.trace = errorRepr.toYaml();

        return result;
    }

    const trace = new ObjectRepr(
        {...options, anchor: errorRepr.anchor, comment: errorRepr.comment},
        errorRepr.entries
    );

    if (error instanceof AssertionError) {
        const expected = trace.getPropertyRaw('expected');
        const actual = trace.getPropertyRaw('actual');

        if (expected) {
            result.expected = expected.toYaml();
            trace.deleteProperty('expected');
        }

        if (actual) {
            result.actual = actual.toYaml();
            trace.deleteProperty('actual');
        }
    }

    result.trace = trace.toYaml();

    return result;
}

/**
 * @param {unknown} error
 * @param {Required<InspectOptions>} options
 */
function errorDetails(error, options) {
    try {
        return errorDetailsUnsafe(error, options);
    } catch (ex) {
        return {
            message: String(error),
            trace: String(ex),
        };
    }
}

/**
 * A single test result in the Allure JSON format.
 *
 * @see https://allurereport.org/docs/how-it-works-test-result-file/
 * @see https://allurereport.org/docs/how-it-works-test-identifiers/
 */
class AllureTestResult {
    /** @type {string} */
    #path;
    /** @type {Record<string, unknown>} */
    #data;

    /**
     * @param {string} directory
     * @param {Test} test
     */
    constructor(directory, test) {
        const uuid = GLib.uuid_string_random();
        const testCaseId = GLib.compute_checksum_for_data(
            GLib.ChecksumType.MD5,
            test.path.join('\0')
        );

        this.#path = GLib.build_filenamev([directory, `${uuid}-result.json`]);
        this.#data = {
            uuid,
            historyId: testCaseId,
            testCaseId,
            name: test.name,
            fullName: test.fullName,
            status: 'unknown',
            statusDetails: undefined,
            stage: 'scheduled',
            start: undefined,
            stop: undefined,
            labels: [
                {name: 'language', value: 'javascript'},
                {name: 'framework', value: 'gjs-test'},
                ...test.parent ? [{name: 'suite', value: test.parent.fullName}] : [],
            ],
        };
    }

    start() {
        this.#data['stage'] = 'running';
        this.#data['start'] = Date.now();
        this.sync();
    }

    /**
     * @param {unknown | null} result
     * @param {Required<InspectOptions>} options
     */
    finish(result, options) {
        this.#data['status'] = result === null ? 'passed' : 'failed';
        this.#data['statusDetails'] = result === null ? undefined : errorDetails(result, options);
        this.#data['stage'] = 'finished';
        this.#data['stop'] = Date.now();
        this.sync();
    }

    sync() {
        GLib.file_set_contents_full(
            this.#path,
            JSON.stringify(this.#data, null, 2),
            GLib.FileSetContentsFlags.CONSISTENT,
            0o666
        );
    }
}

/**
 * Writes test results in the format used by Allure Report.
 *
 * Each result is stored in a separate `{uuid}-result.json` file inside the output directory.
 *
 * @augments Reporter
 * @see https://allurereport.org/docs/how-it-works-test-result-file/
 * @see https://allurereport.org/docs/v3/generate-report/
 */
export class AllureReporter extends Reporter {
    /** @type {string} */
    #dir;
    /** @type {Map<Test, AllureTestResult>} */
    #results = new Map();

    /**
     * Create a new AllureReporter.
     *
     * @param {string} outputDirectory - The directory where the result files will be written.
     * It will be created if it does not exist.
     */
    constructor(outputDirectory) {
        super();

        this.#dir = GLib.canonicalize_filename(outputDirectory, null);

        if (GLib.mkdir_with_parents(this.#dir, 0o777) !== 0) {
            throw GLib.Error.new_literal(
                GLib.file_error_quark(),
                GLib.FileError.FAILED,
                `Failed to create directory ${this.#dir}`
            );
        }
    }

    /**
     * @inheritdoc
     * @override
     */
    reset() {
        this.#results.clear();
    }

    /**
     * @inheritdoc
     * @override
     * @param {Test} test - The test.
     */
    discover(test) {
        const result = new AllureTestResult(this.#dir, test);

        this.#results.set(test, result);
        result.sync();
    }

    /**
     * @param {Test} test
     * @returns {AllureTestResult}
     */
    #getResult(test) {
        const result = this.#results.get(test);

        if (!result)
            throw new Error(`Internal error: test result object for ${test} not found`);

        return result;
    }

    /**
     * @inheritdoc
     * @override
     * @param {Test} test - The test.
     */
    testStart(test) {
        this.#getResult(test).start();
    }

    /**
     * @inheritdoc
     * @override
     * @param {Test} test - The test.
     * @param {unknown | null} result - Error if the test has failed, null - if it succeeded.
     * @param {AnchorTable} anchors - Anchor table shared by all output for the test.
     */
    testEnd(test, result, anchors) {
        this.#getResult(test).finish(result, {
            anchors,
            cache: new NodeCache(),
            propertyEnumerator: inspectKeys,
        });
    }
}

/**
 * Forwards reporter calls to multiple reporters.
 *
 * @augments Reporter
 */
export class MultiReporter extends Reporter {
    /** @type {Reporter[]} */
    #reporters;

    /**
     * Create a new MultiReporter.
     *
     * @param {Reporter[]} reporters - The reporters to forward calls to.
     */
    constructor(reporters) {
        super();
        this.#reporters = [...reporters];
    }

    /**
     * Add a {@link Reporter}.
     *
     * @param {Reporter} reporter - The reporter to add.
     */
    addReporter(reporter) {
        this.#reporters.push(reporter);
    }

    /**
     * @inheritdoc
     * @override
     */
    reset() {
        for (const reporter of this.#reporters) {
            try {
                reporter.reset();
            } catch (ex) {
                logError(ex);
            }
        }
    }

    /**
     * @inheritdoc
     * @override
     */
    start() {
        for (const reporter of this.#reporters) {
            try {
                reporter.start();
            } catch (ex) {
                logError(ex);
            }
        }
    }

    /**
     * @inheritdoc
     * @override
     */
    end() {
        for (const reporter of this.#reporters) {
            try {
                reporter.end();
            } catch (ex) {
                logError(ex);
            }
        }
    }

    /**
     * @inheritdoc
     * @override
     * @param {Test} test - The test.
     */
    discover(test) {
        for (const reporter of this.#reporters) {
            try {
                reporter.discover(test);
            } catch (ex) {
                logError(ex);
            }
        }
    }

    /**
     * @inheritdoc
     * @override
     * @param {Test} test - The test.
     */
    testStart(test) {
        for (const reporter of this.#reporters) {
            try {
                reporter.testStart(test);
            } catch (ex) {
                logError(ex);
            }
        }
    }

    /**
     * @inheritdoc
     * @override
     * @param {Test} test - The test.
     * @param {unknown | null} result - Error if the test has failed, null - if it succeeded.
     * @param {AnchorTable} anchors - Anchor table shared by all output for the test.
     */
    testEnd(test, result, anchors) {
        for (const reporter of this.#reporters) {
            try {
                reporter.testEnd(test, result, anchors);
            } catch (ex) {
                logError(ex);
            }
        }
    }
}
