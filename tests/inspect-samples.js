// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

export const shared = {
    shared: 'value',
};

/** @type {Record<string, unknown>} */
export const cycle = {
    name: 'cycle',
};

cycle['self'] = cycle;

/**
 * @param {unknown} first - The first operand.
 * @param {unknown} second - The second operand.
 * @returns {string} The concatenated operands.
 */
export function sampleFunction(first, second) {
    return `${first}${second}`;
}

Object.defineProperty(sampleFunction, 'tag', {
    value: 'function property',
    enumerable: true,
});

const getterError = new Error('getter failed');

getterError.stack = 'getter stack';

export const throwing = {
    good: 'value',
};

Object.defineProperty(throwing, 'bad', {
    enumerable: true,
    get() {
        throw getterError;
    },
});

Object.defineProperty(getterError, 'owner', {
    value: throwing,
    enumerable: true,
});

const keysError = new Error('ownKeys failed');

keysError.stack = 'ownKeys stack';

export const hostile = new Proxy({}, {
    ownKeys() {
        throw keysError;
    },
});

export const error = new Error('sample error');

error.stack = 'error stack';

const symbolValue = Symbol('symbol value');
const symbolKey = Symbol('symbol key');

const nullProto = {};

Object.setPrototypeOf(nullProto, null);

export const main = {
    primitives: {
        string: 'hello',
        empty: '',
        integer: 42,
        float: 1.5,
        nan: NaN,
        infinity: Infinity,
        negativeInfinity: -Infinity,
        boolean: true,
        null: null,
        undefined,
        bigint: 123456789012345678901234567890n,
    },
    strings: {
        multiline: 'first\nsecond',
        leadingSpace: ' leading',
        reserved: 'yes',
        nullString: 'null',
    },
    objects: {
        plain: {
            a: 1,
            b: 'two',
        },
        sharedFirst: shared,
        sharedSecond: shared,
        cycle,
        nullProto,
        throwing,
        hostile,
    },
    arrays: {
        empty: [],
        values: [1, 'two', {three: 3}],
        nested: [[1, 2], []],
    },
    'maps and sets': {
        map: new Map([['a', 1]]),
        set: new Set([1, 2]),
    },
    builtins: {
        function: sampleFunction,
        regexp: /pattern/gi,
        date: new Date('2023-01-01T00:00:00.000Z'),
        error,
    },
    symbols: {
        value: symbolValue,
        property: {[symbolKey]: symbolValue},
    },
};
