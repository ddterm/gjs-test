// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

/** @module assert.js */

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

/**
 * @typedef MatchResult A result of the check.
 * @property {boolean} ok - Whether the check succeeded.
 * @property {string} [message] - If the check has failed, the description of the failure.
 * @property {unknown} [expected] - Expected value.
 * @property {unknown} [actual] - Actual value.
 */

const MATCH_RESULT_PROPERTIES = ['ok', 'message', 'expected', 'actual'];

/**
 * @param {unknown} value
 * @returns {asserts value is MatchResult}
 */
function checkMatchResult(value) {
    if (typeof value !== 'object' || value === null)
        throw new TypeError(`Match result must be an object, got: ${value}`);

    if (!('ok' in value) || typeof value.ok !== 'boolean')
        throw new TypeError('Match result must contain a boolean property "ok"');

    if ('message' in value && typeof value.message !== 'string')
        throw new TypeError(`Match result message, when present, must be a string, got: ${value.message}`);

    for (const key in value) {
        if (!MATCH_RESULT_PROPERTIES.includes(key))
            throw new TypeError(`Match result contains unexpected property: ${key}`);
    }
}

const matcherSymbol = Symbol('matcher');

/**
 * @callback MatcherFunction
 * A function that checks if the actual value meets some condition.
 * Wrap it with {@link matcher} to use in {@link assertThat}.
 * @param {unknown} actual - The actual value to check.
 * @returns {MatchResult} The conclusion of the check.
 */

/**
 * @typedef {MatcherFunction & {[matcherSymbol]: true}} Matcher
 * A {@link MatcherFunction} branded for runtime type checks.
 */

/**
 * Check if the provided object is a branded {@link Matcher} at runtime.
 *
 * @param {unknown} fn - The object to check.
 * @returns {fn is Matcher} Whether `fn` is a {@link Matcher}.
 */
export function isMatcher(fn) {
    return typeof fn === 'function' && matcherSymbol in fn && fn[matcherSymbol] === true;
}

/**
 * Wrap a {@link MatcherFunction} with runtime type checks.
 *
 * @param {MatcherFunction} fn - The function to wrap.
 * @returns {Matcher} A wrapper that ensures the return value is a {@link MatchResult},
 * and is accepted by {@link isMatcher}.
 */
export function matcher(fn) {
    if (typeof fn !== 'function')
        throw new TypeError(`Argument must be a function, got: ${fn}`);

    if (fn.length !== 1)
        throw new TypeError('Matcher function must accept exactly 1 argument');

    /**
     * @param {unknown} actual
     * @returns {MatchResult}
     */
    const wrapper = actual => {
        const result = fn(actual);

        checkMatchResult(result);

        return result;
    };

    return Object.assign(wrapper, /** @type {const} */ ({[matcherSymbol]: true}));
}

/**
 * Thrown when an assertion fails.
 */
export class AssertionError extends Error {
    /**
     * Error name.
     *
     * @override
     */
    name = 'AssertionError';

    /**
     * Create a new AssertionError.
     *
     * @param {object} params - Error properties.
     * @param {string} params.message - The description of the failure.
     * @param {unknown} [params.expected] - Expected value.
     * @param {unknown} [params.actual] - Actual value.
     */
    constructor(params) {
        const {message, expected, actual, ...unexpected} = params;
        const unexpectedKeys = Object.keys(unexpected);

        if (unexpectedKeys.length > 0)
            throw new TypeError(`Unexpected arguments: ${JSON.stringify(unexpectedKeys)}`);

        super(message);

        if ('expected' in params) {
            /**
             * Expected value.
             */
            this.expected = expected;
        }

        if ('actual' in params) {
            /**
             * Actual value.
             */
            this.actual = actual;
        }
    }
}

/**
 * Throw an error if the actual value doesn't satisfy the matcher condition.
 *
 * @param {unknown} actual - The actual value to check.
 * @param {Matcher} matcher - The condition to check.
 */
// eslint-disable-next-line no-shadow
export function assertThat(actual, matcher) {
    if (!isMatcher(matcher))
        throw new TypeError('assertThat() expects a matcher as the second argument');

    const {ok, message = 'Assertion error', ...params} = matcher(actual);

    if (!ok)
        throw new AssertionError({message, ...params});
}

/**
 * A simple equality check using Object.is().
 *
 * @param {unknown} expected - The expected value.
 * @returns {Matcher} The matcher that checks provided actual values against the expected one
 * using Object.is().
 */
export function is(expected) {
    return matcher(actual => {
        const ok = Object.is(expected, actual);

        if (ok)
            return {ok};

        return {
            ok,
            message: `Expected ${expected}, got ${actual}`,
            expected,
            actual,
        };
    });
}

/**
 * A directory with snapshot files.
 */
export class SnapshotDirectory {
    #baseUrl;
    #update;

    /**
     * Create a new SnapshotDirectory.
     *
     * @param {string | GLib.Uri} baseUrl - URL of the snapshot directory.
     * @param {boolean} update - Update mismatching snapshots instead of failing the test.
     */
    constructor(baseUrl, update = false) {
        if (!(baseUrl instanceof GLib.Uri))
            baseUrl = GLib.Uri.parse(baseUrl, GLib.UriFlags.NONE);

        if (!baseUrl.get_path().endsWith('/'))
            throw new Error(`Directory URL must end with '/', got: ${baseUrl.to_string()}`);

        this.#baseUrl = baseUrl;
        this.#update = update;
    }

    /**
     * Resolve snapshot directory URL from module URL.
     *
     * @param {string | GLib.Uri} moduleUrl - URL of the module.
     * Usually should be 'import.meta.url'.
     * @param {string} relative - URL of the snapshot directory, relative to the 'moduleUrl'.
     * @param {boolean} update - Update mismatching snapshots instead of failing the test.
     * @returns {SnapshotDirectory} A SnapshotDirectory instance pointing to the specified
     * directory.
     */
    static fromModuleUrl(moduleUrl, relative = './', update = false) {
        if (!(moduleUrl instanceof GLib.Uri))
            moduleUrl = GLib.Uri.parse(moduleUrl, GLib.UriFlags.NONE);

        return new this(moduleUrl.parse_relative(relative, GLib.UriFlags.NONE), update);
    }

    /**
     * Parse and handle command line arguments.
     *
     * Add command line arguments that control snapshot handling, and handle
     * them in 'handle-local-arguments'.
     *
     * @param {Gio.Application} application - The application to connect to.
     */
    connectApplication(application) {
        application.add_main_option(
            'update-snapshots',
            0,
            GLib.OptionFlags.NONE,
            GLib.OptionArg.NONE,
            'Update mismatching snapshots instead of failing the test',
            null
        );

        application.add_main_option(
            'snapshot-directory',
            0,
            GLib.OptionFlags.NONE,
            GLib.OptionArg.STRING,
            'Override snapshot directory location',
            '/path/'
        );

        application.connect('handle-local-options', (app, options) => {
            try {
                const update = /** @type {unknown} */ (options.lookup('update-snapshots', 'b'));
                const basedir = /** @type {unknown} */ (options.lookup('snapshot-directory', 's'));

                if (update !== null)
                    this.#update = Boolean(update);

                if (basedir) {
                    this.#baseUrl = GLib.Uri.parse(
                        `${Gio.File.new_for_commandline_arg(String(basedir)).get_uri()}/`,
                        GLib.UriFlags.NONE
                    );
                }
            } catch (ex) {
                logError(ex);
                return 1;
            }

            return -1;
        });
    }

    /**
     * Check that the provided string matches the file content.
     *
     * A simple implementation of snapshot testing: the string can be updated by running the test
     * with "--update-snapshots" CLI flag.
     *
     * @param {string} url - Relative URL of the file.
     * @returns {Matcher} The matcher that checks whether the provided string matches the content
     * of the file.
     */
    matches(url) {
        return matcher(actual => {
            const fileUrl = this.#baseUrl.parse_relative(url, GLib.UriFlags.NONE);
            const file = Gio.File.new_for_uri(fileUrl.to_string());
            let expected = null;

            try {
                [expected] = file.load_bytes(null);
            } catch (ex) {
                if (!this.#update)
                    throw ex;

                if (!(ex instanceof GLib.Error &&
                      ex.matches(Gio.io_error_quark(), Gio.IOErrorEnum.NOT_FOUND)))
                    throw ex;
            }

            if (expected)
                expected = new TextDecoder().decode(expected.toArray());

            const result = is(expected)(actual);

            if (result.ok || !this.#update)
                return result;

            file.replace_contents(
                String(actual),
                null,
                true,
                Gio.FileCreateFlags.REPLACE_DESTINATION,
                null
            );

            return {ok: true};
        });
    }
}
