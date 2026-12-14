// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: CC0-1.0

/** @import {TypeDocOptions} from 'typedoc' */

import {OptionDefaults} from 'typedoc';

/** @type {TypeDocOptions} */
export default {
    entryPoints: ['assert.js', 'inspect.js', 'runner.js', 'reporter.js', 'yaml.js'],
    html: 'html',
    name: 'gjs-test',
    tsconfig: 'tsconfig.json',
    plugin: ['typedoc-plugin-mdn-links'],
    jsDocCompatibility: {
        exampleTag: false,
    },
    validation: {
        notDocumented: true,
    },
    intentionallyNotDocumented: [
        'assert.js.Matcher.__type.[matcherSymbol]',
    ],
    blockTags: [...OptionDefaults.blockTags, '@implements'],
};
