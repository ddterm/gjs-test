// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

/** @module assert.js */

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

/** @import {InspectOptions} from './inspect.js' */
/** @import {RunningTest} from './runner.js' */

import {custom, inspect, ObjectRepr} from './inspect.js';
import {Node} from './yaml.js';

/**
 * @typedef MatchResult A result of the check.
 * @property {boolean} ok - Whether the check succeeded.
 * @property {string} [message] - If the check has failed, the description of the failure.
 * @property {Node} expected - Expected value representation.
 * @property {Node} actual - Actual value representation.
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

    if (!('expected' in value))
        throw new TypeError('Match result must contain an "expected" property');

    if (!(value.expected instanceof Node))
        throw new TypeError(`Match result expected value must be a Node, got: ${value.expected}`);

    if (!('actual' in value))
        throw new TypeError('Match result must contain an "actual" property');

    if (!(value.actual instanceof Node))
        throw new TypeError(`Match result actual value must be a Node, got: ${value.actual}`);

    for (const key in value) {
        if (!MATCH_RESULT_PROPERTIES.includes(key))
            throw new TypeError(`Match result contains unexpected property: ${key}`);
    }
}

const matcherSymbol = Symbol('matcher');

/**
 * @callback MatcherFunction
 * A function that checks if the actual value meets some condition.
 * Wrap it with {@link matcher} to use with {@link RunningTest#assertThat}.
 * @param {unknown} actual - The actual value to check.
 * @param {Required<InspectOptions>} options - Options for creating value representations
 * to include in the result.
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

    if (fn.length !== 2)
        throw new TypeError('Matcher function must accept exactly 2 arguments');

    /**
     * @param {unknown} actual
     * @param {Required<InspectOptions>} options
     * @returns {MatchResult}
     */
    const wrapper = (actual, options) => {
        const result = fn(actual, options);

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
     * @param {Node} [params.expected] - Expected value representation.
     * @param {Node} [params.actual] - Actual value representation.
     */
    constructor(params) {
        const {message, expected, actual, ...unexpected} = params;
        const unexpectedKeys = Object.keys(unexpected);

        if (unexpectedKeys.length > 0)
            throw new TypeError(`Unexpected arguments: ${JSON.stringify(unexpectedKeys)}`);

        super(message);

        if ('expected' in params) {
            if (!(expected instanceof Node))
                throw new TypeError(`Expected value must be a Node, got: ${String(expected)}`);

            /**
             * Expected value representation.
             */
            this.expected = expected;
        }

        if ('actual' in params) {
            if (!(actual instanceof Node))
                throw new TypeError(`Actual value must be a Node, got: ${String(actual)}`);

            /**
             * Actual value representation.
             */
            this.actual = actual;
        }
    }

    /**
     * Render the error, using the stored node trees for `expected` and `actual`.
     *
     * @param {Required<InspectOptions>} options - Normalized inspection options.
     * @returns {ObjectRepr} The node representing the error.
     */
    [custom](options) {
        const node = new ObjectRepr(options);

        options.cache.store(this, node);
        node.populateAnchor(this);
        node.populateConstructor(this);

        try {
            for (const key of options.propertyEnumerator(this)) {
                if ((key === 'expected' || key === 'actual') && Reflect.has(this, key)) {
                    const value = /** @type {unknown} */ (Reflect.get(this, key));

                    if (value instanceof Node)
                        node.setPropertyRaw(key, value);
                    else
                        node.setProperty(key, value);
                } else {
                    node.populateProperty(key, this);
                }
            }
        } catch (ex) {
            node.setProperty('Error thrown when enumerating properties', ex);
        }

        return node;
    }
}

/**
 * @param {Record<PropertyKey, unknown>} messages
 */
function combineMessages(messages) {
    return Reflect.ownKeys(messages).map(k => {
        const v = String(messages[k]);
        const kStr = String(k);
        const key = /[\n:"]/.test(kStr) ? JSON.stringify(kStr) : kStr;
        const value = v.includes('\n') ? `\n  ${v.replaceAll('\n', '\n  ')}` : v;

        return `${key}: ${value}`;
    }).join('\n');
}

/**
 * A simple equality check using Object.is().
 *
 * @param {unknown} expected - The expected value.
 * @returns {Matcher} The matcher that checks provided actual values against the expected one
 * using Object.is().
 */
export function is(expected) {
    return matcher((actual, options) => {
        const ok = Object.is(expected, actual);
        const expectedNode = inspect(expected, options);
        const actualNode = inspect(actual, options);

        if (ok)
            return {ok, expected: expectedNode, actual: actualNode};

        return {
            ok,
            message: combineMessages({
                'Expected': String(expected),
                'Got': String(actual),
            }),
            expected: expectedNode,
            actual: actualNode,
        };
    });
}

/**
 * @param {unknown} object
 * @param {PropertyKey} key
 * @returns {unknown}
 */
function getProperty(object, key) {
    if (object === null || object === undefined)
        return undefined;

    return /** @type {unknown} */ (Reflect.get(Object(object), key));
}

/**
 * Check properties of an object using nested matchers.
 *
 * @param {Record<PropertyKey, Matcher>} matchers - Matchers for the properties to check.
 * @returns {Matcher} The matcher that checks each listed property with its matcher.
 */
export function hasProperties(matchers) {
    const matcherEntries = Reflect.ownKeys(matchers).map(key => {
        const value = matchers[key];

        if (!isMatcher(value))
            throw new TypeError(`Matcher for property ${String(key)} must be a Matcher`);

        return /** @type {[PropertyKey, Matcher]} */ ([key, value]);
    });

    return matcher((actual, options) => {
        const isObject = actual !== null &&
            (typeof actual === 'object' || typeof actual === 'function');
        const actualMapping = new ObjectRepr(options);

        if (isObject) {
            actualMapping.populateAnchor(actual);
            actualMapping.populateConstructor(actual);
        }

        const results = matcherEntries.map(([key, propMatcher]) =>
            /** @type {[PropertyKey, MatchResult]} */ ([
                key,
                propMatcher(getProperty(actual, key), options),
            ])
        );

        const expected = new ObjectRepr(options);
        const messages = /** @type {Record<PropertyKey, string>} */ ({});

        for (const [key, result] of results) {
            expected.setPropertyRaw(key, result.expected);
            actualMapping.setPropertyRaw(key, result.actual);

            if (!result.ok && result.message !== undefined)
                messages[key] = result.message;
        }

        if (isObject) {
            const matchedKeys = new Set(results.map(([key]) => key));

            actualMapping.populateProperties(actual, function * (source) {
                for (const key of options.propertyEnumerator(source)) {
                    if (!matchedKeys.has(key))
                        yield key;
                }
            });
        }

        const ok = results.every(([, result]) => result.ok);

        if (ok)
            return {ok, expected, actual: actualMapping};

        return {
            ok,
            message: combineMessages(messages),
            expected,
            actual: actualMapping,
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
        return matcher((actual, options) => {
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

            const result = is(expected)(actual, options);

            if (result.ok || !this.#update)
                return result;

            file.replace_contents(
                String(actual),
                null,
                true,
                Gio.FileCreateFlags.REPLACE_DESTINATION,
                null
            );

            return {...result, ok: true, expected: result.actual};
        });
    }
}
