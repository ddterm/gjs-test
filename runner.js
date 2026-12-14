// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

/** @module runner.js */

import Gio from 'gi://Gio';

import System from 'system';

/** @import {Reporter} from './reporter.js' */

import {TapReporter} from './reporter.js';

/**
 * @callback TestCallback - The function that implements a test.
 * @param {Test} this - The test.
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
 * Implemented by {@link Test}.
 * @property {string} name - Short name of the test.
 * @property {string} fullName - Full name of the test.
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

    /**
     * Create a new Node.
     *
     * @param {string} name - Name of the node.
     * @param {Suite | null} parent - The suite that contains this Node.
     */
    constructor(name, parent) {
        this.#name = name;
        this.#parent = parent;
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
     * Full name of the Node, including the containing suite name.
     *
     * @returns {string} Full name as string.
     */
    get fullName() {
        if (!this.#parent)
            return this.name;

        return `${this.#parent.fullName} / ${this.name}`;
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
 * A test.
 *
 * @implements {TestApi}
 */
export class Test extends Node {
    #fn;
    #running = false;

    /**
     * Create a new Test.
     *
     * @param {Suite | null} parent - The suite that contains this test.
     * @param {string} name - Test name.
     * @param {TestCallback} fn - The function that implements the test.
     */
    constructor(parent, name, fn) {
        super(name, parent);

        this.#fn = fn;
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

        /** @type {function(this: Test, TestApi): unknown} */
        const unknownFn = this.#fn;
        let result;

        this.#running = true;

        try {
            reporter.testStart(this);
            result = await Promise.resolve(bindMethods(this)).then(unknownFn.bind(this));

            if (result !== undefined)
                throw new Error(`Test function must not return a value, but it returned ${result}`);

            reporter.testEnd(this, null);
        } catch (ex) {
            reporter.testEnd(this, ex);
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
     * @param {Suite | null} parent - The suite that contains this suite.
     * @param {string} name - Suite name.
     * @param {SuiteCallback} fn - The function that populates the suite.
     */
    constructor(parent, name, fn) {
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
            this.#children.push(new Test(this, name, fn));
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
            this.#children.push(new Suite(this, name, fn));
        } finally {
            this.#adding = false;
        }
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
     * @param {Gio.Application} app - The Application object.
     */
    connectApplication(app) {
        app.connect('activate', () => {
            const reporter = new TapReporter();

            reporter.start();
            app.hold();

            this.run(reporter).finally(() => {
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
