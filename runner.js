// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

/** @module runner.js */

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import System from 'system';

/** @import {Matcher} from './assert.js' */
/** @import {Reporter} from './reporter.js' */

import {AssertionError, isMatcher} from './assert.js';
import {AnchorTable, inspectKeys, NodeCache} from './inspect.js';
import {AllureReporter, MultiReporter, TapReporter} from './reporter.js';

/**
 * @callback TestCallback - The function that implements a test.
 * @param {RunningTest} this - The running test.
 * @param {TestApi} test - The test API.
 * @returns {void | Promise<void>} No return value.
 */

/**
 * @callback SuiteCallback - The function that populates a suite.
 * @param {Suite} this - The suite.
 * @param {SuiteApi} suite - The suite API.
 * @returns {void} No return value.
 */

/**
 * @typedef TestApi - The interface passed to {@link TestCallback}.
 * Implemented by {@link RunningTest}.
 * @property {string} name - Short name of the test.
 * @property {string} fullName - Full name of the test.
 * @property {function(unknown, Matcher): void} assertThat - Assert that the actual value
 * satisfies the matcher.
 * See {@link RunningTest#assertThat}.
 */

/**
 * @typedef SuiteApi - The interface passed to {@link SuiteCallback}.
 * Implemented by {@link Suite}.
 * @property {string} name - Short name of the suite.
 * @property {string} fullName - Full name of the suite.
 * @property {function(string, TestCallback): void} test - Add a test.
 * See {@link Suite#test}.
 * @property {function(string, SuiteCallback): void} suite - Add a nested suite.
 * See {@link Suite#suite}.
 */

/**
 * Create a proxy that binds methods to the underlying object when they are accessed.
 *
 * @template {object} T - The type of the wrapped object.
 * @param {T} target - The object to wrap.
 * @returns {T} A proxy around the object that binds all accessed methods.
 * @remarks
 * Binding to the underlying object is required because #private fields are not accessible
 * through a proxy.
 */
function bindMethods(target) {
    return new Proxy(target, {
        get(object, prop) {
            const value = /** @type {unknown} */ (Reflect.get(object, prop));

            if (prop === 'constructor' || typeof value !== 'function')
                return value;

            return /** @type {unknown} */ (value.bind(object));
        },
    });
}

/**
 * A base class for tests and test suites.
 */
export class Node {
    #name;
    #parent;
    #path;

    /**
     * Create a new Node.
     *
     * @param {string} name - Name of the node.
     * @param {Suite | null} parent - The suite that contains this Node.
     */
    constructor(name, parent) {
        this.#name = name;
        this.#parent = parent;
        this.#path = parent ? parent.path.concat([name]) : [name];
    }

    /**
     * Short name of the Node.
     *
     * @returns {string} The name as string.
     */
    get name() {
        return this.#name;
    }

    /**
     * The suite that contains this Node, or null for the root suite.
     *
     * @returns {Suite | null} The parent suite.
     */
    get parent() {
        return this.#parent;
    }

    /**
     * Get names of all containing suites followed by the name of this node.
     *
     * @returns {string[]} Names of all parent nodes followed by the name of this node.
     */
    get path() {
        return this.#path;
    }

    /**
     * Full name of the Node, including the containing suite name.
     *
     * @returns {string} Full name as string.
     */
    get fullName() {
        return this.path.join(' / ');
    }

    /**
     * Notify the reporter about the existence of this test, or, for suite, about tests in the suite
     * and nested suites.
     *
     * @abstract
     * @param {Reporter} reporter - The Reporter to notify about discovered tests.
     * @returns {void}
     */
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    discover(reporter) {
        throw new TypeError('Not implemented in the base class');
    }

    /**
     * Run the test or suite.
     *
     * @abstract
     * @param {Reporter} reporter - The Reporter to output test report with.
     * @returns {Promise<void>} No return value.
     */
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    run(reporter) {
        throw new TypeError('Not implemented in the base class');
    }
}

/**
 * A wrapper around the currently running {@link Test}.
 *
 * @implements {TestApi}
 */
export class RunningTest {
    #test;
    #anchors;

    /**
     * Create a new RunningTest.
     *
     * @param {Test} test - The test being run.
     * @param {AnchorTable} anchors - Anchor table shared with the reporters.
     */
    constructor(test, anchors) {
        this.#test = test;
        this.#anchors = anchors;
    }

    /**
     * Short name of the test.
     *
     * @returns {string} The name as string.
     */
    get name() {
        return this.#test.name;
    }

    /**
     * Full name of the test.
     *
     * @returns {string} Full name as string.
     */
    get fullName() {
        return this.#test.fullName;
    }

    /**
     * Throw an error if the actual value doesn't satisfy the matcher condition.
     *
     * @param {unknown} actual - The actual value to check.
     * @param {Matcher} matcher - The condition to check.
     */
    assertThat(actual, matcher) {
        if (!isMatcher(matcher))
            throw new TypeError('assertThat() expects a matcher as the second argument');

        const options = {
            cache: new NodeCache(),
            anchors: this.#anchors,
            propertyEnumerator: inspectKeys,
        };
        const result = matcher(actual, options);

        if (!result.ok) {
            throw new AssertionError({
                message: result.message,
                expected: result.expected,
                actual: result.actual,
            });
        }
    }
}

/**
 * A test.
 */
export class Test extends Node {
    #fn;
    #running = false;

    /**
     * Create a new Test.
     *
     * @param {string} name - Test name.
     * @param {TestCallback} fn - The function that implements the test.
     * @param {Suite | null} parent - The suite that contains this test.
     */
    constructor(name, fn, parent) {
        super(name, parent);

        this.#fn = fn;
    }

    /**
     * Notify the reporter about the existence of this test.
     *
     * @override
     * @param {Reporter} reporter - The Reporter to notify.
     * @returns {void}
     */
    discover(reporter) {
        reporter.discover(this);
    }

    /**
     * Run the test.
     *
     * @override
     * @param {Reporter} reporter - The Reporter to output test status to.
     * @returns {Promise<void>}
     */
    async run(reporter) {
        if (this.#running)
            throw new Error('Recursive Test.run() calls are not allowed');

        /** @type {function(this: RunningTest, TestApi): unknown} */
        const unknownFn = this.#fn;
        const anchors = new AnchorTable();
        const running = new RunningTest(this, anchors);
        let result;

        this.#running = true;

        try {
            reporter.testStart(this);
            result = await Promise.resolve(bindMethods(running)).then(unknownFn.bind(running));

            if (result !== undefined)
                throw new Error(`Test function must not return a value, but it returned ${result}`);

            reporter.testEnd(this, null, anchors);
        } catch (ex) {
            reporter.testEnd(this, ex, anchors);
        } finally {
            this.#running = false;
        }
    }
}

/**
 * A collection of tests and other suites.
 *
 * @implements {SuiteApi}
 */
export class Suite extends Node {
    #populated = false;
    #adding = false;
    #running = false;
    /** @type {Node[]} */
    #children = [];

    /**
     * Create a new Suite.
     *
     * @param {string} name - Suite name.
     * @param {SuiteCallback} fn - The function that populates the suite.
     * @param {Suite | null} [parent] - The suite that contains this suite.
     */
    constructor(name, fn, parent = null) {
        super(name, parent);

        /** @type {function(this: Suite, SuiteApi): unknown} */
        const unknownFn = fn;
        let result;

        try {
            result = unknownFn.call(this, bindMethods(this));
        } finally {
            this.#populated = true;
        }

        if (result !== undefined) {
            throw new TypeError(
                `suite() callback must be synchronous and must not return a value, but it returned ${result}`
            );
        }
    }

    /**
     * Add a test.
     *
     * @param {string} name - Test name.
     * @param {TestCallback} fn - The function that implements the test.
     * @returns {void}
     */
    test(name, fn) {
        if (this.#populated || this.#adding)
            throw new Error('Tests can be added only from suite() callback directly');

        this.#adding = true;

        try {
            this.#children.push(new Test(name, fn, this));
        } finally {
            this.#adding = false;
        }
    }

    /**
     * Add a nested test suite.
     *
     * @param {string} name - Test suite name.
     * @param {SuiteCallback} fn - The function that populates the suite.
     * @returns {void}
     */
    suite(name, fn) {
        if (this.#populated || this.#adding)
            throw new Error('Nested test suites can be added only from suite() callback directly');

        this.#adding = true;

        try {
            this.#children.push(new Suite(name, fn, this));
        } finally {
            this.#adding = false;
        }
    }

    /**
     * Discover tests in the suite and its nested suites.
     *
     * @override
     * @param {Reporter} reporter - The Reporter to notify about discovered tests.
     * @returns {void}
     */
    discover(reporter) {
        for (const child of this.#children)
            child.discover(reporter);
    }

    /**
     * Run the test suite.
     *
     * @override
     * @param {Reporter} reporter - The Reporter to output test status to.
     * @returns {Promise<void>}
     */
    async run(reporter) {
        if (!this.#populated)
            throw new Error('Suite.run() must not be called from suite() callback');

        if (this.#running)
            throw new Error('Recursive Suite.run() calls are not allowed');

        this.#running = true;

        try {
            for (const child of this.#children) {
                // eslint-disable-next-line no-await-in-loop
                await child.run(reporter);
            }
        } finally {
            this.#running = false;
        }
    }

    /**
     * Setup a Gio.Application to run the test suite.
     *
     * Adds the `--allure-results` command line option. When it is set, test results are also
     * written to the specified directory in the Allure Framework format.
     *
     * @param {Gio.Application} app - The Application object.
     */
    connectApplication(app) {
        const reporter = new MultiReporter([new TapReporter()]);

        app.add_main_option(
            'allure-results',
            0,
            GLib.OptionFlags.NONE,
            GLib.OptionArg.STRING,
            'Directory for Allure test results. ' +
            'Can also be set in ALLURE_RESULTS_DIR environment variable. ' +
            'If not specified, but run under Allure framework is detected, ' +
            'will be set to \'allure-results\' automatically.',
            '/path/'
        );

        app.connect('handle-local-options', (application, options) => {
            try {
                const allureResultsDir =
                    /** @type {unknown} */ (options.lookup('allure-results', 's')) ??
                    GLib.getenv('ALLURE_RESULTS_DIR') ??
                    (GLib.getenv('ALLURE_CLI_ACTIVE_COMMAND') ? 'allure-results' : null);

                if (allureResultsDir)
                    reporter.addReporter(new AllureReporter(String(allureResultsDir)));
            } catch (ex) {
                logError(ex);
                return 1;
            }

            return -1;
        });

        app.connect('activate', () => {
            app.hold();

            Promise.resolve().then(() => {
                reporter.reset();
                this.discover(reporter);
                reporter.start();
                return this.run(reporter);
            }).finally(() => {
                app.release();
                reporter.end();
            }).catch(logError);
        });
    }

    /**
     * Run the test suite, using the specified Gio.Application object for command line parsing
     * and the event loop.
     *
     * @param {Gio.Application} app - The Application object.
     * @param {string[]} argv - Command line argument array.
     * @returns {Promise<void>}
     */
    runApplication(
        app = new Gio.Application(),
        argv = [System.programInvocationName, ...System.programArgs]
    ) {
        this.connectApplication(app);

        return app.runAsync(argv).catch(/** @param {unknown} ex */ ex => {
            logError(ex);
            return 1;
        }).then(exitCode => System.exit(exitCode));
    }
}
