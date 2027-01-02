// SPDX-FileCopyrightText: 2026 Aleksandr Mezin <mezin.alexander@gmail.com>
//
// SPDX-License-Identifier: MIT

import {existsSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {defineConfig, globalIgnores, includeIgnoreFile} from 'eslint/config';
import {ConfigArray} from '@eslint/config-array';
// @ts-expect-error -- no types available
import gnome from 'eslint-config-gnome';
import jsdoc from 'eslint-plugin-jsdoc';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** @import {ConfigObject} from 'eslint/config' */

/**
 * Collect ignore patterns from .gitignore files, recursing into subdirectories.
 *
 * @param {string} basePath - The directory to start search form.
 * @param {ConfigArray} parentIgnores - Already collected patterns from parent directories.
 * @returns {Generator<ConfigObject>}
 */
function *collectIgnores(
    basePath = import.meta.dirname,
    parentIgnores = new ConfigArray([globalIgnores(['**/node_modules/', '.git/'])], {basePath})
) {
    const ignoreFile = join(basePath, '.gitignore');

    if (existsSync(ignoreFile)) {
        const config = includeIgnoreFile(ignoreFile, {
            name: `Imported .gitignore patterns from ${ignoreFile}`,
            gitignoreResolution: true,
        });

        parentIgnores =
            new ConfigArray([parentIgnores, config], {extraConfigTypes: ['array'], basePath});

        yield config;
    }

    for (const entry of readdirSync(basePath, {withFileTypes: true})) {
        if (entry.isDirectory()) {
            const entryPath = join(basePath, entry.name);

            if (!parentIgnores.normalizeSync().isDirectoryIgnored(entryPath))
                yield* collectIgnores(entryPath, parentIgnores);
        }
    }
}

export default defineConfig([
    ...collectIgnores(),
    {
        files: ['**/*.js', '**/*.mjs'],
        plugins: {
            gnome,
            jsdoc,
            tseslint,
        },
        extends: [
            'gnome/recommended',
            'jsdoc/flat/all-typescript-flavor-error',
            'gnome/jsdoc',
            'tseslint/strictTypeChecked',
            'tseslint/stylisticTypeChecked',
        ],
        settings: {
            jsdoc: {
                overrideReplacesDocs: false,
            },
        },
        rules: {
            'max-len': [
                'error',
                100,
                {
                    ignoreUrls: true,
                    ignoreStrings: true,
                    ignoreTemplateLiterals: true,
                },
            ],
            'camelcase': ['error', {
                properties: 'never',
            }],
            'consistent-return': 'error',
            'prefer-arrow-callback': 'error',
            'prefer-const': ['error', {
                destructuring: 'all',
            }],
            'prefer-destructuring': 'error',
            'no-multiple-empty-lines': [
                'error',
                {max: 1},
            ],
            'no-extra-parens': ['error', 'all', {
                conditionalAssign: false,
                nestedBinaryExpressions: false,
                returnAssign: false,
                allowParensAfterCommentPattern: '@type',
            }],
            'jsdoc/require-jsdoc': ['error', {
                publicOnly: {
                    esm: true,
                    cjs: false,
                },
                require: {
                    ArrowFunctionExpression: true,
                    ClassDeclaration: true,
                    ClassExpression: true,
                    FunctionDeclaration: true,
                    FunctionExpression: true,
                    MethodDefinition: true,
                },
                contexts: [
                    'PropertyDefinition',
                ],
            }],
            'jsdoc/require-returns': ['error', {
                publicOnly: {
                    esm: true,
                    cjs: false,
                },
                exemptedBy: ['inheritdoc', 'ignore', 'private', 'hidden', 'internal'],
            }],
            'jsdoc/require-description': ['error', {
                publicOnly: {
                    esm: true,
                    cjs: false,
                },
                contexts: ['*'],
                exemptedBy: ['inheritdoc', 'ignore', 'private', 'hidden', 'internal'],
            }],
            'jsdoc/require-param-description': ['error', {
                publicOnly: {
                    esm: true,
                    cjs: false,
                },
                contexts: ['any'],
            }],
            'jsdoc/require-returns-description': ['error', {
                publicOnly: {
                    esm: true,
                    cjs: false,
                },
                contexts: ['any'],
            }],
            'jsdoc/no-restricted-syntax': ['error', {
                contexts: [
                    {
                        comment: 'JsdocBlock[description=/\\S/]:has(JsdocTag[tag=/^(callback|typedef)$/])',
                        context: 'any',
                        message: 'Block description before @callback or @typedef is ignored by TypeDoc; put the description after the tag.',
                    },
                    {
                        comment: 'JsdocBlock:not(:has(JsdocTag[tag=/^(inheritdoc|ignore|private|hidden|internal)$/])):has(JsdocTag[tag=/^(callback|typedef)$/]:not([description=/\\S/]))',
                        context: 'any',
                        message: '@callback and @typedef must have a description.',
                    },
                ],
            }],
            'jsdoc/informative-docs': 'off',
            'jsdoc/require-example': 'off',
            'jsdoc/require-file-overview': 'off',
            'jsdoc/require-throws': 'off',
            'jsdoc/require-rejects': 'off',
            'jsdoc/require-yields': 'off',
            'jsdoc/convert-to-jsdoc-comments': 'off',
            '@typescript-eslint/only-throw-error': ['error', {
                allow: [{from: 'package', package: '@girs/glib-2.0', name: 'Error'}],
            }],
            '@typescript-eslint/restrict-template-expressions': 'off',
            '@typescript-eslint/no-base-to-string': 'off',
            'no-invalid-this': 'off',
            '@typescript-eslint/no-invalid-this': 'off',
        },
        languageOptions: {
            parserOptions: {
                projectService: {
                    allowDefaultProject: ['*.mjs', 'tests/*.mjs'],
                    defaultProject: './tsconfig.node.json',
                },
            },
        },
    },
    {
        files: ['**/*.mjs'],
        languageOptions: {
            globals: {
                ...globals.node,
            },
        },
    },
    {
        files: [
            'tests/*.js',
            '**/*.mjs',
        ],
        plugins: {jsdoc},
        rules: {
            'jsdoc/require-description': 'off',
            'jsdoc/require-jsdoc': 'off',
            'jsdoc/require-param-description': 'off',
            'jsdoc/require-returns': 'off',
            'jsdoc/require-returns-description': 'off',
            'jsdoc/require-throws': 'off',
        },
    },
]);
