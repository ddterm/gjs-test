// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

/**
 * Object-oriented construction and presentation of YAML documents.
 *
 * @module yaml.js
 */

/**
 * @typedef PresentationOptions Options controlling YAML presentation.
 * @property {string} [indentStep='  '] - One indentation step.
 * @property {string} [indentation=''] - The current indentation prefix.
 * @property {Map<string, Node> | null} [aliasScope] - Mapping of anchor names to {@link Node}
 * objects. Will be used to replace nodes with aliases, and will be populated with new nodes that
 * have anchors. Passing `null` here will disable aliasing. By default, a new scope is allocated.
 * If rendering throws, the scope may be left partially updated.
 * @property {Node[]} [parents] - Nodes whose presentation is in progress, from the root of the
 * tree to the node that is being presented. Maintained by {@link Node.toYaml}(), so that nodes can
 * detect that they are being presented again. By default, a new array is allocated. If rendering
 * throws, it may be left partially updated.
 * @see https://yaml.org/spec/1.2.2/#3222-anchors-and-aliases
 * @see https://yaml.org/spec/1.2.2/#61-indentation-spaces
 */

/**
 * @param {PresentationOptions} options
 * @returns {Required<PresentationOptions>}
 */
function normalizeOptions(options) {
    const {
        indentStep = '  ',
        indentation = '',
        aliasScope = new Map(),
        parents = [],
        ...unexpected
    } = options;

    if (Object.keys(unexpected).length > 0)
        throw new TypeError(`Unexpected options: ${JSON.stringify(unexpected)}`);

    if (typeof indentStep !== 'string' || !/^ +$/u.test(indentStep))
        throw new TypeError(`Expected 'indentStep' to be a string of spaces, got: ${indentStep}`);

    if (typeof indentation !== 'string' || !/^ *$/u.test(indentation))
        throw new TypeError(`Expected 'indentation' to be a string of spaces, got: ${indentation}`);

    if (aliasScope !== null && !(aliasScope instanceof Map))
        throw new TypeError(`Expected 'aliasScope' to be a Map instance or null, got: ${aliasScope}`);

    if (!Array.isArray(parents))
        throw new TypeError(`Expected 'parents' to be an array, got ${parents} instead`);

    return {indentStep, indentation, aliasScope, parents};
}

/**
 * Matches strings consisting of YAML printable characters that are safe to emit verbatim in a
 * block-oriented document under both YAML 1.1 and 1.2.
 *
 * Excludes BOM, NEL, LS, and PS. NEL, LS, and PS are line breaks in YAML 1.1, while YAML 1.2 treats
 * them as non-break characters. The emitter assumes scalar and comment content cannot introduce
 * line breaks, so these characters must always be escaped.
 *
 * @see https://yaml.org/spec/1.2.2/#rule-c-printable
 * @see https://yaml.org/spec/1.2.2/#rule-nb-char
 * @see https://yaml.org/spec/1.1/#id871136
 */
const PRINTABLE_RE =
    /^[\t\n\r\x20-\x7e\xa0-\u2027\u202a-\ud7ff\ue000-\ufefe\uff00-\ufffd\u{10000}-\u{10ffff}]*$/u;

/**
 * Matches a line that starts with the YAML document end marker, ignoring leading whitespace.
 *
 * Presented fragments are embedded into TAP v13 diagnostic blocks, where every line is indented,
 * and such a block ends at the first line matching `/^\s+.../`. So neither plain nor literal style
 * may produce a line like that, or the block would be cut short.
 *
 * @see https://yaml.org/spec/1.2.2/#912-document-markers
 * @see https://testanything.org/tap-version-13-specification.html
 */
const DOCUMENT_END_LINE_RE = /^[^\S\n]*\.\.\./mu;

/**
 * Check whether a string can use plain style without changing its type or content.
 *
 * @param {string} value
 * @returns {boolean} Whether plain style is safe.
 * @see https://yaml.org/spec/1.2.2/#733-plain-style
 */
function canUsePlainStyle(value) {
    if (value.length === 0 || !PRINTABLE_RE.test(value) ||
        value !== value.trim() || /[\t\n\r]/u.test(value))
        return false;

    if (/^[!&*#{}[\],|>'"%@`]/u.test(value))
        return false;

    if (/^[-?:](?:\s|$)/u.test(value))
        return false;

    /* A plain scalar must not begin with a document marker:
       https://yaml.org/spec/1.2.2/#912-document-markers */
    if (/^(?:---|\.\.\.)(?:\s|$)/u.test(value))
        return false;

    /* A plain scalar can start a line, where it must not look like the end of a TAP block. */
    if (DOCUMENT_END_LINE_RE.test(value))
        return false;

    if (/:(?:\s|$)|\s#/u.test(value))
        return false;

    /* Avoid implicit resolution as a non-string in the core schema:
       https://yaml.org/spec/1.2.2/#1032-tag-resolution */
    if (/^(?:~|null|true|false|[-+]?\.inf|\.nan)$/iu.test(value))
        return false;

    if (/^[-+]?(?:[0-9]+|0o[0-7]+|0x[0-9a-f]+)$/iu.test(value))
        return false;

    if (/^[-+]?(?:(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:e[-+]?[0-9]+)?)$/iu.test(value))
        return false;

    /* YAML 1.1 parsers resolve more plain scalars as ints/floats than the core schema:
       binary/octal/hex, '_' digit separators, and sexagesimal numbers. Quote anything matching
       those implicit resolvers, including spellings with '_' in the fraction or exponent.
       https://yaml.org/type/int.html, https://yaml.org/type/float.html */
    if (/^[-+]?(?:0b[01_]+|0[0-7_]+|0x[0-9a-f_]+|[0-9][0-9_]*)$/iu.test(value))
        return false;

    if (/^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/iu.test(value))
        return false;

    if (/^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?e[-+]?[0-9]+$/iu.test(value))
        return false;

    if (/^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+(?:\.[0-9_]*)?$/iu.test(value))
        return false;

    /* Also avoid timestamps and boolean words commonly resolved by YAML 1.1 parsers. */
    if (/^(?:y|n|yes|no|on|off)$/iu.test(value))
        return false;

    /* YAML 1.1 gives implicit tags to '=' (value) and '<<' (merge). Parsers without constructors
       for those tags reject the document outright. */
    if (value === '=' || value === '<<')
        return false;

    return !/^[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(?:$|[Tt\s])/u.test(value);
}

/**
 * Present a string using single or double quotes, whichever needs fewer escapes.
 *
 * @param {string} value
 * @returns {string} The quoted scalar.
 * @see https://yaml.org/spec/1.2.2/#57-escaped-characters
 * @see https://yaml.org/spec/1.2.2/#731-double-quoted-style
 * @see https://yaml.org/spec/1.2.2/#732-single-quoted-style
 */
function quoteString(value) {
    const doubleQuoted = JSON.stringify(value).replace(
        /[\x7f-\x9f\ufeff\ufffe\uffff\u2028\u2029]/gu,
        ch => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`
    );

    if (!PRINTABLE_RE.test(value) || /[\t\n\r]/u.test(value))
        return doubleQuoted;

    const singleQuoted = `'${value.replaceAll("'", "''")}'`;

    return singleQuoted.length <= doubleQuoted.length ? singleQuoted : doubleQuoted;
}

/**
 * Check whether literal style can preserve a string exactly.
 *
 * @param {string} value
 * @param {string} indentStep
 * @param {string} indentation - The scalar's current indentation prefix.
 * @returns {boolean} Whether literal style is safe.
 * @see https://yaml.org/spec/1.2.2/#8111-block-indentation-indicator
 * @see https://yaml.org/spec/1.2.2/#812-literal-style
 */
function canUseLiteralStyle(value, indentStep, indentation) {
    if (!value.includes('\n') || value.includes('\r') || !PRINTABLE_RE.test(value))
        return false;

    /* Every content line is indented, so it must not look like the end of a TAP block. */
    if (DOCUMENT_END_LINE_RE.test(value))
        return false;

    /* A root scalar with no non-break content leaves the block scalar's indentation undetermined,
       so a following comment becomes part of the scalar. */
    if (!/[^\n ]/u.test(value))
        return indentation !== '' && !value.includes(' ');

    /* An indentation indicator is required when content starts with spaces. js-yaml mishandles that
       construct for a root scalar, so use quoted style there. */
    if (!/^\n*[ \t]/u.test(value))
        return true;

    return indentation !== '' && indentStep.length <= 9;
}

/**
 * @param {string} value
 * @param {string} indentStep
 * @param {string} indentation - The scalar's current indentation prefix.
 * @returns {string}
 * @see https://yaml.org/spec/1.2.2/#811-block-scalar-headers
 * @see https://yaml.org/spec/1.2.2/#812-literal-style
 */
function literalString(value, indentStep, indentation) {
    const contentIndent = indentation + indentStep;
    const lines = value.split('\n');
    let trailingBreaks = 0;

    while (value.at(-1 - trailingBreaks) === '\n')
        trailingBreaks++;

    const indentationIndicator = /^\n*[ \t]/u.test(value) ? String(indentStep.length) : '';
    let chompingIndicator;

    if (trailingBreaks === 0)
        chompingIndicator = '-';
    else if (trailingBreaks === 1 && value.length > 1)
        chompingIndicator = '';
    else
        chompingIndicator = '+';

    if (trailingBreaks > 0)
        lines.pop();

    const content = lines.map(line => line ? `${contentIndent}${line}` : '');

    return [`|${indentationIndicator}${chompingIndicator}`, ...content].join('\n');
}

/**
 * @typedef NodeOptions Common node properties for all {@link Node} types.
 * @property {string | null} [anchor=null] - An optional anchor name.
 * @property {string | null} [comment=null] - An optional trailing comment.
 * @see https://yaml.org/spec/1.2.2/#692-node-anchors
 * @see https://yaml.org/spec/1.2.2/#693-node-comments
 */

/**
 * A base class for all YAML nodes.
 *
 * @see https://yaml.org/spec/1.2.2/#3211-nodes
 */
export class Node {
    #anchor;
    #comment;

    /**
     * @param {unknown} name
     * @returns {string | null}
     * @see https://yaml.org/spec/1.2.2/#rule-ns-anchor-char
     * @see https://yaml.org/spec/1.2.2/#rule-ns-anchor-name
     */
    static #validateAnchor(name) {
        if (name === null || name === undefined)
            return null;

        if (typeof name !== 'string')
            throw new TypeError('YAML anchor name must be a string');

        /* YAML 1.1 and 1.2 allow a wider set of anchor characters, but common parsers such as
           libyaml, PyYAML, and Psych only accept ASCII alphanumerics, '_' and '-'. Restrict anchor
           names to that common subset so the presented YAML can be consumed by all of them. */
        if (!/^[0-9A-Za-z_-]+$/u.test(name))
            throw new Error(`Invalid YAML anchor name: ${JSON.stringify(name)}`);

        return name;
    }

    /**
     * @param {unknown} comment
     * @returns {string | null}
     * @see https://yaml.org/spec/1.2.2/#rule-nb-char
     */
    static #validateComment(comment) {
        if (comment === null || comment === undefined)
            return null;

        if (typeof comment !== 'string')
            throw new TypeError('YAML comment must be a string');

        /* A carriage return ends a line in YAML, but comments are split into lines at line feeds
           only. */
        if (!PRINTABLE_RE.test(comment) || comment.includes('\r'))
            throw new Error(`Invalid YAML comment: ${JSON.stringify(comment)}`);

        return comment;
    }

    /**
     * Node's anchor name.
     *
     * @returns {string | null} - The anchor name, or null for no anchor.
     * @remarks
     * Anchor names are not required to be unique. If several nodes use the same name, the last
     * definition wins; a node whose anchor was replaced is presented with a new definition when it
     * is reached again.
     */
    get anchor() {
        return this.#anchor;
    }

    /**
     * Set anchor name for the node.
     */
    set anchor(anchor) {
        this.#anchor = Node.#validateAnchor(anchor);
    }

    /**
     * Trailing comment after node's content.
     *
     * The comment follows the node in the presented YAML. Every line of the comment is prefixed
     * with the `# ` indicator; the comment text itself is presented as is, so indentation of
     * embedded code or YAML is preserved. The comment is shown only at the node definition, not at
     * alias uses.
     *
     * A comment may span several lines: line breaks in the comment text start new comment lines,
     * indented like the comment's first line. A line break at the beginning of the comment moves it
     * onto the next line. The same happens when there is no room for the comment on the node's own
     * line, because the node is presented on several lines.
     *
     * @returns {string | null} - The comment text, or null for no comment.
     * @see https://yaml.org/spec/1.2.2/#693-node-comments
     */
    get comment() {
        return this.#comment;
    }

    /**
     * Set trailing comment for the node.
     */
    set comment(comment) {
        this.#comment = Node.#validateComment(comment);
    }

    /**
     * Create a new {@link Node}.
     *
     * @param {NodeOptions} [options] - Common node properties.
     */
    constructor({anchor = null, comment = null} = {}) {
        this.#anchor = Node.#validateAnchor(anchor);
        this.#comment = Node.#validateComment(comment);
    }

    /**
     * Present this node's own content: its anchor and its value or items, but neither an alias nor
     * a comment.
     *
     * Both are added by the presentation functions in this module, which know the context the node
     * is presented in: an alias replaces the content and the comment, and a comment on a simple key
     * must follow the `:` indicator instead of the key.
     *
     * @abstract
     * @param {Required<PresentationOptions>} options - Presentation options.
     * @returns {string} The YAML fragment.
     * @protected
     */
    presentContent(options) { // eslint-disable-line @typescript-eslint/no-unused-vars
        throw new TypeError('Abstract method, not implemented');
    }

    /**
     * Whether this node must start on a line of its own, instead of sharing a line with the
     * parent's `:` or block collection indicator.
     *
     * @returns {boolean} Whether the node is presented as a block.
     * @protected
     */
    isBlock() {
        return false;
    }

    /**
     * Check if an alias should be used to present the node.
     *
     * @param {Required<PresentationOptions>} options - Presentation options.
     * @returns {boolean} - `true` if the node must be replaced with an alias.
     * @protected
     */
    shouldAlias(options) {
        return Boolean(this.anchor && options.aliasScope?.get(this.anchor) === this);
    }

    /**
     * Present this node as YAML.
     *
     * The returned strings are node fragments, not complete document streams. They do not include
     * document start/end markers. Add a final line break when writing a root fragment to a
     * document, especially when it ends in a block scalar with clipped or kept line breaks. The
     * first line is never indented; continuation lines use the requested absolute indentation
     * level. This makes fragments easy to compose in parent nodes.
     *
     * A trailing comment, if any, is appended to the fragment: either after its last line, or on a
     * line of its own, indented to the requested level.
     *
     * @abstract
     * @param {PresentationOptions} [options] - Presentation options.
     * @returns {string} The YAML fragment.
     * @see https://yaml.org/spec/1.2.2/#322-serialization-tree
     * @see https://yaml.org/spec/1.2.2/#323-presentation-stream
     */
    toYaml(options = {}) {
        const normalizedOptions = normalizeOptions(options);
        const {aliasScope, indentation, parents} = normalizedOptions;
        const {anchor, comment} = this;

        if (anchor) {
            if (this.shouldAlias(normalizedOptions))
                return `*${anchor}`; /* Comments aren't duplicated on aliases */

            aliasScope?.set(anchor, this);
        }

        parents.push(this);

        const yaml = this.presentContent(normalizedOptions);

        parents.pop();

        if (comment === null)
            return yaml;

        const newLine = `\n${indentation}`;

        /* A line break at the beginning of the comment only moves it onto the next line */
        const commentYaml = `# ${
            comment.slice(comment.startsWith('\n') ? 1 : 0).replace(/\n/g, `${newLine}# `)
        }`;

        /* The first comment line cannot follow a fragment that ends inside nested content. */
        if (this.isBlock() || comment.startsWith('\n') || yaml.includes('\n'))
            return `${yaml}${newLine}${commentYaml}`;

        return `${yaml} ${commentYaml}`;
    }

    /**
     * Presentation options for this node when it is nested in a parent node presented at `options`.
     *
     * @param {Required<PresentationOptions>} options - Presentation options of the parent node.
     * @returns {Required<PresentationOptions>} Presentation options for this node.
     * @protected
     */
    childOptions(options) {
        return options;
    }

    /**
     * Whether this node can be presented as a simple key, on the same line as the `:` indicator.
     *
     * @returns {boolean} Whether the node can be a simple key.
     * @protected
     */
    canBeSimpleKey() {
        return this.comment === null;
    }

    /**
     * @param {Required<PresentationOptions>} options
     * @returns {string}
     * @see https://yaml.org/spec/1.2.2/#821-block-sequences
     */
    #indicatorSeparator(options) {
        if (!this.isBlock())
            return ' ';

        const {indentStep, indentation} = options;

        /* A single space per indentation step leaves no room for the node's content on the
           indicator's line. */
        return indentStep.length > 1 ? indentStep.slice(1) : `\n${indentation}${indentStep}`;
    }

    /**
     * Present the node as a mapping key, including the trailing `:` indicator.
     *
     * A commented key is always presented in the explicit form, because a simple key shares its
     * line with the `:` indicator and usually with the value too, leaving no room for the comment.
     *
     * @param {PresentationOptions} options - Presentation options of the containing mapping.
     * @returns {string} The presented mapping key and `:` indicator.
     * @see https://yaml.org/spec/1.2.2/#822-block-mappings
     */
    asKey(options) {
        const normalizedOptions = normalizeOptions(options);
        const ownOptions = this.childOptions(normalizedOptions);
        const alias = this.shouldAlias(ownOptions);
        const content = this.toYaml(ownOptions);

        if (!alias && this.canBeSimpleKey()) {
            if (content.length <= 1024 && !content.includes('\n'))
                return `${content}:`;
        }

        const separator = this.#indicatorSeparator(normalizedOptions);

        return `?${separator}${content}\n${normalizedOptions.indentation}:`;
    }

    /**
     * Present the node as a mapping value, including the whitespace after `:`.
     *
     * @param {PresentationOptions} options - Presentation options of the containing mapping.
     * @returns {string} The leading whitespace and presented mapping value.
     * @see https://yaml.org/spec/1.2.2/#822-block-mappings
     */
    asValue(options) {
        const ownOptions = this.childOptions(normalizeOptions(options));
        const content = this.toYaml(ownOptions);
        const {indentation} = ownOptions;

        return this.isBlock() ? `\n${indentation}${content}` : ` ${content}`;
    }

    /**
     * Present the node as a sequence item.
     *
     * @param {PresentationOptions} options - Presentation options of the containing collection.
     * @returns {string} The '-' indicator followed by the presented node.
     * @see https://yaml.org/spec/1.2.2/#821-block-sequences
     */
    asItem(options) {
        const normalizedOptions = normalizeOptions(options);
        const separator = this.#indicatorSeparator(normalizedOptions);
        const content = this.toYaml(this.childOptions(normalizedOptions));

        return `-${separator}${content}`;
    }
}

/**
 * @typedef {string | number | bigint | boolean | null | Date} ScalarValue
 * A value that can be represented by a YAML scalar.
 */

/**
 * A YAML scalar node.
 *
 * Strings automatically use plain, quoted, or literal style. Other supported values are booleans,
 * null, numbers (including NaN and infinities), bigints, and dates with years in the 0000-9999
 * range.
 *
 * @see https://yaml.org/spec/1.2.2/#3231-node-styles
 * @see https://yaml.org/spec/1.2.2/#1021-tags
 */
export class Scalar extends Node {
    #value;

    /**
     * @param {unknown} value
     * @returns {ScalarValue}
     */
    static #validateValue(value) {
        if (value instanceof Date) {
            /* Same as toISOString() */
            if (Number.isNaN(value.getTime()))
                throw new RangeError('Invalid time value');

            /* Other years are spelled in the extended ISO 8601 format that no YAML timestamp tag
               matches, so such dates couldn't be read back as timestamps. */
            const year = value.getUTCFullYear();

            if (year < 0 || year > 9999)
                throw new RangeError(`Date year out of range: ${year}`);

            return new Date(value);
        }

        if (value !== null &&
            typeof value !== 'string' &&
            typeof value !== 'number' &&
            typeof value !== 'boolean' &&
            typeof value !== 'bigint'
        )
            throw new TypeError(`Unsupported YAML scalar value: ${String(value)}`);

        return value;
    }

    /**
     * JS value represented by the node.
     *
     * @returns {ScalarValue} - The value.
     */
    get value() {
        return this.#value;
    }

    /**
     * Set JS value represented by the node.
     */
    set value(value) {
        this.#value = Scalar.#validateValue(value);
    }

    /**
     * Create a scalar node.
     *
     * @param {ScalarValue} value - The scalar value.
     * @param {NodeOptions} [options] - Common node properties.
     */
    constructor(value, options = {}) {
        super(options);

        this.#value = Scalar.#validateValue(value);
    }

    /**
     * @inheritdoc
     * @override
     * @param {Required<PresentationOptions>} options - Presentation options.
     */
    presentContent(options) {
        const {indentStep, indentation} = options;
        const prefix = this.anchor ? `&${this.anchor} ` : '';
        const {value} = this;

        if (typeof value === 'string') {
            if (canUsePlainStyle(value))
                return `${prefix}${value}`;

            if (canUseLiteralStyle(value, indentStep, indentation))
                return `${prefix}${literalString(value, indentStep, indentation)}`;

            return `${prefix}${quoteString(value)}`;
        }

        /* Timestamps are not part of the core schema: they resolve implicitly only with the YAML
           1.1 !!timestamp tag. */
        if (value instanceof Date)
            return `${prefix}${value.toISOString()}`;

        /* Non-string scalars use spellings that resolve back to the intended types under the core
           schema: https://yaml.org/spec/1.2.2/#1032-tag-resolution */
        if (value === null)
            return `${prefix}null`;

        if (typeof value === 'boolean' || typeof value === 'bigint')
            return `${prefix}${value}`;

        if (Number.isNaN(value))
            return `${prefix}.nan`;

        if (value === Infinity)
            return `${prefix}.inf`;

        if (value === -Infinity)
            return `${prefix}-.inf`;

        /* Write -0 as a float: -0 matches the core schema's integer pattern, so parsers resolve it
           back to a positive zero and lose the sign. */
        if (Object.is(value, -0))
            return `${prefix}-0.0`;

        /* YAML 1.1 requires a decimal point in the mantissa of a float, so an exponent-only
           spelling such as 1e-7 would be read as a string. */
        const spelling = String(value);
        const floatSpelling = /[eE]/u.test(spelling) && !spelling.includes('.')
            ? spelling.replace(/[eE]/u, '.0e')
            : spelling;

        return `${prefix}${floatSpelling}`;
    }
}

/**
 * A base class for YAML collection nodes.
 *
 * @see https://yaml.org/spec/1.2.2/#82-block-collection-styles
 */
export class Collection extends Node {
    /**
     * Presentation of this collection when it is empty.
     *
     * @type {string}
     * @readonly
     * @abstract
     */
    static EMPTY_YAML;

    /**
     * Check whether this collection has no items or entries.
     *
     * @abstract
     * @returns {boolean} Whether the collection is empty.
     */
    isEmpty() {
        throw new TypeError('Abstract method, not implemented');
    }

    /**
     * Format the elements or entries of this collection as YAML fragments.
     *
     * @internal
     * @abstract
     * @param {Required<PresentationOptions>} options - Presentation options.
     * @returns {string[]} The formatted items.
     * @protected
     */
    getItems(options) { // eslint-disable-line @typescript-eslint/no-unused-vars
        throw new TypeError('Abstract method, not implemented');
    }

    /**
     * @inheritdoc
     * @override
     * @param {Required<PresentationOptions>} options - Presentation options of the parent node.
     */
    childOptions(options) {
        return /** @type {Required<PresentationOptions>} */ ({
            ...options,
            indentation: options.indentation + options.indentStep,
        });
    }

    /**
     * @inheritdoc
     * @override
     */
    isBlock() {
        return !this.anchor && !this.isEmpty();
    }

    /**
     * @inheritdoc
     * @override
     */
    canBeSimpleKey() {
        return false;
    }

    /**
     * @inheritdoc
     * @override
     * @param {Required<PresentationOptions>} options - Presentation options.
     */
    presentContent(options) {
        const prefix = this.anchor ? `&${this.anchor}` : '';

        if (this.isEmpty()) {
            const empty = /** @type {typeof Collection} */ (this.constructor).EMPTY_YAML;

            return prefix ? `${prefix} ${empty}` : empty;
        }

        const items = this.getItems(options);
        const {indentation} = options;
        const body = items.join(`\n${indentation}`);

        return prefix ? `${prefix}\n${indentation}${body}` : body;
    }
}

/**
 * A YAML mapping node. Keys and values are nodes, so keys may be arbitrarily complex.
 *
 * @remarks
 * Keys in `this.entries` are only deduplicated by {@link Node} object identity (`Map` semantics).
 * Distinct {@link Node} instances that represent the same YAML value will be emitted as duplicate
 * keys, producing invalid YAML.
 * @see https://yaml.org/spec/1.2.2/#3213-node-comparison
 * @see https://yaml.org/spec/1.2.2/#example-mapping-between-sequences
 */
export class Mapping extends Collection {
    /**
     * @inheritdoc
     * @override
     */
    static EMPTY_YAML = '{}';

    /**
     * Keys and values, as {@link Node} objects.
     *
     * @type {Map<Node, Node>}
     * @readonly
     */
    entries;

    /**
     * Create a mapping node.
     *
     * @param {Iterable<readonly [Node, Node]>} [entries] - Key/value node pairs.
     * @param {NodeOptions} [options] - Common node properties.
     */
    constructor(entries = [], options = {}) {
        super(options);

        this.entries = new Map(entries);
    }

    /**
     * @inheritdoc
     * @override
     */
    isEmpty() {
        return this.entries.size === 0;
    }

    /**
     * @inheritdoc
     * @override
     * @param {Required<PresentationOptions>} options - Presentation options.
     * @protected
     */
    getItems(options) {
        for (const [k, v] of this.entries) {
            if (!(k instanceof Node))
                throw new TypeError(`Mapping keys should be Nodes, got: ${k}`);

            if (!(v instanceof Node))
                throw new TypeError(`Mapping values should be Nodes, got: ${v}`);
        }

        return Array.from(
            this.entries,
            ([k, v]) => `${k.asKey(options)}${v.asValue(options)}`
        );
    }
}

/**
 * A YAML sequence node.
 *
 * @see https://yaml.org/spec/1.2.2/#821-block-sequences
 */
export class Sequence extends Collection {
    /**
     * @inheritdoc
     * @override
     */
    static EMPTY_YAML = '[]';

    /**
     * Items, as {@link Node} objects.
     *
     * @type {Node[]}
     * @readonly
     */
    items;

    /**
     * Create a sequence node.
     *
     * @param {Iterable<Node>} [items] - Sequence elements.
     * @param {NodeOptions} [options] - Common node properties.
     */
    constructor(items = [], options = {}) {
        super(options);

        this.items = Array.from(items);
    }

    /**
     * @inheritdoc
     * @override
     */
    isEmpty() {
        return this.items.length === 0;
    }

    /**
     * @inheritdoc
     * @override
     * @param {Required<PresentationOptions>} options - Presentation options.
     * @protected
     */
    getItems(options) {
        for (const item of this.items) {
            if (!(item instanceof Node))
                throw new TypeError(`Sequences should contain only Nodes, got: ${item}`);
        }

        return this.items.map(item => item.asItem(options));
    }
}
