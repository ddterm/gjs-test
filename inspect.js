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

/** @import {NodeOptions} from './yaml.js' */

/**
 * @typedef {unknown} JSValue An input value to generate a YAML representation for.
 */

/**
 * @param {unknown} value
 * @returns {value is object}
 */
function canBeWeakKey(value) {
    return value !== null &&
        (typeof value === 'object' || typeof value === 'function') &&
        !(value instanceof GLib.Error); // https://gitlab.gnome.org/GNOME/gjs/-/work_items/766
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
        else
            this.#primitives.set(value, node);
    }
}

const UNDEFINED_NODE = new Scalar(null, {anchor: 'undefined'});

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
        match: obj => obj instanceof RegExp,
        properties: ['source', 'flags'],
    },
    {
        match: obj => obj instanceof Symbol,
        properties: ['description'],
    },
];

/**
 * Collect the properties of an object that are worth showing in a diagnostic
 * dump.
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
 * @typedef InspectOptions Common options.
 * @property {NodeCache} [cache] - The node cache, will be populated with created nodes.
 * If not specified, a private cache will be allocated and used.
 * @property {AnchorTable} [anchors] - The anchor table, will be populated with new anchors.
 * If not specified, a new, private table will be allocated and used.
 * @property {boolean} [nodesPassThrough] - When encountering Node objects, return them as is.
 * `false` if not specified.
 */

/**
 * @param {InspectOptions} options
 * @returns {Required<InspectOptions>}
 * @throws {TypeError} {@link TypeError} when receives an object of unexpected type.
 */
function normalizeOptions({
    cache = new NodeCache(),
    anchors = new AnchorTable(),
    nodesPassThrough = false,
}) {
    if (!(cache instanceof NodeCache))
        throw new TypeError(`Expected cache to be an instance of NodeCache, got: ${cache}`);

    if (!(anchors instanceof AnchorTable))
        throw new TypeError(`Expected anchors to be an instance of AnchorTable, got: ${cache}`);

    return {cache, anchors, nodesPassThrough};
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
     */
    constructor(options) {
        super([], options);

        this.#options = normalizeOptions(options);
    }

    /**
     * @param {JSValue} value
     */
    #inspect(value) {
        return inspectInternal(value, this.#options);
    }

    /**
     * Set a property value as a {@link Node}.
     *
     * @param {PropertyKey} name - The property name.
     * @param {Node} value - The property value as a {@link Node}.
     * @throws {TypeError} {@link TypeError} when the passed value is not a {@link Node}.
     */
    setPropertyRaw(name, value) {
        if (!(value instanceof Node))
            throw new TypeError(`value is expected to be a Node, got: ${value}`);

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
     * @param {function(object): Iterable<PropertyKey>} [enumerator] - Function
     * returning the property keys to populate; {@link inspectKeys} if not specified.
     */
    populateProperties(source, enumerator = inspectKeys) {
        try {
            for (const key of enumerator(source))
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
     * @param {function(object): Iterable<PropertyKey>} [enumerator] - Function
     * returning the property keys to populate; {@link inspectKeys} if not specified.
     */
    populateFrom(source, enumerator = inspectKeys) {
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
    const {cache, anchors, nodesPassThrough} = options;

    if (value === undefined)
        return UNDEFINED_NODE;

    const cached = cache.lookup(value);

    if (cached)
        return cached;

    if (value === null ||
        typeof value === 'boolean' ||
        typeof value === 'number' ||
        typeof value === 'bigint' ||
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

    if (nodesPassThrough && value instanceof Node)
        return value;

    if (value instanceof Boolean ||
        value instanceof Number ||
        value instanceof BigInt ||
        value instanceof String
    ) {
        const anchor = anchors.anchor(value);
        const node = new Scalar(value.valueOf(), {anchor});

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

        node.setProperty('Error thrown when inspecting the object', ex);

        return node;
    }
}

/**
 * Build a YAML representation (tree of {@link Node} objects) from a JS value.
 *
 * Primitive values become scalars. Objects and functions become mappings of
 * their interesting properties; arrays are inspected like objects, with their
 * numeric indices as mapping keys, and maps and sets have no special handling.
 * Every non-primitive value gets a YAML anchor named after its `typeof` and its
 * position in the inspection order, so repeated and cyclic references are
 * presented as aliases.
 *
 * @param {JSValue} value - The JS value.
 * @param {InspectOptions} [options] - Options, see {@link InspectOptions}.
 * @returns {Node} - YAML representation of the value.
 * @throws {TypeError} {@link TypeError} When `cache` or `anchors` has unexpected type.
 */
export function inspect(value, options = {}) {
    return inspectInternal(value, normalizeOptions(options));
}

export default inspect;
