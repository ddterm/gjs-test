// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

/**
 * Build YAML node trees that describe arbitrary JS values.
 *
 * @module inspect.js
 */

import GLib from 'gi://GLib';

import {Node, Mapping, Scalar} from './yaml.js';

/** @import {NodeOptions, PresentationOptions} from './yaml.js' */

/**
 * @typedef {unknown} JSValue An input value to generate a YAML representation for.
 */

/**
 * Coerce a value to string, using {@link String} constructor. If the value is already a string,
 * return a double-quoted JSON string.
 *
 * @param {JSValue} value - The value.
 * @returns {string} The value as string.
 * @see https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String#string_coercion
 */
export function toString(value) {
    try {
        if (typeof value === 'string' || value instanceof String)
            return JSON.stringify(value);
    } catch {
        // instanceof may throw, in theory - treat it as 'false'.
    }

    try {
        return String(value);
    } catch {
        return Object.prototype.toString.call(value);
    }
}

/**
 * A property key for a custom inspection method: {@link CustomInspectFunction}.
 *
 * Similar to `util.inspect.custom` in Node.js. The method is called with the
 * normalized inspection options and must return a {@link Node}. The method is
 * responsible for storing the node in `options.cache` before inspecting the
 * object's properties, and for assigning an anchor via `options.anchors` if
 * the representation should be anchored.
 */
export const custom = Symbol.for('gjs-test.inspect.custom');

/**
 * @callback CustomInspectFunction
 * A method that returns a YAML node tree representing an object.
 * @param {Required<InspectOptions>} options - Normalized inspection options.
 * @returns {Node} The YAML node tree representing the object.
 */

/**
 * @param {unknown} value
 * @returns {CustomInspectFunction | null}
 */
function getCustomInspect(value) {
    let hook;

    try {
        hook = /** @type {Record<symbol, unknown>} */ (value)[custom];
    } catch {
        return null;
    }

    if (hook === null || hook === undefined)
        return null;

    if (typeof hook !== 'function') {
        throw new TypeError(
            `Expected custom inspection method to be a function, got: ${toString(hook)}`
        );
    }

    return /** @type {CustomInspectFunction} */ (hook);
}

/**
 * @param {unknown} value
 * @returns {value is object}
 */
function canBeWeakKey(value) {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function'))
        return false;

    try {
        return !(value instanceof GLib.Error); // https://gitlab.gnome.org/GNOME/gjs/-/work_items/766
    } catch {
        /* `instanceof` can trigger a proxy trap that throws. */
        return true;
    }
}

/**
 * Association of JS values to YAML anchor names.
 */
export class AnchorTable {
    /** @type {WeakMap<object, string>} */
    #objects = new WeakMap();

    /** @type {Map<JSValue, string>} */
    #primitives = new Map();

    /** @type {Record<string, number>} */
    #anchorCount = {};

    /**
     * Allocate an unique anchor name for the specified JS value/object.
     *
     * If called for the same value again, returns the previously generated name.
     *
     * @param {JSValue} value - The value to get the anchor name for.
     * @returns {string} The anchor name.
     */
    anchor(value) {
        const isObject = canBeWeakKey(value);
        const existing = isObject ? this.#objects.get(value) : this.#primitives.get(value);

        if (existing)
            return existing;

        const type = typeof value;
        const count = this.#anchorCount[type] ?? 0;
        const generated = `${type}${count}`;

        this.#anchorCount[type] = count + 1;

        if (isObject)
            this.#objects.set(value, generated);
        else
            this.#primitives.set(value, generated);

        return generated;
    }
}

/**
 * A cache to avoid generating the representation for the same JS value twice.
 */
export class NodeCache {
    /** @type {WeakMap<object, Node>} */
    #objects = new WeakMap();

    /** @type {Map<JSValue, Node>} */
    #primitives = new Map();

    /* `Map` keys can't tell `0` and `-0` apart, but `Scalar` can present the sign */
    /** @type {Node | undefined} */
    #negativeZero;

    /**
     * Get a cached representation for the specified JS value.
     *
     * @param {JSValue} value - The value to get the node tree for.
     * @returns {Node | undefined} The cached YAML node tree,
     * or `undefined` if the value was not found in the cache.
     */
    lookup(value) {
        if (canBeWeakKey(value))
            return this.#objects.get(value);
        else if (Object.is(value, -0))
            return this.#negativeZero;
        else
            return this.#primitives.get(value);
    }

    /**
     * Store the specified representation of the specified JS value in the cache.
     *
     * @param {JSValue} value - The JS value.
     * @param {Node} node - The representation as YAML node tree.
     */
    store(value, node) {
        if (canBeWeakKey(value))
            this.#objects.set(value, node);
        else if (Object.is(value, -0))
            this.#negativeZero = node;
        else
            this.#primitives.set(value, node);
    }
}

/** @type {{match: function(object): boolean, properties: PropertyKey[]}[]} */
const PROPERTY_RULES = [
    {
        match: obj => typeof obj === 'function' || obj instanceof Function,
        properties: ['name', 'length'],
    },
    {
        match: obj => typeof obj === 'symbol' || obj instanceof Symbol,
        properties: ['description'],
    },
    {
        match: obj => obj instanceof Error || obj instanceof GLib.Error,
        properties: ['name', 'message', 'stack', 'cause'],
    },
    {
        match: obj => obj instanceof GLib.Error,
        properties: ['domain', 'code'],
    },
    {
        match: obj => obj instanceof RegExp,
        properties: ['source', 'flags'],
    },
    {
        match: obj => obj instanceof Symbol,
        properties: ['description'],
    },
];

/**
 * Collect the properties of an object that are worth showing in a diagnostic dump.
 *
 * @param {object} object - The value to collect properties of.
 * @returns {Generator<PropertyKey>} The property keys.
 */
export function *inspectKeys(object) {
    /** @type {Set<PropertyKey>} */
    const keys = new Set();

    for (const key of Object.keys(object)) {
        keys.add(key);
        yield key;
    }

    for (const rule of PROPERTY_RULES) {
        if (rule.match(object)) {
            for (const key of rule.properties) {
                if (keys.has(key))
                    continue;

                if (!(key in object))
                    continue;

                keys.add(key);
                yield key;
            }
        }
    }

    for (const key of Reflect.ownKeys(object)) {
        if (!keys.has(key))
            yield key;
    }
}

/**
 * @callback PropertyEnumerator A function that lists object properties that should be inspected.
 * @param {object} object - The object whose properties should be inspected.
 * @returns {Iterable<PropertyKey>} - The properties that should be inspected.
 */

/**
 * @typedef InspectOptions Common options.
 * @property {NodeCache} [cache] - The node cache, will be populated with created nodes.
 * If not specified, a private cache will be allocated and used.
 * @property {AnchorTable} [anchors] - The anchor table, will be populated with new anchors.
 * If not specified, a new, private table will be allocated and used.
 * @property {PropertyEnumerator} [propertyEnumerator] - The function that, given an object,
 * returns its property keys that should be inspected.
 * If not specified, {@link inspectKeys} will be used.
 */

/**
 * @param {InspectOptions} options
 * @returns {Required<InspectOptions>}
 */
function normalizeOptions(options) {
    const {
        cache = new NodeCache(),
        anchors = new AnchorTable(),
        propertyEnumerator = inspectKeys,
        ...unexpected
    } = options;

    const unexpectedKeys = Object.keys(unexpected);

    if (unexpectedKeys.length > 0)
        throw new TypeError(`Unexpected options: ${JSON.stringify(unexpectedKeys)}`);

    if (!(cache instanceof NodeCache))
        throw new TypeError(`Expected 'cache' to be an instance of NodeCache, got: ${cache}`);

    if (!(anchors instanceof AnchorTable))
        throw new TypeError(`Expected 'anchors' to be an instance of AnchorTable, got: ${anchors}`);

    if (typeof propertyEnumerator !== 'function')
        throw new TypeError(`Expected 'propertyEnumerator' to be a function, got: ${propertyEnumerator}`);

    return {cache, anchors, propertyEnumerator};
}

/**
 * A YAML mapping that represents a JS object.
 */
export class ObjectRepr extends Mapping {
    /** @type {Required<InspectOptions>} */
    #options;

    /**
     * Create an empty {@link ObjectRepr}.
     *
     * @param {InspectOptions & NodeOptions} options - Initial property values
     * (see {@link NodeOptions}) and arguments for all {@link inspect}() calls
     * (see {@link InspectOptions}).
     * @param {Iterable<readonly [Node, Node]>} [entries] - Key/value node pairs.
     */
    constructor(options, entries = []) {
        const nodeOptions = {...options};

        /** @type {InspectOptions} */
        const inspectOptions = {};

        if ('cache' in options) {
            inspectOptions.cache = options.cache;
            delete nodeOptions.cache;
        }

        if ('anchors' in options) {
            inspectOptions.anchors = options.anchors;
            delete nodeOptions.anchors;
        }

        if ('propertyEnumerator' in options) {
            inspectOptions.propertyEnumerator = options.propertyEnumerator;
            delete nodeOptions.propertyEnumerator;
        }

        super(entries, nodeOptions);

        this.#options = normalizeOptions(inspectOptions);
    }

    /**
     * @inheritdoc
     * @override
     * @param {Required<PresentationOptions>} options - Presentation options.
     */
    shouldAlias(options) {
        /* Nodes that share an anchor name are just different presentations of the same JS value - a
           summary created by setConstructor() and the full representation of it - and showing each
           of them once is enough, repeating them doesn't tell the reader anything new. An anchor
           name refers to the node that defined it last, so a summary presented while the full
           representation is presented takes the name over, and references to the full
           representation would be presented in full again, which never ends for cyclic values.
           A node that is still being presented is presented as an alias instead. */
        return super.shouldAlias(options) ||
            (options.aliasScope !== null && this.anchor !== null && options.parents.includes(this));
    }

    /**
     * @param {JSValue} value
     */
    #inspect(value) {
        return inspectInternal(value, this.#options);
    }

    /**
     * Get a property value as a {@link Node}.
     *
     * @param {PropertyKey} name - The property name.
     * @returns {Node | undefined} The property value as a {@link Node},
     * or `undefined` if the property is not present.
     */
    getPropertyRaw(name) {
        return this.entries.get(this.#inspect(name));
    }

    /**
     * Delete a property.
     *
     * @param {PropertyKey} name - The property name.
     * @returns {boolean} Whether the property was present.
     */
    deleteProperty(name) {
        return this.entries.delete(this.#inspect(name));
    }

    /**
     * Set a property value as a {@link Node}.
     *
     * @param {PropertyKey} name - The property name.
     * @param {Node} value - The property value as a {@link Node}.
     */
    setPropertyRaw(name, value) {
        if (!(value instanceof Node))
            throw new TypeError(`Expected value to be a Node, got: ${value}`);

        this.entries.set(this.#inspect(name), value);
    }

    /**
     * Set a property value, as the raw JS value.
     *
     * @param {PropertyKey} name - The property name.
     * @param {JSValue} value - The property value.
     */
    setProperty(name, value) {
        this.setPropertyRaw(name, this.#inspect(value));
    }

    /**
     * Set a property by reading its value from the source object.
     *
     * If reading the property throws, an error node is stored as the property
     * value instead.
     *
     * @param {PropertyKey} name - The property name.
     * @param {object} source - The object to read the property from.
     */
    populateProperty(name, source) {
        try {
            // @ts-expect-error - property access is intentionally unsafe
            this.setProperty(name, source[name]);
        } catch (ex) {
            const errorNode = new ObjectRepr(this.#options);

            errorNode.setProperty('Error thrown when getting property value', ex);
            this.setPropertyRaw(name, errorNode);
        }
    }

    /**
     * Populate the mapping with the properties of the source object.
     *
     * If enumerating the properties throws, an error node is added as a
     * property value instead.
     *
     * @param {object} source - The object to read the properties from.
     * @param {PropertyEnumerator} [enumerator] - A function returning the keys of properties
     * to populate; if not specified, the `propertyEnumerator` option that was passed
     * to the constructor ({@link inspectKeys} by default).
     */
    populateProperties(source, enumerator) {
        const enumeratorFn = enumerator ?? this.#options.propertyEnumerator;

        try {
            for (const key of enumeratorFn(source))
                this.populateProperty(key, source);
        } catch (ex) {
            this.setProperty('Error thrown when enumerating properties', ex);
        }
    }

    /**
     * Assign the YAML anchor allocated for the source value to this mapping.
     *
     * @param {object} source - The value to get the anchor for.
     */
    populateAnchor(source) {
        this.anchor = this.#options.anchors.anchor(source);
    }

    /**
     * Set the `constructor` property from the given constructor value.
     *
     * `null` and `undefined` are stored as-is. Other values are represented as
     * an {@link ObjectRepr} containing the constructor's anchor and its `name`.
     *
     * @param {JSValue} constructor - The constructor value.
     */
    setConstructor(constructor) {
        if (constructor === null || constructor === undefined) {
            this.setProperty('constructor', constructor);
            return;
        }

        const node = new ObjectRepr(this.#options);

        node.populateAnchor(constructor);
        node.populateProperty('name', constructor);

        this.setPropertyRaw('constructor', node);
    }

    /**
     * Set the `constructor` property by reading `source.constructor`.
     *
     * If looking up the constructor throws, an error node is stored as the
     * property value instead.
     *
     * @param {object} source - The object to read the constructor from.
     */
    populateConstructor(source) {
        try {
            this.setConstructor(source.constructor);
        } catch (ex) {
            const errorNode = new ObjectRepr(this.#options);

            errorNode.setProperty('Error thrown when looking up object constructor', ex);
            this.setPropertyRaw('constructor', errorNode);
        }
    }

    /**
     * Populate this mapping with the anchor, constructor, and properties of
     * the source object.
     *
     * @param {object} source - The object to represent.
     * @param {PropertyEnumerator} [enumerator] - A function returning the keys of properties
     * to populate; if not specified, the `propertyEnumerator` option that was passed
     * to the constructor ({@link inspectKeys} by default).
     */
    populateFrom(source, enumerator) {
        this.populateAnchor(source);
        this.populateConstructor(source);
        this.populateProperties(source, enumerator);
    }
}

/**
 * @param {JSValue} value
 * @param {Required<InspectOptions>} options
 * @returns {Node}
 */
function inspectUnsafe(value, options) {
    const {cache, anchors} = options;
    const cached = cache.lookup(value);

    if (cached)
        return cached;

    if (value === undefined) {
        const node = new Scalar(null, {anchor: 'undefined'});

        cache.store(value, node);

        return node;
    }

    if (value === null ||
        typeof value === 'boolean' ||
        typeof value === 'number' ||
        typeof value === 'string'
    ) {
        const node = new Scalar(value);

        cache.store(value, node);

        return node;
    }

    if (typeof value === 'symbol') {
        const anchor = anchors.anchor(value);
        const node = new Mapping([], {anchor});

        cache.store(value, node);
        node.entries.set(
            inspectInternal('description', options),
            inspectInternal(value.description, options)
        );

        return node;
    }

    const customInspect = getCustomInspect(value);

    if (customInspect) {
        const node = customInspect.call(value, options);

        if (!(node instanceof Node)) {
            throw new TypeError(
                `Expected custom inspection method to return a Node, got: ${toString(node)}`
            );
        }

        return node;
    }

    if (typeof value === 'bigint' ||
        value instanceof String ||
        value instanceof Boolean ||
        value instanceof Number ||
        value instanceof BigInt ||
        value instanceof Date
    ) {
        const anchor = anchors.anchor(value);
        /* A date is presented as a timestamp, other boxed primitives as their primitive values */
        const node = new Scalar(value instanceof Date ? value : value.valueOf(), {anchor});

        cache.store(value, node);

        return node;
    }

    const node = new ObjectRepr(options);

    cache.store(value, node);
    node.populateFrom(value);

    return node;
}

/**
 * @param {JSValue} value
 * @param {Required<InspectOptions>} options
 * @returns {Node}
 */
function inspectInternal(value, options) {
    try {
        return inspectUnsafe(value, options);
    } catch (ex) {
        const {cache, anchors} = options;
        const cached = cache.lookup(value);
        const node = cached instanceof ObjectRepr
            ? cached
            : new ObjectRepr({...options, anchor: anchors.anchor(value)});

        cache.store(value, node);
        node.setProperty('Error thrown when inspecting the object', ex);

        return node;
    }
}

/**
 * Build a YAML representation (tree of {@link Node} objects) from a JS value.
 *
 * Primitive values become scalars, and so do dates and boxed primitives. Objects and functions
 * become mappings of their interesting properties; arrays are inspected like objects, with their
 * numeric indices as mapping keys, and maps and sets have no special handling.
 * Objects and functions can override their representation by defining a method under the
 * {@link custom} symbol (also available as `inspect.custom`), similar to `util.inspect.custom`
 * in Node.js.
 * Every non-primitive value gets a YAML anchor named after its `typeof` and its
 * position in the inspection order, so repeated and cyclic references are
 * presented as aliases.
 *
 * @param {JSValue} value - The JS value.
 * @param {InspectOptions} [options] - Options, see {@link InspectOptions}.
 * @returns {Node} - YAML representation of the value.
 */
export function inspect(value, options = {}) {
    return inspectInternal(value, normalizeOptions(options));
}

/**
 * The custom inspection hook symbol, same as {@link custom}.
 */
inspect.custom = custom;

export default inspect;
