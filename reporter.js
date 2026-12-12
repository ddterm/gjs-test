// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

/** @module reporter.js */

import {inspect} from './inspect.js';

/** @import {Test} from './runner.js' */

/**
 * Base class for reporters.
 */
export class Reporter {
    /**
     * Called when a test run starts.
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
     */
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    testEnd(test, result) {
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
     * Prints TAP version line.
     *
     * @override
     * @see https://testanything.org/tap-specification.html#the-version
     */
    start() {
        this.#print('TAP version 13');
    }

    /**
     * Prints the test plan.
     *
     * @override
     * @see https://testanything.org/tap-specification.html#the-plan
     */
    end() {
        this.#print(`1..${this.#test_point_id}`);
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
     * @see https://testanything.org/tap-specification.html#the-test-line
     * @see https://testanything.org/tap-version-14-specification.html#test-points
     */
    testEnd(test, result) {
        if (result === null) {
            this.#print(`ok ${this.#test_point_id} - ${TapReporter.#escape(test.fullName)}`);
            return;
        }

        this.#print(`not ok ${this.#test_point_id} - ${TapReporter.#escape(test.fullName)}`);

        try {
            const yaml = inspect(result).toYaml();
            this.#print(`  ---\n${yaml.replace(/^/mg, '  ')}\n  ...`);
        } catch (ex) {
            this.#print(`# ${TapReporter.#escape(String(ex), true)}`);
        }
    }
}
